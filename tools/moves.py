"""Mixamo clips to the game: public/assets/moves.json, numbers only (no mesh, no textures), so any Mixamo character can supply them.
Usage: blender -b -P tools/moves.py -- [folder of the FBX files] [output file]
Per frame (55 numbers), in the figure's frame (right +X, up +Y, ahead -Z), as src/moves.js reads them:
  0 hips xyz (up: from the ankles' height at rest)  3 ankles right, left xyz (up: from their height at rest)  9 knees right, left xyz, out of the line hip-ankle
  15 left wrist xyz from the shoulder  18 left elbow xyz, out of the line shoulder-wrist  21, 24 the same for the right arm
  27 turns away from rest, xyzw: pelvis, chest, head, feet right, left, toes right, left.  Legs are measured in lengths of a leg, arms in lengths of an arm.
The slash also has `path`, how far ahead the figure has gone, in lengths of a leg, and `sword`: the middle of the hands from the middle of the shoulders, in lengths of an arm, and the turn of a sword (blade +Y, edge -Z)."""
import bpy, sys, os, json
from mathutils import Vector, Quaternion, Matrix
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []; root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
folder = args[0] if args else os.path.join(root, 'peoplemodel'); out = args[1] if len(args) > 1 else os.path.join(root, 'public', 'assets', 'moves.json')
# name: file, first and last frame, keep every so many, does it repeat, frame of the cycle's start (the right foot touches down)
CLIPS = {'idle': ('Idle (1).fbx', 1, 251, 5, True, 1), 'walk': ('Walking.fbx', 1, 30, 1, True, 24), 'run': ('Fast Run.fbx', 1, 17, 1, True, 14), 'jump': ('Jump.fbx', 25, 39, 1, False, 25), 'land': ('Jump.fbx', 39, 65, 1, False, 39), 'slash': ('Great Sword Slash.fbx', 1, 107, 1, False, 1)}
way = lambda v: Vector((-v.x, v.z, v.y))
def spin(q): v = way(Vector((q.x, q.y, q.z))); return [v.x, v.y, v.z, q.w]
result = {}
for name, (file, a, b, step, loop, start) in CLIPS.items():
    bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.fbx(filepath=os.path.abspath(os.path.join(folder, file))); s = bpy.context.scene; arm = next(o for o in s.objects if o.type == 'ARMATURE'); world = arm.matrix_world
    bone = lambda n: next(p for p in arm.pose.bones if p.name.split(':')[-1] == n)
    rest = lambda n: world @ bone(n).bone.head_local
    at = lambda n: way(world @ bone(n).head)
    turned = lambda n: spin((world @ bone(n).matrix).to_quaternion() @ (world @ bone(n).bone.matrix_local).to_quaternion().inverted())
    leg = (rest('RightUpLeg') - rest('RightLeg')).length + (rest('RightLeg') - rest('RightFoot')).length; reach = (rest('LeftArm') - rest('LeftForeArm')).length + (rest('LeftForeArm') - rest('LeftHand')).length; ankle = rest('RightFoot').z
    def off(p, q, r): d = (r - p).normalized(); v = q - p; return v - d * v.dot(d)      # how far the joint q is out of the line p-r
    s.frame_set(a); first = at('Hips'); s.frame_set(b); last = at('Hips'); drift = (last - first) / (b - a) if loop else Vector(); drift.y = 0
    frames = []; path = []; grips = []; blades = []; knuckles = []; count = (b - a) // step
    for i in range(count + (not loop)):
        f = a + ((start - a) // step + i) % count * step if loop else a + i * step; s.frame_set(f); move = drift * (f - a) + Vector((first.x, 0, first.z)) if name in ('walk', 'run') else Vector()
        if name == 'slash':
            z = at('Hips').z - first.z; move = Vector((first.x, 0, at('Hips').z)); path.append(round(-z / leg, 4)); grips.append(((at('RightHandMiddle1') + at('LeftHandMiddle1')) / 2 - (at('RightArm') + at('LeftArm')) / 2) / reach)
            blades.append(sum(((at(k + 'HandIndex1') - at(k + 'HandPinky1')).normalized() for k in ('Right', 'Left')), Vector()).normalized()); knuckles.append(sum(((at(k + 'HandMiddle1') - at(k + 'Hand')).normalized() for k in ('Right', 'Left')), Vector()).normalized())
        hips = at('Hips') - move; row = [hips.x / leg, (hips.y - ankle) / leg, hips.z / leg]
        for k in ('Right', 'Left'): v = at(k + 'Foot') - move; row += [v.x / leg, (v.y - ankle) / leg, v.z / leg]
        for k in ('Right', 'Left'): row += [c / leg for c in off(at(k + 'UpLeg'), at(k + 'Leg'), at(k + 'Foot'))]
        for k in ('Left', 'Right'): row += [c / reach for c in at(k + 'Hand') - at(k + 'Arm')] + [c / reach for c in off(at(k + 'Arm'), at(k + 'ForeArm'), at(k + 'Hand'))]
        for n in ('Hips', 'Spine2', 'Head', 'RightFoot', 'LeftFoot', 'RightToeBase', 'LeftToeBase'): row += turned(n)
        frames.append([round(v, 4) for v in row])
    if name in ('walk', 'run'):      # the hips' mean place over a cycle is the figure's own
        for c in (0, 2):
            m = sum(r[c] for r in frames) / len(frames)
            for r in frames:
                for j in (c, c + 3, c + 6): r[j] = round(r[j] - m, 4)
    extra = {}
    if name == 'slash':
        n = len(blades); soft = lambda a, w: [sum((a[min(n - 1, max(0, i + j))] * k for j, k in w), Vector()) for i in range(n)]; W = [(j, 2.718 ** (-j * j / 4)) for j in range(-4, 5)]; N = [(-1, .25), (0, .5), (1, .25)]
        blades = [b.normalized() for b in soft(blades, N)]; grips = soft(grips, N); tips = [g * reach + b * 1.1 for g, b in zip(grips, blades)]; speed = [(tips[min(n - 1, i + 1)] - tips[max(0, i - 1)]) * s.render.fps / 2 for i in range(n)]
        # the edge follows the knuckles, and leads where the blade is fast
        edges = soft([k + v * (v.length / 60) for k, v in zip(knuckles, speed)], W); sword = []
        for g, y, e in zip(grips, blades, edges): z = -(e - y * e.dot(y)).normalized(); x = y.cross(z); q = Matrix((x, y, z)).transposed().to_quaternion(); sword.append([round(c, 4) for c in (*g, q.x, q.y, q.z, q.w)])
        extra = {'path': path, 'sword': sword}; print('tip speed', [round(v.length) for v in speed]); print('edge leads', [round(-(Quaternion((q[6], q[3], q[4], q[5])) @ Vector((0, 0, 1))).dot(v.normalized()), 1) for q, v in zip(sword, speed)])
    result[name] = {'fps': s.render.fps / step, 'loop': loop, 'stride': round(drift.length * (b - a) / leg, 4) if loop else 0, 'frames': frames, **extra}; print(name, len(frames), 'frames', 'stride', result[name]['stride'], 'leg', round(leg, 3), 'width', len(frames[0]))
json.dump(result, open(out, 'w'), separators=(',', ':')); print(out, os.path.getsize(out) // 1024, 'KB')
