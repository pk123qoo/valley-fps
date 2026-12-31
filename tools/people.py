"""Passers-by for the game, from Microsoft Rocketbox (MIT): every original triangle and bone is kept.

Usage:  blender -b --factory-startup -P tools/people.py -- <rocketbox files> <out> clips | <character>...
        python tools/people.py <rocketbox files> <image folder> images <character>...      (needs Pillow; writes .rgba/.json for tools/vehicles-ktx2.mjs)
<rocketbox files> holds one folder per character (its .fbx and .tga files) and `anim` with the .fbx clips.
Writes <character>.glb, and clips.json/clips.bin: per frame a local rotation for every bone, small shifts for the face, and the way of the root.
"""
import glob, json, os, re, sys
import numpy as np
ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
SRC, OUT, WHAT = ARGS[0], ARGS[1], ARGS[2:]
FPS = 30
os.makedirs(OUT, exist_ok=True)


def images(names):
    from PIL import Image
    for n in names:
        find = lambda k: Image.open(glob.glob(f'{SRC}/{n}/*_{k}.tga')[0])
        jobs = {f'{p}-{k}': (find(f'{p}_{k}').convert('RGBA'), k) for p in ('body', 'head') for k in ('color', 'normal')}
        if glob.glob(f'{SRC}/{n}/*_opacity_color.tga'): jobs['hair-color'] = (find('opacity_color'), 'color')
        for p in ('body', 'head'):      # shine to roughness; half size, as it holds no fine detail
            s = np.asarray(find(f'{p}_specular').convert('L').resize((1024, 1024), Image.LANCZOS), float) / 255; r = np.clip((.62 if p == 'head' else .92) - s * .55, .3, 1)
            jobs[f'{p}-orm'] = (Image.fromarray(np.stack([np.full_like(r, 255), r * 255, r * 0, np.full_like(r, 255)], -1).astype(np.uint8)), 'orm')
        for k, (im, kind) in jobs.items():
            open(f'{OUT}/{n}-{k}.rgba', 'wb').write(im.convert('RGBA').tobytes()); json.dump(dict(w=im.width, h=im.height, kind=kind), open(f'{OUT}/{n}-{k}.json', 'w'))


if WHAT[0] == 'images': images(WHAT[1:]); sys.exit()

import bpy
from mathutils import Euler, Matrix, Quaternion
UP = Matrix.Rotation(-np.pi / 2, 4, 'X')      # Blender's z up to glTF's y up


def load(path):
    bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.fbx(filepath=path, automatic_bone_orientation=False)
    return next(o for o in bpy.data.objects if o.type == 'ARMATURE')


def character(name):
    rig = load(f'{SRC}/{name}/{name}.fbx'); rig.animation_data_clear()
    for o in list(bpy.data.objects):
        if o.type == 'EMPTY': bpy.data.objects.remove(o)
    body = [o for o in bpy.data.objects if o.type == 'MESH']; best = max(body, key=lambda o: len(o.data.polygons))
    for o in body:
        if o is not best: bpy.data.objects.remove(o)
    for m in best.data.materials:
        part = re.search(r'(body|head|opacity)', m.name)[1]; m.name = 'hair' if part == 'opacity' else part; m.node_tree.nodes.clear()
    best.name = 'person'
    bpy.ops.export_scene.gltf(filepath=f'{OUT}/{name}.glb', export_format='GLB', export_yup=True, export_animations=False, export_skins=True, export_materials='EXPORT', export_image_format='NONE', export_rest_position_armature=True)
    print('person', name, len(best.data.polygons), [m.name for m in best.data.materials], 'height', round(best.dimensions.z, 3), 'root', round(rig.location.z, 3), [o.name for o in body])


def clips():
    out, data, names, at = {}, [], None, 0
    for path in sorted(glob.glob(f'{SRC}/anim/*.fbx')):
        name = os.path.basename(path).split('.')[0]; rig = load(path); act = rig.animation_data.action; bones = [b for b in rig.data.bones if not b.name.endswith('Nub')]
        order = [b.name.replace(' ', '_') for b in bones]; names = names or order; assert order == names, name
        curves = {(c.data_path, c.array_index): c for l in act.layers for s in l.strips for bag in s.channelbags for c in bag.fcurves}; f0, f1 = map(int, act.frame_range); frames = np.arange(f0, f1 + 1); n = len(frames)
        def read(path, size, rest): return np.stack([np.array([curves[path, k].evaluate(f) for f in frames]) if (path, k) in curves else np.full(n, rest[k]) for k in range(size)], -1)
        quat = np.zeros((n, len(bones), 4), np.float32); move = np.zeros((n, len(bones), 3), np.float32)
        for i, b in enumerate(bones):
            p = f'pose.bones["{b.name}"].'; mode = rig.pose.bones[b.name].rotation_mode; assert mode == 'QUATERNION' or (p + 'rotation_euler', 0) not in curves, mode
            rest = (b.parent.matrix_local.inverted() @ b.matrix_local if b.parent else UP @ b.matrix_local).to_quaternion(); face = b.name.split()[-1][0] in 'MLR' and len(b.name.split()) == 2
            for f, q in enumerate(read(p + 'rotation_quaternion', 4, (1, 0, 0, 0))): q = Quaternion(q) if face else rest @ Quaternion(q); quat[f, i] = (q.x, q.y, q.z, q.w)
            if face: move[:, i] = read(p + 'location', 3, (0, 0, 0))
        quat /= np.linalg.norm(quat, axis=-1, keepdims=True)
        for f in range(1, n): quat[f][(quat[f] * quat[f - 1]).sum(-1) < 0] *= -1
        loc = read('location', 3, rig.location); eul = read('rotation_euler', 3, rig.rotation_euler); assert ('rotation_euler', 0) in curves
        way = np.stack([loc[:, 0], loc[:, 2], -loc[:, 1]], -1); root = []
        for e in eul: q = (UP @ Euler(e).to_matrix().to_4x4() @ UP.inverted()).to_quaternion(); root.append((q.x, q.y, q.z, q.w))
        time = (n - 1) / FPS; far = way[-1] - way[0]; speed = float(np.hypot(far[0], far[2])) / time; walk = speed > .3
        if walk: way -= np.linspace(0, 1, n)[:, None] * far * [1, 0, 1]
        chunk = [np.round(quat * 32767).astype('<i2').tobytes(), np.round(np.array(root) * 32767).astype('<i2').tobytes()]; pad = sum(map(len, chunk)) % 4; chunk += [b'\0' * (-pad % 4), move.astype('<f4').tobytes(), way.astype('<f4').tobytes()]
        out[name] = dict(frames=n, at=at, speed=round(speed, 4) if walk else 0); data.append(b''.join(chunk)); at += len(data[-1]); print('clip', name, n, 'speed', round(speed, 3), 'root', way[0].round(3), 'end gap', float(np.abs(quat[0] - quat[-1]).max().round(3)))
    json.dump(dict(fps=FPS, bones=names, clips=out), open(f'{OUT}/clips.json', 'w')); open(f'{OUT}/clips.bin', 'wb').write(b''.join(data))


for w in WHAT: clips() if w == 'clips' else character(w)
