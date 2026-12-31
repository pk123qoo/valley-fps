"""Stage 1: ground tiles, material tiles and foliage cards, all rendered in Cycles.

Ground tiles are orthographic renders of real geometry (blades, leaves, pebbles)
scattered with wrap-around, so they tile seamlessly.
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *
from mathutils import noise as mnoise
rng = np.random.default_rng(3)
Q = args()[0] if args() else 'high'
RES = 1024 if Q == 'high' else 256
SPP = 48 if Q == 'high' else 8
ONLY = args()[1].split(',') if len(args()) > 1 else None


def torus_noise(nt, scale, detail=6, seed=0.0, rough=.55, kind='noise'):
    """Seamless 2D noise: map the unit tile onto a 4D torus."""
    N = nt.nodes; Lk = nt.links
    tc = N.new('ShaderNodeTexCoord'); sep = N.new('ShaderNodeSeparateXYZ')
    Lk.new(tc.outputs['UV'], sep.inputs[0])
    outs = []
    for ax in ('X', 'Y'):
        m = N.new('ShaderNodeMath'); m.operation = 'MULTIPLY'; m.inputs[1].default_value = 2 * math.pi
        Lk.new(sep.outputs[ax], m.inputs[0])
        for op in ('COSINE', 'SINE'):
            t = N.new('ShaderNodeMath'); t.operation = op; Lk.new(m.outputs[0], t.inputs[0]); outs.append(t)
    comb = N.new('ShaderNodeCombineXYZ')
    for k in range(3):
        Lk.new(outs[k].outputs[0], comb.inputs[k])
    add = N.new('ShaderNodeVectorMath'); add.operation = 'ADD'; add.inputs[1].default_value = (seed * 3.1, seed * 1.7, seed)
    Lk.new(comb.outputs[0], add.inputs[0])
    n = N.new('ShaderNodeTexNoise' if kind == 'noise' else 'ShaderNodeTexVoronoi')
    if kind == 'noise':
        n.noise_dimensions = '4D'; n.inputs['Detail'].default_value = detail; n.inputs['Roughness'].default_value = rough
    else:
        n.voronoi_dimensions = '4D'
        if kind == 'crack': n.feature = 'DISTANCE_TO_EDGE'
    n.inputs['Scale'].default_value = scale
    Lk.new(add.outputs[0], n.inputs['Vector']); Lk.new(outs[3].outputs[0], n.inputs['W'])
    return n.outputs['Factor' if kind == 'noise' else 'Distance']


def ramp(nt, src, stops):
    r = nt.nodes.new('ShaderNodeValToRGB'); nt.links.new(src, r.inputs[0])
    e = r.color_ramp.elements
    while len(e) < len(stops): e.new(.5)
    for el, (p, c) in zip(e, stops):
        el.position = p; el.color = (*c, 1)
    return r.outputs[0]


def mix(nt, f, a, b, mode='MIX'):
    m = nt.nodes.new('ShaderNodeMixRGB'); m.blend_type = mode
    for s, v in zip(m.inputs, (f, a, b)):
        if hasattr(v, 'is_linked'): nt.links.new(v, s)
        else: s.default_value = v if isinstance(v, (int, float)) else (*v, 1)
    return m.outputs[0]


def plane(mat, z=0, res=1, disp=None):
    n = res + 1
    g = np.linspace(-1, 2, 3 * res + 1) if disp else np.linspace(0, 1, n)
    X, Y = np.meshgrid(g, g); n = len(g)
    Z = disp(X, Y) if disp else np.full_like(X, z)
    v = np.stack([X, Y, Z], -1).reshape(-1, 3)
    i = (np.arange(n - 1)[:, None] * n + np.arange(n - 1)).ravel()
    f = np.stack([i, i + 1, i + n + 1, i + n], -1)
    uv = v[f.ravel(), :2]
    return mesh_obj('ground', v, f, {'UVMap': uv}, [mat], smooth=True)


def tile_noise(X, Y, seed, freq, octs=5, gain=.5):
    """Periodic perlin fbm on the unit square."""
    s = 0; a = 1
    for o in range(octs):
        f = int(freq * 2**o); r = np.random.default_rng(seed + o)
        an = r.random((f, f)) * 6.2832; gx, gy = np.cos(an), np.sin(an)
        x, y = X * f, Y * f; xi, yi = np.floor(x).astype(int), np.floor(y).astype(int); u, v = x - xi, y - yi
        g = lambda i, j, dx, dy: gx[(yi + j) % f, (xi + i) % f] * dx + gy[(yi + j) % f, (xi + i) % f] * dy
        su, sv = u**3 * (u * (6 * u - 15) + 10), v**3 * (v * (6 * v - 15) + 10)
        s = s + a * ((g(0, 0, u, v) * (1 - su) + g(1, 0, u - 1, v) * su) * (1 - sv) + (g(0, 1, u, v - 1) * (1 - su) + g(1, 1, u - 1, v - 1) * su) * sv)
        a *= gain
    return s


def soup(name, polys, cols, mat_name):
    """polys: (n, k, 3) of convex polygons with per-poly colour stored in an attribute."""
    n, k, _ = polys.shape
    o = mesh_obj(name, polys.reshape(-1, 3), np.arange(n * k).reshape(n, k))
    a = o.data.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
    c = np.ones((n, k, 4), np.float32); c[..., :3] = cols if cols.ndim == 3 else cols[:, None]
    a.data.foreach_set('color', c.ravel())
    m, b = principled(mat_name)
    at = m.node_tree.nodes.new('ShaderNodeAttribute'); at.attribute_name = 'Col'
    m.node_tree.links.new(at.outputs['Color'], b.inputs['Base Color'])
    o.data.materials.append(m)
    return o


def wrap(polys, cols):
    """Duplicate anything near a border on the opposite side."""
    P, C = [polys], [cols]
    c = polys.mean(1)
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            if dx or dy:
                x, y = c[:, 0] + dx, c[:, 1] + dy
                k = (x > -.2) & (x < 1.2) & (y > -.2) & (y < 1.2)
                P.append(polys[k] + [dx, dy, 0]); C.append(cols[k])
    return np.concatenate(P), np.concatenate(C)


def lerp_cols(a, b, t, jitter=.12):
    c = np.array(a) + (np.array(b) - np.array(a)) * t[:, None]
    return np.clip(c * (1 + rng.normal(0, jitter, (len(t), 1))), 0, 1)


def blades(n, L, W, zmax, flat=.35):
    """Bent grass blades seen from above."""
    p = rng.random((n, 2)); a = rng.random(n) * 6.283
    d = np.stack([np.cos(a), np.sin(a)], -1); s = np.stack([-d[:, 1], d[:, 0]], -1)
    l = L * rng.uniform(.5, 1.2, n); w = W * rng.uniform(.6, 1.2, n); z = rng.random(n) * zmax
    def pt(t, side, h): return np.concatenate([p + d * (l * t)[:, None] + s * (w * side)[:, None], (z * h)[:, None] + .001], -1)
    q1 = np.stack([pt(0, -1, .2), pt(0, 1, .2), pt(.5, .8, 1), pt(.5, -.8, 1)], 1)
    q2 = np.stack([pt(.5, -.8, 1), pt(.5, .8, 1), pt(1, .08, .75), pt(1, -.08, .75)], 1)
    return np.concatenate([q1, q2]), n


def leaves(n, L, W, zmax):
    p = rng.random((n, 2)); a = rng.random(n) * 6.283; z = rng.random(n) * zmax + .002
    d = np.stack([np.cos(a), np.sin(a)], -1); s = np.stack([-d[:, 1], d[:, 0]], -1)
    l = L * rng.uniform(.6, 1.2, n); w = W * rng.uniform(.6, 1.2, n); tilt = rng.normal(0, .35, (n, 2))
    P = []
    for t, u in ((-.5, 0), (-.25, .8), (.1, 1), (.5, 0), (.1, -1), (-.25, -.8)):
        zz = z + l * t * tilt[:, 0] + w * u * tilt[:, 1]
        P.append(np.concatenate([p + d * (l * t)[:, None] + s * (w * u)[:, None], np.maximum(zz, .001)[:, None]], -1))
    return np.stack(P, 1)


def pebbles(n, r0, r1, col):
    P, C = [], []
    for _ in range(n):
        r = r0 + (r1 - r0) * rng.random()**3; c = rng.random(2); k = 9
        a = np.sort(rng.random(k)) * 6.283; el = rng.uniform(.65, 1, 1)
        rot = rng.random() * 6.283
        ring = np.stack([np.cos(a), np.sin(a) * el], -1) * r * rng.uniform(.85, 1.1, (k, 1))
        ring = ring @ np.array([[math.cos(rot), math.sin(rot)], [-math.sin(rot), math.cos(rot)]])
        base = np.array(col) * rng.uniform(.6, 1.35) * (1 + rng.normal(0, .06, 3))
        lv = [(1, 0), (.93, .45), (.62, .8), (0.001, .9)]
        for (s0, h0), (s1, h1) in zip(lv, lv[1:]):
            for i in range(k):
                j = (i + 1) % k
                P.append([[*(c + ring[i] * s0), r * h0], [*(c + ring[j] * s0), r * h0], [*(c + ring[j] * s1), r * h1], [*(c + ring[i] * s1), r * h1]])
                C.append(base)
    return np.array(P), np.clip(np.array(C), 0, 1)


def shoot_tile(name, gamma=1.0, target=None):
    flat_world((1, 1, 1), .75)
    l = bpy.data.lights.new('s', 'SUN'); l.energy = 1.1; l.angle = .3
    o = bpy.data.objects.new('s', l); o.rotation_euler = (math.radians(38), 0, math.radians(30)); bpy.context.scene.collection.objects.link(o)
    ortho_cam((.5, .5, 5), (0, 0, 0), 1)
    a = render_array(RES, RES)
    if target is not None:      # pin the average albedo, so tiles blend predictably
        a[..., :3] *= np.array(target) / a[..., :3].mean((0, 1))
    save_image(name, a, quality=88)


def t_grass():
    reset(SPP); m, b = principled('soil', (.06, .045, .025)); plane(m)
    P, C = [], []
    for n, L, W, z, a, bcol in ((26000, .07, .0028, .03, (.10, .15, .03), (.20, .27, .06)), (5000, .08, .0026, .04, (.26, .27, .09), (.38, .33, .16)), (12000, .055, .003, .05, (.13, .21, .04), (.26, .34, .08))):
        q, k = blades(n, L, W, z); c = lerp_cols(a, bcol, rng.random(k)); P.append(q); C.append(np.concatenate([c * .85, c]))
    soup('g', *wrap(np.concatenate(P), np.concatenate(C)), 'g'); shoot_tile('t_grass', target=(.118, .148, .045))


def t_forest():
    reset(SPP); m, b = principled('soil', (.05, .034, .02)); plane(m)
    p = leaves(5200, .042, .013, .02); c = lerp_cols((.12, .06, .025), (.30, .17, .07), rng.random(len(p)), .2)
    q, k = blades(15000, .05, .0009, .018); cq = lerp_cols((.15, .08, .035), (.28, .17, .08), rng.random(k))
    g, kg = blades(2600, .05, .0025, .04); cg = lerp_cols((.08, .13, .03), (.17, .23, .06), rng.random(kg))
    soup('l', *wrap(p, c), 'l'); soup('n', *wrap(q, np.concatenate([cq, cq])), 'n'); soup('g', *wrap(g, np.concatenate([cg, cg])), 'g')
    t, kt = blades(60, .22, .003, .03); soup('tw', *wrap(t, np.full((kt * 2, 3), (.13, .09, .055))), 'tw')
    shoot_tile('t_forest', target=(.105, .075, .042))


def t_dirt():
    reset(SPP); m, b = principled('soil'); nt = m.node_tree
    f = torus_noise(nt, 2.2, 10, 1, .65); c = ramp(nt, f, [(.3, (.13, .09, .055)), (.7, (.27, .20, .13))]); nt.links.new(c, b.inputs['Base Color'])
    plane(m, res=200, disp=lambda X, Y: .035 * tile_noise(X, Y, 5, 4, 6, .55) - .008)
    P, C = pebbles(1500, .002, .020, (.28, .25, .21)); soup('p', *wrap(P, C), 'p'); shoot_tile('t_dirt', target=(.20, .155, .108))


def t_rock():
    reset(SPP); m, b = principled('rock'); nt = m.node_tree
    c = ramp(nt, torus_noise(nt, 1.6, 12, 2, .7), [(.3, (.13, .125, .115)), (.5, (.27, .26, .24)), (.72, (.42, .40, .37))])
    moss = ramp(nt, torus_noise(nt, 1.1, 8, 7, .6), [(.55, (0, 0, 0)), (.68, (1, 1, 1))])
    c = mix(nt, moss, c, (.13, .14, .07)); nt.links.new(c, b.inputs['Base Color'])
    def d(X, Y):
        r = 1 - np.abs(tile_noise(X, Y, 9, 3, 6, .5)) * 2.4
        s = tile_noise(X, Y, 19, 5, 2) * 5; s = (np.floor(s) + np.clip((s % 1) * 5, 0, 1)) * .012
        return .055 * r + s
    plane(m, res=260, disp=d); shoot_tile('t_rock', target=(.215, .205, .185))


def flat_tile(name, build, target=None):
    """Tiles from purely procedural shaders, baked through Cycles EMIT."""
    s = reset(4); m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial'); em = nt.nodes.new('ShaderNodeEmission'); nt.links.new(em.outputs[0], out.inputs[0])
    nt.links.new(build(nt), em.inputs['Color'])
    img = bpy.data.images.new(name, RES, RES, float_buffer=True); img.colorspace_settings.name = 'Non-Color'
    t = nt.nodes.new('ShaderNodeTexImage'); t.image = img; nt.nodes.active = t
    o = plane(m); bpy.context.view_layer.objects.active = o; o.select_set(True)
    bpy.ops.object.bake(type='EMIT', margin=0)
    a = np.empty(RES * RES * 4, np.float32); img.pixels.foreach_get(a); a = a.reshape(RES, RES, 4)
    if target is not None: a[..., :3] *= np.array(target) / a[..., :3].mean((0, 1))
    save_image(name, a, quality=88)


def math_node(nt, op, a, b=0.0):
    m = nt.nodes.new('ShaderNodeMath'); m.operation = op
    for s, v in zip(m.inputs, (a, b)):
        if hasattr(v, 'is_linked'): nt.links.new(v, s)
        else: s.default_value = v
    return m.outputs[0]


def uv_axis(nt, ax):
    tc = nt.nodes.new('ShaderNodeTexCoord'); s = nt.nodes.new('ShaderNodeSeparateXYZ'); nt.links.new(tc.outputs['UV'], s.inputs[0]); return s.outputs[ax]


def groove(nt, ax, count, width):
    f = math_node(nt, 'FRACT', math_node(nt, 'MULTIPLY', uv_axis(nt, ax), count)); return math_node(nt, 'LESS_THAN', f, width)


def m_concrete(nt):
    c = ramp(nt, torus_noise(nt, 1.0, 10, 1, .62), [(.3, (.30, .29, .27)), (.7, (.50, .49, .46))])
    c = mix(nt, .5, c, ramp(nt, torus_noise(nt, 22, 4, 4), [(.35, (.35, .35, .35)), (.65, (.65, .65, .65))]), 'OVERLAY')
    cr = ramp(nt, torus_noise(nt, 1.6, kind='crack', seed=3), [(0, (.35, .35, .35)), (.012, (1, 1, 1))]); return mix(nt, .7, c, cr, 'MULTIPLY')


def m_asphalt(nt):
    c = ramp(nt, torus_noise(nt, 45, 3, 1), [(.3, (.035, .035, .037)), (.7, (.15, .15, .15))])
    c = mix(nt, .5, c, ramp(nt, torus_noise(nt, .9, 6, 6), [(.35, (.3, .3, .3)), (.7, (.7, .68, .66))]), 'OVERLAY')
    cr = ramp(nt, torus_noise(nt, 1.3, kind='crack', seed=9), [(0, (.35, .35, .35)), (.007, (1, 1, 1))]); return mix(nt, .45, c, cr, 'MULTIPLY')


def m_plaster(nt):
    c = ramp(nt, torus_noise(nt, .8, 9, 2, .6), [(.3, (.42, .36, .27)), (.6, (.60, .54, .43))])
    d = ramp(nt, torus_noise(nt, 1.7, 9, 5, .7), [(.60, (1, 1, 1)), (.64, (.50, .46, .42))]); return mix(nt, 1.0, c, d, 'MULTIPLY')


def m_brick(nt):
    tc = nt.nodes.new('ShaderNodeTexCoord'); b = nt.nodes.new('ShaderNodeTexBrick'); nt.links.new(tc.outputs['UV'], b.inputs['Vector'])
    for k, v in {'Scale': 1, 'Brick Width': 1 / 8, 'Row Height': 1 / 24, 'Mortar Size': .0045, 'Mortar Smooth': .2, 'Bias': 0}.items(): b.inputs[k].default_value = v
    for k, v in {'Color1': (.30, .10, .06), 'Color2': (.20, .07, .045), 'Mortar': (.33, .31, .28)}.items(): b.inputs[k].default_value = (*v, 1)
    return mix(nt, .65, b.outputs['Color'], ramp(nt, torus_noise(nt, 3, 8, 2), [(.3, (.3, .3, .3)), (.7, (.72, .72, .72))]), 'OVERLAY')


def m_metal(nt):       # painted corrugated steel; tinted per object at runtime
    f = math_node(nt, 'MULTIPLY', uv_axis(nt, 'X'), 8 * 2 * math.pi); s = math_node(nt, 'ADD', math_node(nt, 'MULTIPLY', math_node(nt, 'SINE', f), .5), .5)
    c = ramp(nt, s, [(0, (.42, .42, .42)), (.35, (.70, .70, .70)), (1, (.85, .85, .85))])
    r = ramp(nt, torus_noise(nt, 1.5, 11, 3, .72), [(.56, (0, 0, 0)), (.63, (1, 1, 1))]); return mix(nt, r, c, (.36, .19, .10))


def m_steel(nt):       # flat painted metal
    c = ramp(nt, torus_noise(nt, 1.4, 9, 2, .6), [(.3, (.62, .62, .62)), (.7, (.82, .82, .82))])
    r = ramp(nt, torus_noise(nt, 2.4, 12, 8, .75), [(.60, (0, 0, 0)), (.65, (1, 1, 1))]); return mix(nt, r, c, (.30, .15, .08))


def m_wood(nt):
    n = nt.nodes.new('ShaderNodeTexNoise'); n.noise_dimensions = '3D'; tc = nt.nodes.new('ShaderNodeTexCoord'); mp = nt.nodes.new('ShaderNodeMapping')
    c = ramp(nt, torus_noise(nt, 2.5, 8, 4, .7), [(.3, (.16, .10, .055)), (.7, (.36, .25, .15))])
    f = math_node(nt, 'SINE', math_node(nt, 'ADD', math_node(nt, 'MULTIPLY', uv_axis(nt, 'X'), 6.2832 * 40), math_node(nt, 'MULTIPLY', torus_noise(nt, 1.2, 3, 2), 14)))
    c = mix(nt, .35, c, ramp(nt, math_node(nt, 'ADD', math_node(nt, 'MULTIPLY', f, .5), .5), [(0, (.3, .3, .3)), (1, (.62, .62, .62))]), 'OVERLAY')
    return mix(nt, groove(nt, 'X', 6, .035), c, (.035, .025, .015))


def m_cloth(nt):       # sandbags / camouflage base, neutral so it can be tinted
    a = torus_noise(nt, 1.6, 2, 1); b = torus_noise(nt, 1.9, 2, 6)
    c = ramp(nt, a, [(.47, (.62, .60, .52)), (.49, (.36, .38, .28))]); c = mix(nt, ramp(nt, b, [(.55, (0, 0, 0)), (.57, (1, 1, 1))]), c, (.17, .16, .11))
    return mix(nt, .3, c, ramp(nt, torus_noise(nt, 40, 2, 3), [(.35, (.3, .3, .3)), (.65, (.7, .7, .7))]), 'OVERLAY')


def m_bark(nt):
    v = math_node(nt, 'SINE', math_node(nt, 'ADD', math_node(nt, 'MULTIPLY', uv_axis(nt, 'X'), 6.2832 * 9), math_node(nt, 'MULTIPLY', torus_noise(nt, 1.8, 7, 2, .65), 26)))
    c = ramp(nt, math_node(nt, 'ADD', math_node(nt, 'MULTIPLY', v, .5), .5), [(0, (.035, .026, .02)), (.4, (.12, .09, .065)), (1, (.24, .19, .145))])
    return mix(nt, .5, c, ramp(nt, torus_noise(nt, 9, 6, 5), [(.3, (.25, .25, .25)), (.7, (.75, .75, .75))]), 'OVERLAY')


def m_noise(nt):       # RGB = three independent seamless noises (water, variation)
    c = nt.nodes.new('ShaderNodeCombineColor')
    for i, (s, sc) in enumerate(((1, 1.6), (5, 2.1), (9, 1.1))): nt.links.new(torus_noise(nt, sc, 5, s), c.inputs[i])
    return c.outputs[0]


# ---- foliage cards ---------------------------------------------------------
def shoot_card(name, w, h, scale, center):
    flat_world((1, 1, 1), .9)
    l = bpy.data.lights.new('s', 'SUN'); l.energy = .7; l.angle = .5
    o = bpy.data.objects.new('s', l); o.rotation_euler = (math.radians(25), math.radians(10), 0); bpy.context.scene.collection.objects.link(o)
    ortho_cam((center[0], center[1], 5), (0, 0, 0), scale)
    a = dilate_rgb(render_array(w, h, True)); save_image(name, a, alpha=True, quality=92)


def sticks(a, b, w0, w1, z, col, P, C):
    """Vectorised thin quads from a to b."""
    d = b - a; d = d / (np.linalg.norm(d, axis=1, keepdims=True) + 1e-9); s = np.stack([-d[:, 1], d[:, 0]], -1); Z = z[:, None]
    P.append(np.stack([np.concatenate([q, Z], 1) for q in (a - s * w0, a + s * w0, b + s * w1, b - s * w1)], 1)); C.append(np.broadcast_to(col, (len(a), 3)).astype(float))


def c_pine():
    """A conifer branch: x 0..1 outwards from the trunk, y -.5..+.5, fine needles at real scale."""
    reset(SPP); P, C = [], []; bark = np.array((.085, .062, .042))
    def twig(a, b, L, z, w):
        a, b = np.array(a, float), np.array(b, float); ln = np.linalg.norm(b - a); n = int(ln * 620); t = np.tile(np.linspace(0, 1, n), 2); sd = np.repeat([-1, 1], n); an = math.atan2(*(b - a)[::-1]); q = an + sd * rng.uniform(.45, 1.15, 2 * n); l = L * rng.uniform(.65, 1.15, 2 * n) * (1 - .4 * t); p = a + (b - a) * t[:, None]
        sticks(np.array([a]), np.array([b]), w, w * .4, np.array([z]), bark, P, C); tip = np.clip((t - .72) / .28, 0, 1)[:, None]; base = np.array((.030, .058, .026)) + rng.random((2 * n, 1)) * np.array((.034, .050, .022)); new = np.array((.085, .125, .045)); sticks(p, p + np.stack([np.cos(q), np.sin(q)], -1) * l[:, None], .0011, .0005, z + rng.random(2 * n) * .02, base * (1 - tip * .5) + new * tip * .5, P, C)
    lim = lambda e: np.clip(e, (0, -.485), (.985, .485)); twig((0, 0), (.965, .0), .024, .03, .009)
    for i in range(26):
        t = .04 + i / 26 * .90 + rng.uniform(-.008, .008)
        for sd in (-1, 1):
            if rng.random() < .10: continue
            ln = .43 * (1 - t)**.7 * rng.uniform(.62, 1.12) + .03; a = sd * rng.uniform(.62, .98); e = lim(np.array([t + math.cos(a) * ln, math.sin(a) * ln])); z = rng.random() * .05; twig((t, 0), e, .022, z, .0032)
            for k in np.arange(.22, .95, .17):
                q = np.array([t, 0]) + (e - [t, 0]) * k; a2 = a + (1 if int(k * 100) % 2 else -1) * rng.uniform(.45, .8); l2 = ln * .30 * (1.1 - k * .6); twig(q, lim(q + np.array([math.cos(a2), math.sin(a2)]) * l2), .019, z + .01, .0018)
    soup('p', np.concatenate(P), np.clip(np.concatenate(C), 0, 1), 'p'); shoot_card('c_pine', RES, RES, 1, (.5, 0))


def leaf_poly(p, a, L, W, z, col, P, C):
    d = np.array([math.cos(a), math.sin(a)]); s = np.array([-d[1], d[0]])
    for sd, sh in ((1, 1.12), (-1, .86)):
        P.append([[*(p + d * L * t + s * W * u * sd), z + abs(u) * .012] for t, u in ((0, 0), (.25, .75), (.55, 1), (1, 0))]); C.append(np.array(col) * sh)


def leaf_card(name, L, W, c0, c1, n_side, droop):
    """A leafy twig growing up from the bottom centre of the card. Leaves are small,
    individually angled and lit, with a visible midrib and some gaps between them."""
    reset(SPP); P, C, S_, K = [], [], [], []; bark = np.array((.10, .075, .05)); c0, c1 = np.array(c0), np.array(c1)
    def leaf(p, a, z):
        l = L * rng.uniform(.62, 1.15); w = W * rng.uniform(.75, 1.15); t = rng.random()**1.3; col = (c0 + (c1 - c0) * t) * rng.uniform(.82, 1.15); d = np.array([math.cos(a), math.sin(a)]); s = np.array([-d[1], d[0]]); fold = rng.uniform(.1, .5); tw = rng.normal(0, .55); pitch = rng.normal(0, .5); fs = rng.uniform(.45, 1)
        prof = ((0, 0), (.12, .45), (.34, .96), (.58, .92), (.82, .5), (1, 0)); q = p + d * l * .12
        if not (.012 < q[0] + d[0] * l < .988 and .005 < q[1] + d[1] * l < .99): return
        for sd in (1, -1):
            P.append([[*(q + d * l * u + s * w * v * sd * fs), z + l * u * pitch * .5 + w * v * (fold + tw * sd)] for u, v in prof]); C.append(np.clip(col * (1.06 if sd > 0 else .92), 0, 1))
        sticks(np.array([p]), np.array([q + d * l * .9]), .0009, .0004, np.array([z + l * .45 * pitch * .5 + .004]), col * 1.5 + .01, S_, K)
    def twig(a, b, z, w, n):
        a, b = np.array(a, float), np.array(b, float); sticks(np.array([a]), np.array([b]), w, w * .35, np.array([z]), bark, S_, K); an = math.atan2(*(b - a)[::-1])
        for i in range(n):
            t = (i + .8) / n; sd = 1 if i % 2 else -1; p = a + (b - a) * min(t, 1); leaf(p, an + sd * rng.uniform(.45, 1.25) - droop * math.cos(an) * .3, z + rng.uniform(.0, .10))
        leaf(b, an + rng.normal(0, .25), z + .05)
    twig((.5, 0), (.5 + rng.uniform(-.04, .04), .88), .02, .007, 22)
    for i in range(n_side):
        t = .06 + i / n_side * .80; sd = 1 if i % 2 else -1; ln = .47 * (math.sin(math.pi * min(t * .82 + .22, 1))**.6) * rng.uniform(.68, 1.05); a = 1.571 - sd * rng.uniform(.62, 1.18); o = np.array([.5, t * .88]); e = np.clip(o + np.array([math.cos(a), math.sin(a)]) * ln, (.05, .02), (.95, .95)); z = rng.random() * .08; twig(o, e, z, .0036, max(5, int(ln * 40)))
        for k in (.4, .68):
            q = o + (e - o) * k; a2 = a + rng.choice([-1, 1]) * rng.uniform(.5, .9); twig(q, np.clip(q + np.array([math.cos(a2), math.sin(a2)]) * ln * .42, (.05, .02), (.95, .95)), z + .02, .002, max(4, int(ln * 17)))
    soup('l', np.array(P), np.array(C), 'l'); soup('s', np.concatenate(S_), np.clip(np.concatenate(K), 0, 1), 's'); shoot_card(name, RES, RES, 1, (.5, .5))


def c_leaf(): leaf_card('c_leaf', .070, .0165, (.040, .066, .016), (.115, .145, .036), 15, .3)
def c_leaf2(): leaf_card('c_leaf2', .050, .0165, (.062, .090, .022), (.165, .185, .052), 17, .8)


def c_grass():
    """Grass clump seen from the side; second half of the card has seed heads."""
    reset(SPP); P, C = [], []
    for half in (0, 1):
        for i in range(95):
            x = half + .5 + rng.normal(0, .17); x = min(max(x, half + .12), half + .88); H = rng.uniform(.35, .93); lean = rng.normal(0, .16) + (x - half - .5) * .55; w = rng.uniform(.007, .013)
            c0, c1 = np.array((.055, .085, .018)), np.array((.24, .32, .075)) if rng.random() < .72 else np.array((.42, .37, .17)); z = rng.random() * .2; pts = []
            for k in range(7):
                t = k / 6; pts.append((min(max(x + lean * t**1.8, half + .02), half + .98), H * t * (1 - .12 * abs(lean) * t), w * (1 - t)**.7 + .0008))
            for k in range(6):
                a, b = pts[k], pts[k + 1]; P.append([[a[0] - a[2], a[1], z], [a[0] + a[2], a[1], z], [b[0] + b[2], b[1], z], [b[0] - b[2], b[1], z]]); t = (k + .5) / 6; C.append(c0 + (c1 - c0) * t)
            if half and i % 7 == 0:
                q = pts[-1]
                for k in range(9): leaf_poly(np.array([q[0] + rng.normal(0, .006), q[1] - .01 * k + .03]), 1.57 + rng.normal(0, .6), .028, .006, z + .01, (.45, .36, .18), P, C)
    soup('g', np.array(P), np.clip(np.array(C), 0, 1), 'g'); shoot_card('c_grass', RES, RES // 2, 2, (1, .5))


JOBS = dict(t_grass=t_grass, t_forest=t_forest, t_dirt=t_dirt, t_rock=t_rock, c_pine=c_pine, c_leaf=c_leaf, c_leaf2=c_leaf2, c_grass=c_grass)
for n in ('concrete', 'asphalt', 'plaster', 'brick', 'metal', 'steel', 'wood', 'cloth', 'bark', 'noise'):
    JOBS['m_' + n] = (lambda n=n: flat_tile('m_' + n, globals()['m_' + n]))
if __name__ == '__main__':
    for k, f in JOBS.items():
        if not ONLY or k in ONLY: f()
    if ONLY: sys.exit()
    # contact sheet for review
    s = 256; names = list(JOBS); sheet = np.ones((s * 4, s * 6, 4), np.float32) * .5
    for i, n in enumerate(names):
        im = load_tex(n); w, h = im.size; a = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(a); a = a.reshape(h, w, 4)[::h // s, ::h // s][:s, :s]
        r, c = 3 - i // 6, i % 6; al = a[..., 3:4] if n.startswith('c_') else 1; sheet[r * s:(r + 1) * s, c * s:(c + 1) * s, :3] = a[..., :3] * al + .75 * (1 - al)
    im = bpy.data.images.new('sheet', s * 6, s * 4); im.pixels.foreach_set(sheet.ravel()); im.filepath_raw = os.path.join(WORK, 'sheet.png'); im.file_format = 'PNG'; im.save()
