import bpy, os, sys, math
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
OUT = os.path.join(ROOT, 'public', 'assets')
WORK = os.path.join(ROOT, 'tools', 'blender', 'work')
os.makedirs(OUT, exist_ok=True); os.makedirs(WORK, exist_ok=True)

SUN_ELEV = math.radians(38)
SUN_AZ = math.radians(215)          # clockwise from north (+y)
SUN_DIR = np.array([math.sin(SUN_AZ) * math.cos(SUN_ELEV),
                    math.cos(SUN_AZ) * math.cos(SUN_ELEV), math.sin(SUN_ELEV)])


def reset(samples=32, engine='CYCLES'):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = engine
    s.cycles.device = 'CPU'
    s.cycles.samples = samples
    s.cycles.use_adaptive_sampling = False
    s.cycles.max_bounces = 4
    s.cycles.transparent_max_bounces = 12
    s.view_settings.view_transform = 'Standard'
    s.view_settings.look = 'None'
    s.world = bpy.data.worlds.new('World')
    s.world.use_nodes = True
    return s


def flat_world(color=(1, 1, 1), strength=1.0):
    n = bpy.context.scene.world.node_tree
    bg = next(x for x in n.nodes if x.type == 'BACKGROUND')
    bg.inputs['Color'].default_value = (*color, 1)
    bg.inputs['Strength'].default_value = strength
    return bg


def mesh_obj(name, verts, faces, uvs=None, mats=None, mat_idx=None, smooth=False, coll=None):
    """uvs: {layer_name: (nloops, 2) array}"""
    me = bpy.data.meshes.new(name)
    me.from_pydata(np.asarray(verts, float).tolist(), [], [list(map(int, f)) for f in faces])
    for k, uv in (uvs or {}).items():
        l = me.uv_layers.new(name=k)
        l.data.foreach_set('uv', np.asarray(uv, np.float32).ravel())
    for m in mats or []:
        me.materials.append(m)
    if mat_idx is not None:
        me.polygons.foreach_set('material_index', np.asarray(mat_idx, np.int32))
    me.polygons.foreach_set('use_smooth', np.full(len(me.polygons), smooth))
    me.update()
    o = bpy.data.objects.new(name, me)
    (coll or bpy.context.scene.collection).objects.link(o)
    return o


def principled(name, color=(.8, .8, .8), rough=.9):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = next(x for x in m.node_tree.nodes if x.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Specular IOR Level'].default_value = 0.0
    return m, b


def image_material(name, img, alpha=False, uv=None):
    m, b = principled(name)
    nt = m.node_tree
    t = nt.nodes.new('ShaderNodeTexImage'); t.image = img
    if uv:
        u = nt.nodes.new('ShaderNodeUVMap'); u.uv_map = uv
        nt.links.new(u.outputs['UV'], t.inputs['Vector'])
    nt.links.new(t.outputs['Color'], b.inputs['Base Color'])
    if alpha:
        nt.links.new(t.outputs['Alpha'], b.inputs['Alpha'])
    return m


def ortho_cam(loc, rot, scale):
    c = bpy.data.cameras.new('cam'); c.type = 'ORTHO'; c.ortho_scale = scale
    c.clip_end = 500
    o = bpy.data.objects.new('cam', c); o.location = loc; o.rotation_euler = rot
    bpy.context.scene.collection.objects.link(o)
    bpy.context.scene.camera = o
    return o


def render_array(w, h, alpha=False):
    """Render to a float RGBA array, bottom row first, scene-linear."""
    s = bpy.context.scene
    s.render.resolution_x, s.render.resolution_y, s.render.resolution_percentage = w, h, 100
    s.render.film_transparent = alpha
    s.render.image_settings.file_format = 'OPEN_EXR'
    s.render.image_settings.color_depth = '32'
    s.render.image_settings.color_mode = 'RGBA'
    p = os.path.join(WORK, f'_tmp_{os.getpid()}.exr')
    s.render.filepath = p
    bpy.ops.render.render(write_still=True)
    i = bpy.data.images.load(p, check_existing=False)
    a = np.empty(w * h * 4, np.float32); i.pixels.foreach_get(a)
    bpy.data.images.remove(i)
    return a.reshape(h, w, 4)


def to_srgb(a):
    a = np.clip(a, 0, 1)
    return np.where(a <= .0031308, a * 12.92, 1.055 * a ** (1 / 2.4) - .055)


def save_image(name, arr, alpha=False, quality=90, encode=True, folder=OUT):
    """Write a linear array (bottom row first) as WebP; encode -> sRGB transfer."""
    h, w = arr.shape[:2]
    px = np.ones((h, w, 4), np.float32)
    px[..., :3] = to_srgb(arr[..., :3]) if encode else np.clip(arr[..., :3], 0, 1)
    if alpha:
        px[..., 3] = np.clip(arr[..., 3], 0, 1)
    i = bpy.data.images.new(name, w, h, alpha=alpha, float_buffer=False)
    i.colorspace_settings.name = 'Non-Color'
    i.alpha_mode = 'CHANNEL_PACKED' if alpha else 'NONE'
    i.pixels.foreach_set(px.ravel())
    i.file_format = 'WEBP'
    p = os.path.join(folder, name + '.webp')
    i.filepath_raw = p
    i.save(quality=quality)
    bpy.data.images.remove(i)
    print('saved', p, os.path.getsize(p) // 1024, 'KB')
    return p


def dilate_rgb(a, steps=24):
    """Un-premultiply and bleed colour into transparent texels (avoids dark halos in mips)."""
    al = a[..., 3:4]
    rgb = np.where(al > .02, a[..., :3] / np.maximum(al, .02), 0)
    w = (al > .02).astype(np.float32)
    mean = (rgb * w).sum((0, 1)) / max(w.sum(), 1)
    for _ in range(steps):
        s = sum(np.roll(rgb * w, d, ax) for d, ax in ((1, 0), (-1, 0), (1, 1), (-1, 1)))
        n = sum(np.roll(w, d, ax) for d, ax in ((1, 0), (-1, 0), (1, 1), (-1, 1)))
        fill = (w == 0) & (n > 0)
        rgb = np.where(fill, s / np.maximum(n, 1), rgb); w = np.where(fill, 1, w)
    return np.concatenate([np.where(w > 0, rgb, mean), al], -1)


def load_tex(name, non_color=False):
    i = bpy.data.images.load(os.path.join(OUT, name + '.webp'), check_existing=True)
    i.colorspace_settings.name = 'Non-Color' if non_color else 'sRGB'
    return i


def args():
    return sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []


def blur(a, sig):
    r = int(sig * 3) + 1
    k = np.exp(-.5 * (np.arange(-r, r + 1) / sig)**2); k /= k.sum()
    for ax in (0, 1):
        p = np.pad(a, [(r, r) if i == ax else (0, 0) for i in range(a.ndim)], mode='edge')
        a = sum(k[i] * np.take(p, range(i, i + a.shape[ax]), axis=ax) for i in range(2 * r + 1))
    return a
