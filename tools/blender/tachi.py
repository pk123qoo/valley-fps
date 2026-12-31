"""Tachi for the first-person view -> public/assets/tachi.glb. Usage: blender -b -P tachi.py -- [preview]

The sword is built along a curve s (metres): grip origin at 0, guard at S0, tip at S1.
Blender axes: blade +Z, cutting edge +Y, thickness X. In Three.js: blade +Y, edge -Z.
`preview` also renders review pictures to tools/blender/work/.
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *
from mathutils import Matrix, Vector

S0, S1, POMMEL = .125, .125 + .765, -.145      # 76.5 cm blade, 27 cm hilt
TIP = .038                                     # length of the point section (kissaki)

MATS = {   # colour, roughness, metallic
    'steel': ((.50, .52, .55), .20, 1), 'temper': ((.86, .88, .90), .38, 1), 'gold': ((.83, .56, .22), .30, 1), 'iron': ((.055, .052, .05), .45, .9),
    'rayskin': ((.70, .66, .56), .75, 0), 'wrap': ((.018, .022, .045), .85, 0),
}

# Deepest curve near the hilt (koshizori), the shape that sets a tachi apart
_s = np.linspace(POMMEL - .02, S1, 4000)
_k = np.where(_s < S0, .30, .12 + .75 * np.exp(-np.maximum(_s - S0, 0) / .26))
_th = np.cumsum(_k) * (_s[1] - _s[0]); _th -= np.interp(0, _s, _th)
_y = np.cumsum(-np.sin(_th)) * (_s[1] - _s[0]); _z = np.cumsum(np.cos(_th)) * (_s[1] - _s[0]); _y -= np.interp(0, _s, _y); _z -= np.interp(0, _s, _z)


def at(s, x, w):
    """Point at length s, x across the thickness, w towards the cutting edge."""
    t = np.interp(s, _s, _th)
    return np.stack(np.broadcast_arrays(x, np.interp(s, _s, _y) + w * np.cos(t), np.interp(s, _s, _z) + w * np.sin(t)), -1)


def sheet(name, grid, mat, closed=False, smooth=True, flip=False):
    """Surface through a (rows, cols, 3) grid of points."""
    r, c = grid.shape[:2]; f = []
    for i in range(r - 1):
        for j in range(c if closed else c - 1):
            q = (i * c + j, i * c + (j + 1) % c, (i + 1) * c + (j + 1) % c, (i + 1) * c + j); f.append(q[::-1] if flip else q)
    return mesh_obj(name, grid.reshape(-1, 3), f, None, [mat], None, smooth)


def solid(name, outline, stations, mat):
    """Closed body: outline (n, 2) in (x, w), scaled by k at each (s, k). Sharp rims."""
    out = [sheet(name, np.stack([at(np.full(len(outline), s), outline[:, 0] * k, outline[:, 1] * k) for s, k in (a, b)]), mat, closed=True) for a, b in zip(stations, stations[1:])]
    for (s, k), up in ((stations[0], False), (stations[-1], True)):
        v = at(np.full(len(outline), s), outline[:, 0] * k, outline[:, 1] * k); idx = list(range(len(v)))
        out.append(mesh_obj(name, v, [idx if up else idx[::-1]], None, [mat]))
    return out


def oval(rx, rw, n=40, lobes=0.):
    a = np.linspace(0, 2 * np.pi, n, endpoint=False); r = 1 + lobes * (np.abs(np.cos(2 * a)) ** .6 - 1)
    return np.stack([np.cos(a) * rx * r, np.sin(a) * rw * r], -1)


def blade(M):
    s = np.unique(np.concatenate([np.linspace(S0, S1 - TIP, 170), S1 - TIP * (1 - np.linspace(0, 1, 26) ** .8)]))
    u = (s - S0) / (S1 - S0); w = .031 - .011 * u; t = .0072 - .0026 * u            # tapers towards the point (funbari)
    tip = np.clip((s - (S1 - TIP)) / TIP, 0, 1); back = -w / 2
    edge = back + w * np.sqrt(np.maximum(1 - tip ** 2.1, 0))
    ridge = back + (edge - back) * .34; th = t / 2 * np.sqrt(np.maximum(1 - tip ** 2, 0)); bevel = back + (edge - back) * .05
    wave = .60 + .055 * np.sin(s * 210) + .04 * np.sin(s * 97 + 1) + .025 * np.sin(s * 431 + 2)      # temper line (hamon)
    ham = ridge + (edge - ridge) * wave; hx = th * (1 - wave)
    out = []
    for sg in (1, -1):
        for a, b, m in (((0, back), (th * .72, bevel), 'steel'), ((th * .72, bevel), (th, ridge), 'steel'), ((th, ridge), (hx, ham), 'steel'), ((hx, ham), (0, edge), 'temper')):
            out.append(sheet('blade', np.stack([at(s, sg * np.broadcast_to(p[0], s.shape), p[1]) for p in (a, b)], 1), M[m], flip=sg < 0))
    return out


def hilt(M):
    a, z = POMMEL + .010, S0 - .022; out = []
    body = lambda s: 1 - .10 * np.sin(np.clip((s - a) / (z - a), 0, 1) * np.pi)      # slight waist
    RX, RW = .0125, .0185
    out += solid('hilt', oval(RX, RW), [(s, body(s)) for s in np.linspace(a, z, 14)], M['rayskin'])
    pitch, half = .046, .0054
    for d, lift in ((1, .0011), (-1, .0019)):                                         # two crossing pairs of flat cord leave diamonds
        for start in (0, .5):
            n = 170; f = np.linspace(0, (z - a) / pitch, n) * 2 * np.pi; ang = d * f + start * 2 * np.pi; mid = a + f / (2 * np.pi) * pitch
            cols = []
            for e, up in ((-half, -.0006), (-half * .8, lift), (0, lift + .0004), (half * .8, lift), (half, -.0006)):
                q = np.clip(mid + e, a + .004, z); k = body(q); cols.append(at(q, np.cos(ang) * (RX * k + up), np.sin(ang) * (RW * k + up)))
            out.append(sheet('wrap', np.stack(cols, 1), M['wrap'], flip=d > 0))
    cap = oval(.0160, .0222)
    out += solid('cap', cap, [(POMMEL - .004, .62), (POMMEL - .001, .86), (POMMEL + .004, .98), (POMMEL + .019, 1), (POMMEL + .021, .95)], M['gold'])
    out += solid('collar', cap, [(z - .001, .95), (z + .001, 1), (z + .013, 1), (z + .0145, .95)], M['gold'])
    return out


def guard(M):
    g = S0 - .007; out = solid('guard', oval(.034, .038, 96, .13), [(g - .0024, .95), (g - .0016, 1), (g + .0016, 1), (g + .0024, .95)], M['iron'])
    out += solid('guard_rim', oval(.0346, .0386, 96, .13), [(g - .0011, 1), (g + .0011, 1)], M['gold'])
    for s in (g - .0042, g + .0024): out += solid('washer', oval(.0155, .0215), [(s, 1), (s + .0018, 1)], M['gold'])
    c = np.array([(0, -.0172), (.0036, -.0160), (.0052, -.004), (.0016, .0158), (0, .0172), (-.0016, .0158), (-.0052, -.004), (-.0036, -.0160)])
    return out + solid('blade_collar', c, [(g + .004, 1.04), (S0 + .024, 1), (S0 + .0255, .95)], M['gold'])


def build():
    M = {}
    for k, (c, r, m) in MATS.items():
        M[k], b = principled(k, c, r); b.inputs['Metallic'].default_value = m; b.inputs['Specular IOR Level'].default_value = .5
    parts = blade(M) + hilt(M) + guard(M)
    bpy.ops.object.select_all(action='DESELECT')
    for o in parts: o.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]; bpy.ops.object.join(); o = parts[0]; o.name = o.data.name = 'tachi'
    for n, s, w in (('blade_base', S0 + .03, .012), ('blade_tip', S1, -.010)):
        e = bpy.data.objects.new(n, None); e.location = at(s, 0., w).tolist(); bpy.context.scene.collection.objects.link(e); e.select_set(True)
    return o


def preview(s):
    bg = flat_world(); nt = s.world.node_tree; e = nt.nodes.new('ShaderNodeTexEnvironment'); e.image = load_tex('sky'); nt.links.new(e.outputs['Color'], bg.inputs['Color'])      # reflections as in the game
    l = bpy.data.lights.new('sun', 'SUN'); l.energy = 3; l.angle = .1; lo = bpy.data.objects.new('sun', l); lo.rotation_euler = (.5, .9, 0); s.collection.objects.link(lo)
    s.view_settings.view_transform = 'AgX'
    for n, p, q, scale, res in (('side', (3, -.06, .37), (0, -.06, .37), 1.16, (1500, 460)), ('hilt', (3, 1.2, .9), (0, 0, .03), .34, (1400, 700)), ('point', (3, .5, 1.0), (0, float(np.interp(S1, _s, _y)) + .01, float(np.interp(S1, _s, _z)) - .08), .24, (1400, 600))):
        c = ortho_cam(p, (0, 0, 0), scale); f = (Vector(q) - Vector(p)).normalized(); up = Vector((0, 1, 0))      # sword lies horizontally in the picture
        r = f.cross(up).normalized(); u = r.cross(f)
        c.rotation_euler = Matrix((r, u, -f)).transposed().to_euler()
        s.render.resolution_x, s.render.resolution_y = res; s.render.image_settings.file_format = 'PNG'; s.render.filepath = os.path.join(WORK, f'tachi_{n}.png'); bpy.ops.render.render(write_still=True)


if __name__ == '__main__':
    s = reset(16); o = build(); path = os.path.join(OUT, 'tachi.glb')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_yup=True, export_animations=False, export_normals=True, export_texcoords=False)
    print('glb tachi', os.path.getsize(path) // 1024, 'KB tris', sum(len(p.vertices) - 2 for p in o.data.polygons))
    if 'preview' in args(): preview(s)
