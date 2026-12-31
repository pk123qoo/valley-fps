"""Stage 2: models. Writes work/assets.blend, the GLB files and map.json."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *
import json, bmesh
import layout as LY
import cars as carlib
reset()
rng = np.random.default_rng(5)
L = LY.build(); M = LY.masks(L); TREES, ROCKS, BUSHES = LY.scatter(L, M)
H = lambda x, y: float(LY.sample(L['h'], x, y))
R3 = lambda v: [round(float(a), 3) for a in v]

# ---------------------------------------------------------------- vegetation
bark = image_material('bark', load_tex('m_bark'))
MATS = {k: image_material(k, load_tex(t), alpha=True) for k, t in (('pine', 'c_pine'), ('leaf', 'c_leaf'), ('leaf2', 'c_leaf2'))}


class Veg:
    def __init__(s): s.v, s.f, s.uv, s.n, s.ao, s.m = [], [], [], [], [], []

    def quad(s, pts, uv, nrm, ao, mat):
        b = len(s.v); s.v += [list(p) for p in pts]; s.f.append(list(range(b, b + len(pts))))
        s.uv += uv; s.n += [list(n) for n in nrm]; s.ao += ao; s.m.append(mat)

    def tube(s, path, radii, seg=7, ao=(.55, .9), vscale=.4):
        path = [np.array(p, float) for p in path]; rings = []; dist = 0
        for i, (p, r) in enumerate(zip(path, radii)):
            d = path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]; d /= np.linalg.norm(d)
            a = np.cross(d, [0, 1, 0] if abs(d[1]) < .9 else [1, 0, 0]); a /= np.linalg.norm(a); b = np.cross(d, a)
            if i: dist += np.linalg.norm(p - path[i - 1])
            rings.append([(p + r * (math.cos(t) * a + math.sin(t) * b), math.cos(t) * a + math.sin(t) * b, k / seg, dist * vscale) for k in range(seg + 1) for t in [k / seg * 6.28318]])
        for i, (A, B) in enumerate(zip(rings, rings[1:])):
            sh = [ao[0] + (ao[1] - ao[0]) * j / (len(rings) - 1) for j in (i, i + 1)]
            for k in range(seg):
                q = [A[k], A[k + 1], B[k + 1], B[k]]
                s.quad([x[0] for x in q], [(x[2] * 1.0, x[3]) for x in q], [x[1] for x in q], [(sh[0], 0)] * 2 + [(sh[1], 0)] * 2, 0)

    def build(s, name, mat):
        o = mesh_obj(name, s.v, s.f, {'UVMap': s.uv, 'AO': s.ao}, [bark, mat], s.m, smooth=True)
        n = np.array(s.n); n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-9
        o.data.normals_split_custom_set_from_vertices(n.tolist()); return o


def conifer(name, H_, R, whorls, per, trunk):
    t = Veg(); t.tube([(0, 0, -.5), (0, 0, .5), (.05, .03, H_ * .5), (0, 0, H_ * .98)], [trunk * 1.35, trunk, trunk * .6, .02])
    for i in range(whorls):
        f0 = i / (whorls - 1); k = max(4, int(round(per * (1 - .4 * f0)))); a0 = rng.random() * 6.28; gap = H_ * .82 / whorls
        for j in range(k):
            f = float(np.clip(f0 + rng.normal(0, .35) / whorls, 0, 1)); z = H_ * (.17 + .81 * f**.95) + rng.uniform(-.4, .4) * gap
            a = a0 + j / k * 6.283 + rng.normal(0, .22); l = (R * (1 - f)**.86 + .35) * rng.uniform(.66, 1.12); d = np.array([math.cos(a), math.sin(a), 0]); sd = np.array([-d[1], d[0], 0])
            up = .16 + .55 * f; droop = .42 * (1 - f) + .05; w = l * .56 + .16; roll = rng.choice([-1, 1]) * rng.uniform(.25, .95); pts = []
            for u in (0, .5, 1):
                c = d * l * u + np.array([0, 0, z + l * (up * u - (droop + up * .7) * u * u)])
                for sgn in (-1, 1): pts.append((c + sd * sgn * w * .5 + np.array([0, 0, sgn * roll * w * .38 - .14 * w * (1 if u else 0)]), u, sgn * .5 + .5))
            for a_, b_ in ((0, 2), (2, 4)):
                q = [pts[a_], pts[b_], pts[b_ + 1], pts[a_ + 1]]; tilt = rng.normal(0, .22, 3)
                t.quad([p[0] for p in q], [(p[1], p[2]) for p in q], [d * (.3 + .8 * p[1]) + np.array([0, 0, .5 + .3 * f]) + tilt for p in q], [((.16 + .84 * p[1]**.8) * (.62 + .38 * f), .3 * p[1] + .2 * f) for p in q], 1)
    for a in (0, 1.57):   # leader
        d = np.array([math.cos(a), math.sin(a), 0]) * .3; z = H_ * .93
        t.quad([-d + [0, 0, z], d + [0, 0, z], d + [0, 0, z + 1.3], -d + [0, 0, z + 1.3]], [(0, 0), (0, 1), (1, 1), (1, 0)], [[0, 0, 1]] * 4, [(1, .5)] * 4, 1)
    return t.build(name, MATS['pine'])


def spray(t, base, d, l, C, ax, mat=1, wk=.95):
    """A leafy twig card: grows from base along d, bends under its own weight."""
    d = d / np.linalg.norm(d); a = np.cross(d, rng.normal(0, 1, 3)); a /= np.linalg.norm(a) + 1e-6; n = np.cross(a, d); w = l * wk * .5; g = rng.uniform(.05, .2) * l; pts = []
    for v in (0, .5, 1):
        c = base + d * l * v - np.array([0, 0, g * v * v]) + n * .12 * l * math.sin(v * 3.14)
        for u in (-1, 1): pts.append((c + a * w * u, u * .5 + .5, v))
    tilt = (n if n[2] > 0 else -n) * .45 + rng.normal(0, .22, 3)
    for k in (0, 2):
        q = [pts[k], pts[k + 1], pts[k + 3], pts[k + 2]]; N_, A_ = [], []
        for p, u, v in q:
            o = (p - C) / ax; rr = min(np.linalg.norm(o), 1.15); N_.append(o * .9 + tilt + [0, 0, .2]); A_.append((float(np.clip(.06 + .66 * rr**1.7 + .24 * o[2], .10, 1)), .35 + .5 * v))
        t.quad([p[0] for p in q], [(p[1], p[2]) for p in q], N_, A_, mat)


def broadleaf(name, H_, R, limbs, trunk, mat, dens=1.0):
    """Trunk -> limbs -> secondary branches, each carrying leafy twigs."""
    t = Veg(); lean = rng.normal(0, .25, 2); fork = H_ * rng.uniform(.26, .32); P = [np.array([0, 0, -.5]), np.array([0, 0, .35]), np.array([lean[0] * .3, lean[1] * .3, fork]), np.array([lean[0] * .8, lean[1] * .8, H_ * .58]), np.array([lean[0], lean[1], H_ * .84])]
    t.tube(P, [trunk * 1.5, trunk, trunk * .8, trunk * .42, .02], 9); C = np.array([lean[0] * .7, lean[1] * .7, H_ * .62]); ax = np.array([R, R, H_ * .37])
    def at(f): z = fork + (H_ * .84 - fork) * f; return np.array([np.interp(z, [p[2] for p in P], [p[i] for p in P]) for i in range(3)])
    ends = [(P[3], P[4], .9)]
    for i in range(limbs):
        f = (i + .3) / limbs; a = i * 2.399 + rng.normal(0, .3); s0 = at(f * .8); el = .15 + f * .95 + rng.normal(0, .1); o = np.array([math.cos(a) * math.cos(el), math.sin(a) * math.cos(el), math.sin(el) * .95 - .16]); e = C + ax * o * rng.uniform(.72, .98)
        m = (s0 + e) / 2 + np.array([0, 0, -.10 * np.linalg.norm(e - s0)]) + rng.normal(0, .12, 3); r0 = trunk * (.46 - .2 * f); t.tube([s0, m, e], [r0, r0 * .6, .018], 5); ends.append((m, e, 1.0))
        for k in range(4):
            u = .30 + .2 * k + rng.uniform(-.05, .05); b = s0 + (m - s0) * min(u * 2, 1) + (e - m) * max(u * 2 - 1, 0); d = (e - s0) / np.linalg.norm(e - s0); sd = np.cross(d, [0, 0, 1]) * (1 if k % 2 else -1); q = b + (d * .5 + sd * rng.uniform(.6, 1) + [0, 0, rng.uniform(-.1, .55)]) * R * rng.uniform(.26, .42)
            t.tube([b, (b + q) / 2 + [0, 0, -.04], q], [r0 * .32, r0 * .2, .010], 4); ends.append((b, q, .8))
    for s0, e, k in ends:
        n = max(3, int(round(np.linalg.norm(e - s0) * 5.4 * dens))); d = (e - s0) / (np.linalg.norm(e - s0) + 1e-6)
        for i in range(n):
            u = .18 + .82 * (i + rng.random() * .6) / n; b = s0 + (e - s0) * min(u, 1); v = rng.normal(0, 1, 3); v -= d * (v @ d); v /= np.linalg.norm(v); out = (b - C) / ax; g = d * rng.uniform(.35, .9) + v * rng.uniform(.5, 1) + out * .55 + [0, 0, .12]; spray(t, b, g, rng.uniform(1.0, 1.55) * (R / 3.4)**.5, C, ax)
        spray(t, e - d * .25, d + rng.normal(0, .2, 3), 1.35 * (R / 3.4)**.5, C, ax)
    return t.build(name, MATS[mat])


VEG = [conifer('tree0', 15, 2.7, 33, 10, .20), conifer('tree1', 10.5, 2.15, 27, 10, .15),
       broadleaf('tree2', 10, 3.5, 11, .21, 'leaf'), broadleaf('tree3', 8.6, 2.6, 10, .13, 'leaf2', 1.1)]
b = Veg()
for i in range(34):
    v = rng.normal(size=3); v[2] = abs(v[2]) * .8 + .1; v /= np.linalg.norm(v); spray(b, v * [.3, .3, .15], v, rng.uniform(.6, .95), np.array([0, 0, .2]), np.array([.95, .95, .95]))
VEG.append(b.build('bush0', MATS['leaf']))

rockm = image_material('rock', load_tex('t_rock')); RK = []
from mathutils import noise as mn, Vector
for k in range(3):
    bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=4, radius=1); st = np.array([1.1, .85, .72]) * rng.uniform(.88, 1.12, 3)
    for v in bm.verts:
        p = v.co.copy(); o = Vector((k * 7.3, k * 3.1, 0)); d = 1 + .34 * mn.noise(p * 1.1 + o) + .15 * mn.noise(p * 2.6 + o) + .05 * mn.noise(p * 6 + o)
        for ax_ in range(5):     # planar cuts for an angular look
            n = Vector((math.sin(ax_ * 2.4 + k), math.cos(ax_ * 1.9 + k), math.sin(ax_ * 1.3 + k * 2) * .8 + .2)).normalized(); e = (p * d).dot(n) - .80
            if e > 0: p = p - n * e * .8 / d
        v.co = Vector([a * b_ for a, b_ in zip(p * d, st)])
    uv = bm.loops.layers.uv.new('UVMap'); bm.normal_update()
    for f in bm.faces:
        f.smooth = True; ax_ = max(range(3), key=lambda i: abs(f.normal[i])); i, j = [(1, 2), (0, 2), (0, 1)][ax_]
        for l in f.loops: l[uv].uv = (l.vert.co[i] * .5, l.vert.co[j] * .5)
    me = bpy.data.meshes.new(f'rock{k}'); bm.to_mesh(me); me.materials.append(rockm); o = bpy.data.objects.new(f'rock{k}', me); bpy.context.scene.collection.objects.link(o); RK.append(o)

# ---------------------------------------------------------------- structures
TEX = dict(concrete=2.5, asphalt=3, plaster=3, brick=2, metal=2, steel=2, wood=1.4, cloth=1.0)
TINT = dict(concrete=('concrete', (1, 1, 1)), asphalt=('asphalt', (1, 1, 1)), plaster=('plaster', (1, 1, 1)), brick=('brick', (1, 1, 1)), wood=('wood', (1.5, 1.42, 1.3)),
            roof=('metal', (.42, .20, .15)), wall_metal=('metal', (.55, .62, .62)), box_red=('metal', (.50, .10, .06)), box_blue=('metal', (.07, .20, .36)), box_green=('metal', (.14, .28, .14)), box_sand=('metal', (.58, .46, .26)),
            steel=('steel', (.45, .47, .48)), dark=('steel', (.05, .05, .055)), car_white=('steel', (.75, .75, .72)), car_red=('steel', (.42, .06, .05)), car_blue=('steel', (.10, .19, .30)), olive=('steel', (.16, .19, .10)), sash=('steel', (.80, .80, .77)), steel_door=('steel', (.23, .29, .33)), door_green=('steel', (.10, .20, .15)), door_wood=('wood', (.95, .62, .42)), door_blue=('steel', (.10, .19, .28)), sandbag=('cloth', (.85, .72, .50)), hazard=('steel', (.75, .45, .05)))
SM = []; SI = {}
for k, (t, c) in TINT.items():
    m = image_material(k, load_tex('m_' + t)); nt = m.node_tree; b_ = next(x for x in nt.nodes if x.type == 'BSDF_PRINCIPLED'); ti = next(x for x in nt.nodes if x.type == 'TEX_IMAGE')
    mx = nt.nodes.new('ShaderNodeMixRGB'); mx.blend_type = 'MULTIPLY'; mx.inputs[0].default_value = 1; mx.inputs[2].default_value = (*c, 1); nt.links.new(ti.outputs['Color'], mx.inputs[1]); nt.links.new(mx.outputs[0], b_.inputs['Base Color']); SI[k] = len(SM); SM.append(m)
Vs, Fs, UV, FM, FR = [], [], [], [], []      # FR: per-face in-plane coordinates for lightmap packing
BOX, CYL = [], []
GV, GF = [], []                              # window glass, kept out of the light bake
WIRES = []
door_no = [0]


class Frame:
    """Local frame: origin + yaw."""
    def __init__(s, x, y, z, yaw=0): s.o = np.array([x, y, z], float); s.yaw = yaw; c, n = math.cos(yaw), math.sin(yaw); s.R = np.array([[c, -n, 0], [n, c, 0], [0, 0, 1]])
    def w(s, p): return s.o + s.R @ np.asarray(p, float)

    def poly(s, pts, mat, inside=None):
        """inside: a point within the solid; the winding is flipped to face away from it."""
        pts = [np.asarray(p, float) for p in pts]
        if inside is not None:
            n = sum(np.cross(a, b) for a, b in zip(pts, pts[1:] + pts[:1]))
            if n @ (np.mean(pts, 0) - inside) < 0: pts = pts[::-1]
        n = sum(np.cross(a - pts[0], b - pts[0]) for a, b in zip(pts[1:], pts[2:])); n /= np.linalg.norm(n) + 1e-12
        if abs(n[2]) > .8: u, v = np.array([1, 0, 0.]), np.array([0, 1, 0.])
        else:
            u = np.array([-n[1], n[0], 0]); u /= np.linalg.norm(u); v = np.cross(n, u)
        q = np.array([[p @ u, p @ v] for p in pts]); b0 = len(Vs); Vs.extend(s.w(p) for p in pts); Fs.append(list(range(b0, b0 + len(pts)))); UV.extend((q / TEX[TINT[mat][0]]).tolist()); FM.append(SI[mat]); FR.append(q)

    def box(s, c, d, mat, col=True, yaw=0, taper=1.0):
        c = np.array(c, float); h = np.array(d, float) / 2; cy, sy = math.cos(yaw), math.sin(yaw)
        P = {}
        for a in (-1, 1):
            for b in (-1, 1):
                for e in (-1, 1):
                    k = taper if e > 0 else 1; x, y = a * h[0] * k, b * h[1] * k; P[a, b, e] = c + [x * cy - y * sy, x * sy + y * cy, e * h[2]]
        for f in (((-1, -1, -1), (1, -1, -1), (1, -1, 1), (-1, -1, 1)), ((1, 1, -1), (-1, 1, -1), (-1, 1, 1), (1, 1, 1)), ((1, -1, -1), (1, 1, -1), (1, 1, 1), (1, -1, 1)), ((-1, 1, -1), (-1, -1, -1), (-1, -1, 1), (-1, 1, 1)), ((-1, -1, 1), (1, -1, 1), (1, 1, 1), (-1, 1, 1)), ((-1, 1, -1), (1, 1, -1), (1, -1, -1), (-1, -1, -1))):
            s.poly([P[k] for k in f], mat)
        if col: s.coll(c, d, yaw)

    def coll(s, c, d, yaw=0): BOX.append((*s.w(c), *(np.array(d) / 2), s.yaw + yaw))

    def pane(s, pts):
        k = len(GV); GV.extend(s.w(p) for p in pts); GF.append(list(range(k, k + len(pts))))

    def cyl(s, c, r, h, mat, seg=12, axis='z', col=False):
        ring = [(math.cos(i / seg * 6.28318) * r, math.sin(i / seg * 6.28318) * r) for i in range(seg)]
        g = (lambda a, b, t: np.array([a, b, t])) if axis == 'z' else (lambda a, b, t: np.array([t, a, b])) if axis == 'x' else (lambda a, b, t: np.array([b, t, a]))
        for i in range(seg):
            a, b = ring[i], ring[(i + 1) % seg]; s.poly([c + g(*a, -h / 2), c + g(*b, -h / 2), c + g(*b, h / 2), c + g(*a, h / 2)], mat)
        s.poly([c + g(*p, h / 2) for p in ring], mat); s.poly([c + g(*p, -h / 2) for p in ring[::-1]], mat)
        if col: w = s.w(c); CYL.append((w[0], w[1], r, w[2] - h / 2, w[2] + h / 2))

    def wall(s, a, b, z0, z1, th, mat, holes=(), frame='wood'):
        """Wall from a to b (2D); holes are (start, end, zlow, zhigh) along it."""
        a, b = np.array(a, float), np.array(b, float); ln = np.linalg.norm(b - a); d = (b - a) / ln; yw = math.atan2(d[1], d[0])
        def seg(s0, s1, lo, hi, m=mat, t=th, col=True):
            if s1 - s0 > .01 and hi - lo > .01: p = a + d * (s0 + s1) / 2; s.box((p[0], p[1], (lo + hi) / 2), (s1 - s0, t, hi - lo), m, col, yw)
        at = 0; nrm = np.array([-d[1], d[0]])                # walls run counter-clockwise, so this points indoors
        def bar(c, z, w, t_, h_, m, off=0.0, col=False): p = a + d * c + nrm * off; s.box((p[0], p[1], z), (w, t_, h_), m, col, yw)
        for h0, h1, lo, hi in sorted(holes):
            seg(at, h0, z0, z1); seg(h0, h1, z0, lo); seg(h0, h1, hi, z1); at = h1; w, h = h1 - h0, hi - lo; c = (h0 + h1) / 2; window = lo > z0 + .1; fr = .07
            for e0, e1, l, u in ((h0, h0 + fr, lo, hi), (h1 - fr, h1, lo, hi), (h0, h1, hi - fr, hi)) + (((h0, h1, lo, lo + fr),) if window else ()): seg(e0, e1, l, u, frame, th + .05, False)
            if window:
                bar(c, lo - .03, w + .2, th + .16, .05, 'concrete')                         # sill
                sash = 'sash' if frame == 'wood' else frame; n = 2 if w < 1.7 else 3; pw = (w - 2 * fr) / n
                for k in range(n):
                    x0 = h0 + fr + k * pw
                    for q in (x0 + .025, x0 + pw - .025): bar(q, (lo + hi) / 2, .05, .05, h - 2 * fr, sash)
                    for q in (lo + fr + .025, hi - fr - .025): bar(x0 + pw / 2, q, pw, .05, .05, sash)
                p, q = a + d * (h0 + fr), a + d * (h1 - fr); s.pane([(*p, lo + fr), (*q, lo + fr), (*q, hi - fr), (*p, hi - fr)]); p = a + d * c; s.coll((p[0], p[1], (lo + hi) / 2), (w, .08, h), yw)
            elif w > 2.5:                                                                   # roller shutter, raised above head height
                bar(c, hi + .16, w + .3, .42, .42, 'steel', .24); zb = lo + 2.55
                for k in range(int((hi - zb) / .11)): bar(c, zb + .055 + k * .11, w - .1, .035 + .02 * (k % 2), .11, 'wall_metal', .12)
                bar(c, zb - .02, w - .1, .07, .07, 'dark', .12); p = a + d * c + nrm * .12; s.coll((p[0], p[1], (hi + zb) / 2), (w, .08, hi - zb), yw)
                for q in (h0 + .04, h1 - .04): bar(q, (lo + hi) / 2, .08, .14, h, 'steel', .12)
            else:
                door_no[0] += 1; k_ = door_no[0]; dbl = w > 1.6; lw = (w - 2 * fr) / (2 if dbl else 1) - .01; m = 'steel_door' if frame == 'steel' else ('door_green', 'door_wood', 'door_blue')[k_ % 3]
                for hg, sg in (((h0 + fr, 1), (h1 - fr, -1)) if dbl else ((h0 + fr, 1),)):
                    an = (1.45 + .12 * (k_ % 3)) * sg; o = a + d * hg + nrm * (th / 2 - .02); dd = d * math.cos(an) * sg + nrm * math.sin(abs(an)); nn = np.array([-dd[1], dd[0]]); ya = math.atan2(dd[1], dd[0]); lh = h - fr - .03; zc = lo + .02 + lh / 2
                    def leaf(u, z, w_, t_, h_, m_, off=0, col=False): p = o + dd * u + nn * off; s.box((p[0], p[1], z), (w_, t_, h_), m_, col, ya)
                    leaf(lw / 2, zc, lw, .045, lh, m, 0, True)
                    for sd in (1, -1):
                        for z_, hh in ((lo + .52, .72), (lo + 1.50, .86)):                 # raised panel mouldings
                            for du in (-1, 1): leaf(lw / 2 + du * (lw * .33), z_, .03, .012, hh, m, sd * .027)
                            for dz_ in (-1, 1): leaf(lw / 2, z_ + dz_ * hh / 2, lw * .66 + .03, .012, .03, m, sd * .027)
                        leaf(lw - .08, lo + 1.02, .045, .012, .17, 'steel', sd * .028); leaf(lw - .12, lo + 1.05, .13, .02, .02, 'steel', sd * .065); leaf(lw - .07, lo + 1.05, .02, .06, .02, 'steel', sd * .045)
        seg(at, ln, z0, z1)


D = lambda a: math.radians(a)
W_ = lambda c, w=1.2, lo=1.0, hi=2.2, z=0: (c - w / 2, c + w / 2, lo + z, hi + z)
def door(c, w=1.3, z=0): return (c - w / 2, c + w / 2, z, 2.25 + z)


def house2(x, y, z, yaw):
    f = Frame(x, y, z, yaw); w, d, h = 11, 8.5, 3.0; t = .28
    f.box((0, 0, -.45), (w + .5, d + .5, 1.2), 'concrete')
    for lv in (0, 1):
        b = .15 + lv * (h + .2)
        f.wall((-w / 2, -d / 2), (w / 2, -d / 2), b, b + h, t, 'plaster', [W_(2, z=b), door(5.5, z=b) if not lv else W_(5.5, z=b), W_(9, z=b)])
        f.wall((w / 2, d / 2), (-w / 2, d / 2), b, b + h, t, 'plaster', [W_(2.2, z=b), W_(5.5, z=b)] + ([door(9.2, z=b)] if not lv else [W_(9.2, z=b)]))
        f.wall((w / 2, -d / 2 + t / 2), (w / 2, d / 2 - t / 2), b, b + h, t, 'plaster', [W_(4.1, 1.6, z=b)])
        f.wall((-w / 2, d / 2 - t / 2), (-w / 2, -d / 2 + t / 2), b, b + h, t, 'plaster', [W_(4.1, 1.2, z=b)])
        f.box((0, -d / 2 - .02, b + .28), (w + .06, t, .56), 'brick', False) if 0 else None
    # upper floor and roof, each leaving a 1.7 x 5 m stairwell on the west wall
    for lv, zz in ((0, .15 + h), (1, .35 + 2 * h)):
        if lv == 0:
            f.box((.95, 0, zz + .1), (w - 1.9, d, .2), 'wood'); f.box((-w / 2 + .95, -d / 2 + 1.4, zz + .1), (1.9, 2.8, .2), 'wood'); f.box((-w / 2 + .95, d / 2 - .35, zz + .1), (1.9, .7, .2), 'wood')
        else:
            f.box((0, 0, zz + .12), (w + .5, d + .5, .24), 'concrete')
            for a, b, c_, e in ((0, d / 2 + .15, w + .5, .2), (0, -d / 2 - .15, w + .5, .2)): f.box((a, b, zz + .6), (c_, e, .75), 'plaster')
            for a in (-1, 1): f.box((a * (w / 2 + .15), 0, zz + .6), (.2, d + .1, .75), 'plaster')
    n = 11
    for i in range(n): r = (h + .2) / n; f.box((-w / 2 + 1.0, d / 2 - .95 - i * .42, .15 + r * (i + 1) / 2), (1.45, .43, r * (i + 1)), 'concrete')
    f.box((1.95 - w / 2, -.35, .15 + h + .2 + .5), (.06, 4.4, 1.0), 'wood')
    f.wall((1.2, -d / 2 + .2), (1.2, 1.3), .15, .15 + h, .16, 'plaster', [door(2.6, 1.3, .15)])
    f.box((3.6, 1.6, .55), (1.8, .9, .8), 'wood'); f.box((3.8, 2.4, 3.7), (2, .7, .9), 'wood')
    f.box((0, -d / 2 - .8, .05), (2.2, 1.5, .2), 'concrete'); f.box((-w / 2 + .5 + 8.9 - 8.5, 0, -2), (.1, .1, .1), 'concrete', False)


def gable(x, y, z, yaw, w=9.5, d=7.5, mat='brick'):
    f = Frame(x, y, z, yaw); h = 2.9; t = .3; f.box((0, 0, -.45), (w + .4, d + .4, 1.15), 'concrete'); b = .12
    f.wall((-w / 2, -d / 2), (w / 2, -d / 2), b, b + h, t, mat, [W_(2, z=b), door(w / 2, z=b), W_(w - 2, z=b)])
    f.wall((w / 2, d / 2), (-w / 2, d / 2), b, b + h, t, mat, [W_(2, z=b), W_(w / 2, z=b), W_(w - 2, z=b)])
    f.wall((w / 2, -d / 2 + t / 2), (w / 2, d / 2 - t / 2), b, b + h, t, mat, [door(d / 2, z=b)])
    f.wall((-w / 2, d / 2 - t / 2), (-w / 2, -d / 2 + t / 2), b, b + h, t, mat, [W_(d / 2 - .15, 1.5, z=b)])
    f.box((0, 0, b + h + .05), (w + .1, d + .1, .1), 'wood'); z0 = b + h + .02; rz = z0 + d * .34; o = .5; e = d / 2 + o; zl = z0 - o * .68; X = w / 2 + o
    for sg in (1, -1):
        A = [(-X, -e, zl), (X, -e, zl), (X, 0, rz), (-X, 0, rz)]; A = A if sg > 0 else [(-p[0], -p[1], p[2]) for p in A]
        f.poly([(p[0], p[1], p[2] + .1) for p in A], 'roof'); f.poly(A[::-1], 'wood')
        f.poly([(p[0], p[1], p[2] + dz) for p, dz in ((A[0], 0), (A[1], 0), (A[1], .1), (A[0], .1))], 'wood')
        x_ = sg * w / 2; f.poly([(x_, -sg * d / 2, z0), (x_, sg * d / 2, z0), (x_, 0, rz - .02)], mat)
        x_ = sg * X; f.poly([(x_, -sg * e, zl), (x_, 0, rz), (x_, 0, rz + .1), (x_, -sg * e, zl + .1)], 'wood'); f.poly([(x_, 0, rz), (x_, sg * e, zl), (x_, sg * e, zl + .1), (x_, 0, rz + .1)], 'wood')
    f.box((w / 2 - 1.6, d / 4, rz - .3), (.7, .7, 1.7), 'brick', False); f.box((-2.6, 1.6, .5), (1.6, .9, .8), 'wood'); f.box((0, -d / 2 - .7, .0), (1.9, 1.2, .22), 'concrete')


def garage(x, y, z, yaw):
    f = Frame(x, y, z, yaw); w, d, h = 12, 8, 3.6; f.box((0, 0, -.45), (w + .3, d + .3, 1.1), 'concrete'); b = .1
    f.wall((w / 2, d / 2), (-w / 2, d / 2), b, b + h, .3, 'concrete', [W_(3, 1.8, 1.7, 2.6, b), W_(9, 1.8, 1.7, 2.6, b)], 'steel')
    f.wall((w / 2, -d / 2), (w / 2, d / 2 - .15), b, b + h, .3, 'concrete', [door(5.5, z=b)], 'steel'); f.wall((-w / 2, d / 2 - .15), (-w / 2, -d / 2), b, b + h, .3, 'concrete')
    for a in (-w / 2 + .1, 0, w / 2 - .1): f.box((a, -d / 2, b + h / 2), (.45, .45, h), 'concrete')
    f.wall((-w / 2 + .3, -d / 2), (-.2, -d / 2), b, b + h, .25, 'concrete', [(.05, w / 2 - .55, b, b + h - .35)], 'steel'); f.wall((.2, -d / 2), (w / 2 - .3, -d / 2), b, b + h, .25, 'concrete', [(.05, w / 2 - .55, b, b + h - .35)], 'steel')
    f.box((0, -.4, b + h + .15), (w + .8, d + 1.6, .3), 'concrete'); f.box((0, -d / 2 - 1.15, b + h + .05), (w + .8, .1, .7), 'box_blue'); f.box((-3, -d / 2 + .05, b + h - .35), (5.4, .2, .7), 'wall_metal', False)
    f.box((4.6, 3.2, .65), (2.2, .8, 1.0), 'wood'); f.box((-4.8, 3.3, 1.1), (1.8, .6, 2.0), 'steel')
    for i in range(3): f.cyl((-2.2 + i * .75, 3.3, .1 + .45), .29, .9, ['box_blue', 'box_red', 'olive'][i], col=True)


def warehouse(x, y, z, yaw):
    f = Frame(x, y, z, yaw); w, d, h = 17, 11, 5.0; f.box((0, 0, -.45), (w + .4, d + .4, 1.1), 'concrete'); b = .1
    big = (6.4, 10.6, b, b + 3.9)
    for A, B, hol, m0 in (((-w / 2, -d / 2), (w / 2, -d / 2), [big], 1), ((w / 2, d / 2), (-w / 2, d / 2), [door(3, z=b), big if 0 else door(13.5, z=b)], 1), ((w / 2, -d / 2 + .1), (w / 2, d / 2 - .1), [W_(3, 1.8, 1.5, 2.7, b), W_(8, 1.8, 1.5, 2.7, b)], 1), ((-w / 2, d / 2 - .1), (-w / 2, -d / 2 + .1), [door(5.4, 1.8, b)], 1)):
        f.wall(A, B, b, b + h, .18, 'wall_metal', hol, 'steel')
    for sg in (1, -1):
        for a in (-w / 2, w / 2): f.box((a, sg * d / 2, b + h / 2), (.32, .32, h), 'steel', False)
        A = [(-w / 2 - .5, -d / 2 - .5, b + h - .05), (w / 2 + .5, -d / 2 - .5, b + h - .05), (w / 2 + .5, 0, b + h + 1.6), (-w / 2 - .5, 0, b + h + 1.6)]; A = A if sg > 0 else [(-p[0], -p[1], p[2]) for p in A]
        f.poly([(p[0], p[1], p[2] + .1) for p in A], 'wall_metal'); f.poly(A[::-1], 'steel'); x_ = sg * w / 2; f.poly([(x_, -sg * d / 2, b + h - .02), (x_, sg * d / 2, b + h - .02), (x_, 0, b + h + 1.56)], 'wall_metal'); x_ -= sg * .08; f.poly([(x_, sg * d / 2, b + h - .02), (x_, -sg * d / 2, b + h - .02), (x_, 0, b + h + 1.56)], 'wall_metal')
    f.coll((0, 0, b + h + .75), (w, d * .6, 1.4))
    for a in (-4.5, 0, 4.5): f.box((a, 0, b + h - .1), (.16, d, .28), 'steel', False)
    for i, (px, py, pz) in enumerate(((-6.6, 3.6, 0), (-5.2, 3.7, 0), (-6.0, 3.6, 1.25), (6.4, -3.4, 0), (6.5, 3.4, 0), (5.1, 3.6, 0), (1.2, 3.9, 0), (-6.5, -3.3, 0))): f.box((px, py, b + pz + .62), (1.25, 1.25, 1.24), 'wood', yaw=(i * 37 % 13 - 6) * .02)
    for a in (-1.7, 1.7): f.box((-2.0, a * .6, b + .5), (2.6, .5, 1.0), 'olive')


def container(x, y, z, yaw, mat, open_=False):
    f = Frame(x, y, z, yaw); l, w, h = 6.06, 2.44, 2.59
    if not open_: f.box((0, 0, h / 2 + .06), (l, w, h), mat)
    else:
        f.box((0, 0, .12), (l, w, .14), 'wood'); f.box((0, 0, h), (l, w, .08), mat)
        for a in (-1, 1): f.box((0, a * (w / 2 - .04), h / 2 + .06), (l, .08, h), mat); f.box((-l / 2 - .55, a * (w / 2 + .1), h / 2 + .06), (1.15, .06, h - .1), mat, yaw=a * .25)
        f.box((l / 2 - .04, 0, h / 2 + .06), (.08, w, h), mat)
    for a in (-1, 1):
        for b in (-1, 1): f.box((a * (l / 2 - .06), b * (w / 2 - .06), h / 2 + .06), (.18, .18, h + .06), mat, False)


CARS = []


def car(x, y, yaw, paint, kind='sedan'):
    """Place a vehicle on the ground, pitched and rolled to match the slope."""
    from mathutils import Matrix, Vector
    o = carlib.build(kind, 'paint_' + paint, f'car{len(CARS)}'); e = 1.2; n = Vector((H(x - e, y) - H(x + e, y), H(x, y - e) - H(x, y + e), 2 * e)).normalized(); f = Vector((math.cos(yaw), math.sin(yaw), 0)); f = (f - n * f.dot(n)).normalized(); l = n.cross(f)
    o.data.transform(Matrix(((f.x, l.x, n.x, x), (f.y, l.y, n.y, y), (f.z, l.z, n.z, H(x, y) + (.045 if LY.road_dist(x, y) < 3.4 else .01)), (0, 0, 0, 1)))); CARS.append(o); S = carlib.SPECS[kind]; q = Frame(x, y, H(x, y), yaw); L_ = S['nose'] - S['tail']; top = dict(sedan=1.0, suv=1.12, pickup=1.30)[kind]; cab = dict(sedan=(-.5, 2.0, 1.44), suv=(-.85, 2.5, 1.68), pickup=(-.35, 1.6, 1.86))[kind]
    q.coll(((S['nose'] + S['tail']) / 2, 0, top / 2 + .1), (L_ - .05, 1.86, top - .2)); q.coll((cab[0], 0, (cab[2] + top) / 2 - .05), (cab[1], 1.4, cab[2] - top + .1))


def jersey(x, y, yaw):
    f = Frame(x, y, H(x, y) - .05, yaw); P = [(-.3, 0), (.3, 0), (.3, .12), (.12, .38), (.09, .9), (-.09, .9), (-.12, .38), (-.3, .12)]; l = 1.5
    f.poly([(-l, -p[0], p[1]) for p in P], 'concrete', (0, 0, .25)); f.poly([(l, p[0], p[1]) for p in P], 'concrete', (0, 0, .25))
    for i in range(8): a, b = P[i], P[(i + 1) % 8]; f.poly([(-l, a[0], a[1]), (l, a[0], a[1]), (l, b[0], b[1]), (-l, b[0], b[1])][::-1], 'concrete', (0, 0, .25))
    f.coll((0, 0, .45), (3, .42, .9))


def sandbags(x, y, yaw, n=5, rows=3, arc=0.0):
    for r in range(rows):
        for i in range(n - r % 2):
            s = (i - (n - 1 - r % 2) / 2) * .62; a = yaw + s * arc; px = x + math.cos(yaw) * s + -math.sin(yaw) * arc * s * s * .5; py = y + math.sin(yaw) * s + math.cos(yaw) * arc * s * s * .5
            f = Frame(px, py, H(px, py) - .04 + r * .23, a + rng.normal(0, .05)); q = (.32, .2, .13)
            prof = [(-.17, .0), (-.21, .07), (-.21, .16), (-.14, .235), (.14, .235), (.21, .16), (.21, .07), (.17, 0)]
            for k in range(8): (y0, z0), (y1, z1) = prof[k], prof[(k + 1) % 8]; f.poly([(-.27, y0, z0), (-.27, y1, z1), (.27, y1, z1), (.27, y0, z0)][::-1], 'sandbag', (0, 0, .12)); [f.poly([(sg * .27, y0, z0), (sg * .27, y1, z1), (sg * .33, y1 * .6, z1 * .6 + .05), (sg * .33, y0 * .6, z0 * .6 + .05)][::sg], 'sandbag', (0, 0, .12)) for sg in (1, -1)]
            [f.poly([(sg * .33, p[0] * .6, p[1] * .6 + .05) for p in prof][::-sg], 'sandbag', (0, 0, .12)) for sg in (1, -1)]
    for i in range(n): s = (i - (n - 1) / 2) * .62; px = x + math.cos(yaw) * s - math.sin(yaw) * arc * s * s * .5; py = y + math.sin(yaw) * s + math.cos(yaw) * arc * s * s * .5; Frame(px, py, H(px, py), yaw + s * arc).coll((0, 0, rows * .115), (.64, .42, rows * .23))


def crate(x, y, yaw, s=1.0, mat='wood', z=None): Frame(x, y, H(x, y) if z is None else z, yaw).box((0, 0, s / 2 - .03), (s, s, s), mat)


def tower(x, y, yaw):
    f = Frame(x, y, H(x, y), yaw); h = 4.8
    for a in (-1, 1):
        for b in (-1, 1): f.box((a * 1.5, b * 1.5, h / 2 + 1.15), (.2, .2, h + 2.5), 'wood')
    f.box((0, 0, h), (3.5, 3.5, .16), 'wood')
    for a in (-1, 1): f.box((a * 1.7, 0, h + .55), (.08, 3.4, .95), 'wood'); f.box((0, 1.7, h + .55), (3.4, .08, .95), 'wood') if a > 0 else f.box((-.75, -1.7, h + .55), (1.9, .08, .95), 'wood')
    f.box((0, 0, h + 2.45), (4, 4, .12), 'roof')
    n = 17
    for i in range(n): f.box((1.05 , -1.9 - (n - 1 - i) * .34, h * (i + 1) / n), (1.1, .36, .09), 'wood'); 
    f.coll((0, 0, -3), (.1, .1, .1))
    for a in (.47, 1.63):
        A, B = np.array([a, -1.75 - n * .34, 0]), np.array([a, -1.75, h]); t = np.array([.035, 0, 0]); C = (A + B) / 2 - [0, 0, .05]
        Q = [A + [0, 0, -.15], B + [0, 0, -.2], B + [0, 0, .05], A + [0, 0, .1]]
        for sg in (1, -1): f.poly([q + t * sg for q in Q], 'wood', C)
        for q, w in zip(Q, Q[1:] + Q[:1]): f.poly([q - t, w - t, w + t, q + t], 'wood', C)


v, d_ = L['pads']; vz, dz = v['z'], d_['z']
house2(64, 74, vz, D(-12)); gable(43, 78, vz, D(8)); garage(70, 51, vz, D(80)); gable(50, 44.5, vz, D(178), 8.5, 6.8, 'plaster')
car(52, 63, D(35), 'white'); car(66, 61.2, D(-10), 'olive', 'pickup')
sandbags(39, 64, D(95), 7, 4, .12); sandbags(55, 55, D(20), 6, 3); [crate(*c) for c in ((57.2, 67, .3, 1.1), (58.4, 67.4, .1, 1.0), (46, 69.5, .5, 1.0), (60, 47, .2, 1.2))]; crate(57.8, 67.2, .4, .9, z=vz + 1.02)
warehouse(-39, -85, dz, D(4)); container(-22, -87, dz, D(94), 'box_red'); container(-22.2, -87.2, dz + 2.65, D(90), 'box_blue'); container(-18.6, -80, dz, D(80), 'box_green', True); container(-47, -66, dz, D(12), 'box_sand'); container(-40, -63.5, dz, D(5), 'box_blue')
tower(-24, -66, D(180)); car(-33, -70.5, D(70), 'grey', 'pickup'); sandbags(-16, -73, D(90), 6, 4, -.1); sandbags(-30, -60, D(5), 6, 3); [crate(*c) for c in ((-28, -77, .2, 1.2), (-29.3, -77.3, .5, 1), (-50, -76, .1, 1.2), (-52, -75.2, .4, 1.1), (-37, -72, .2, 1.0))]
Frame(-52, -72, dz, 0).cyl((0, 0, 1.5), 1.5, 3, 'steel', 18, col=True); Frame(-54, -80, dz, 0).cyl((0, 0, 1.5), 1.5, 3, 'steel', 18, col=True)
for y_, off, a, m, k in ((38, -1.5, 80, 'red', 'suv'), (-48, 1.6, 104, 'blue', 'sedan'), (104, 1.2, 70, 'grey', 'suv'), (-112, -1.4, 66, 'white', 'pickup')): car(LY.road_x(y_) + off, y_, D(a), m, k)
for y_ in (146.5, -146.5):
    s_ = float(LY.road_x(y_ + .5) - LY.road_x(y_ - .5)); [jersey(LY.road_x(y_) + o, y_ + (abs(o) % 2) * .5, -s_ + rng.normal(0, .05)) for o in (-4.8, -1.6, 1.6, 4.8)]
for y_, o in ((12, -2), (13.2, 1.6), (-44, 0), (72, -1.5)): jersey(LY.road_x(y_) + o, y_, rng.normal(0, .15))
sandbags(8.2, 7.5, D(5), 5, 3); sandbags(11.6, -36.5, D(-5), 5, 3); sandbags(-78, 71, D(8), 8, 3, .12); sandbags(-70, 78, D(-80), 6, 3); crate(-79, 77, .3, 1.1); crate(-80.3, 77.6, .1, .9, 'olive'); sandbags(96, -80, D(30), 7, 3, .1); crate(98, -85, .6, 1.1)
sandbags(-62, 18, D(-20), 6, 3); sandbags(90, 5, D(60), 6, 3); container(104, -30, H(104, -30) - .25, D(35), 'box_green'); container(-100, 24, H(-100, 24) - .3, D(-20), 'box_red', True)
gable(-88, -30, H(-88, -30) + .25, D(-30), 8, 6.4, 'wood')

# bridge
f = Frame(LY.RX0, LY.YC, 0, 0); BL, Z = 34, LY.DECK_Z
f.box((0, 0, Z - .28), (8.6, BL, .6), 'asphalt'); f.box((0, 0, Z - .75), (7.6, BL - 1, .5), 'concrete')
for a in (-1, 1):
    f.box((a * 4.05, 0, Z + .14), (.7, BL, .24), 'concrete'); f.box((a * 4.18, 0, Z + 1.0), (.1, BL, .12), 'steel', False); f.box((a * 4.18, 0, Z + .65), (.06, BL, .07), 'steel', False); f.coll((a * 4.18, 0, Z + .6), (.1, BL, 1.0)); f.box((a * 2.6, 0, Z - 1.2), (.5, BL - 2, .7), 'steel', False)
    for i in range(18): f.box((a * 4.18, -BL / 2 + .15 + i * (BL - .3) / 17, Z + .6), (.12, .12, .9), 'steel', False)
    f.box((0, a * 5.2, Z / 2 - 2.2), (6.4, 1.0, 5.4), 'concrete'); f.box((0, a * (BL / 2 - 1.1), Z - 2.1), (8.4, 1.6, 4.0), 'concrete')
    for b in (-1, 1): sg = b * (BL / 2 + 5.2); f.box((a * 4.3, sg, Z + .62), (.07, 10, .32), 'steel', False); f.coll((a * 4.3, sg, Z + .4), (.1, 10, .8)); [f.box((a * 4.38, b * (BL / 2 + .5 + k * 2.3), Z + .3), (.12, .12, .95), 'steel', False) for k in range(5)]

# utility poles with sagging wires
prev = None
for y_ in range(-188, 190, 34):
    if abs(y_ - LY.YC) < 12: y_ += 14
    x_ = float(LY.road_x(y_)) - 7.2; z_ = H(x_, y_); s_ = math.atan2(float(LY.road_x(y_ + 1) - LY.road_x(y_ - 1)), 2); f = Frame(x_, y_, z_, -s_); f.cyl((0, 0, 4.2), .14, 9.4, 'wood', 8); f.box((0, 0, 8.3), (2.2, .12, .14), 'wood', False); CYL.append((x_, y_, .16, z_ - 1, z_ + 9))
    pts = [f.w((k, 0, 8.45)) for k in (-1, 0, 1)]
    if prev is not None:
        W0 = Frame(0, 0, 0); WIRES.append((prev[1], pts[1]))
        for a, b in zip(prev, pts):
            P = [a + (b - a) * t + [0, 0, -1.3 * 4 * t * (1 - t)] for t in np.linspace(0, 1, 9)]
            for p, q in zip(P, P[1:]): W0.poly([p, q, q + [0, 0, .035], p + [0, 0, .035]], 'dark')
    prev = pts


def clear_of_structures():
    """Drop vegetation whose crown, trunk or stone would run into anything built."""
    B = np.array(BOX); crown = [3.1, 2.55, 4.6, 3.6]; wires = np.array([(a[0], a[1], b[0], b[1]) for a, b in WIRES]); cy = np.array(CYL)
    def gap(x, y, top=None):
        dx, dy = x - B[:, 0], y - B[:, 1]; c, n = np.cos(B[:, 6]), np.sin(B[:, 6]); ex = np.maximum(np.abs(dx * c + dy * n) - B[:, 3], 0); ey = np.maximum(np.abs(-dx * n + dy * c) - B[:, 4], 0); d = np.hypot(ex, ey); return d, B[:, 2] + B[:, 5]
    def keep(o, kind):
        x, y, z, s, yaw, k = o; d, top = gap(x, y); dc = (np.hypot(x - cy[:, 0], y - cy[:, 1]) - cy[:, 2]).min()
        if kind != 'tree': return min(d.min(), dc) > (1.05 if kind == 'bush' else 1.0) * s + .25
        w = crown[k] * s; ab = wires[:, 2:] - wires[:, :2]; t = np.clip(((x - wires[:, 0]) * ab[:, 0] + (y - wires[:, 1]) * ab[:, 1]) / (ab**2).sum(1), 0, 1); dw = np.hypot(x - wires[:, 0] - ab[:, 0] * t, y - wires[:, 1] - ab[:, 1] * t).min()
        low = top < z + 1.3; return d[low].min(initial=99) > 1.2 and d[~low].min(initial=99) > w + .7 and dc > w + .3 and dw > w + 1.2
    return [[o for o in q if keep(o, k)] for q, k in ((TREES, 'tree'), (ROCKS, 'rock'), (BUSHES, 'bush'))]


n0 = len(TREES); TREES, ROCKS, BUSHES = clear_of_structures(); print('trees removed near structures:', n0 - len(TREES), 'left', len(TREES))
json.dump([TREES, ROCKS, BUSHES], open(os.path.join(WORK, 'placement.json'), 'w'))


def pack(res, polys):
    """Shelf-pack every face into one lightmap; binary-search the texel density."""
    q = [(p - p.min(0), np.ptp(p, axis=0)) for p in polys]; rot = [e[1] > e[0] for _, e in q]; ext = np.array([e[::-1] if r else e for (_, e), r in zip(q, rot)]); order = np.argsort(-ext[:, 1]); lo, hi, best = 2., 120., None
    for _ in range(16):
        d = (lo + hi) / 2; x = y = 2.; sh = 0; pos = np.zeros_like(ext); ok = True
        for i in order:
            w, h = np.ceil(ext[i] * d) + 4
            if x + w > res - 2: x = 2.; y += sh; sh = 0
            sh = max(sh, h); ok &= y + h < res - 2 and w < res - 4; pos[i] = (x + 2, y + 2); x += w
            if not ok: break
        if ok: best, lo = (d, pos.copy()), d
        else: hi = d
    d, pos = best; out = []
    for (p, e), r, o in zip(q, rot, pos): p = p[:, ::-1] if r else p; out.append((p * d + o + .0) / res)
    return d, np.concatenate(out)


dens, lm = pack(2048, FR); print('structures: faces', len(Fs), 'boxes', len(BOX), 'lightmap texels/m', round(dens, 1))
ST = mesh_obj('structures', np.array(Vs), Fs, {'UVMap': UV, 'LM': lm}, SM, FM)
GL = mesh_obj('window_glass', np.array(GV), GF, None, [simple_glass := principled('window_glass', (.5, .6, .6))[0]]); GL.hide_render = True
bpy.ops.object.select_all(action='DESELECT'); [o.select_set(True) for o in CARS]; bpy.context.view_layer.objects.active = CARS[0]; bpy.ops.object.join(); CO = CARS[0]; CO.name = 'cars'
CO.data.uv_layers.new(name='UVMap'); CO.data.uv_layers.active = CO.data.uv_layers.new(name='LM'); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=.0015); bpy.ops.object.mode_set(mode='OBJECT'); print('cars tris', sum(len(q.vertices) - 2 for q in CO.data.polygons))

# ---------------------------------------------------------------- soldier and rifle
def simple(name, c, r=.8): m, _ = principled(name, c, r); return m
CM = {k: simple(k, c) for k, c in dict(camo=(.62, .62, .55), vest=(.085, .09, .06), skin=(.42, .26, .18), black=(.018, .018, .02), boot=(.05, .038, .028), glove=(.045, .045, .04), gun=(.028, .029, .032), poly=(.045, .045, .043), tan=(.23, .18, .115), lens=(.10, .02, .02), sleeve=(.62, .62, .55), brass=(.5, .33, .1)).items()}


class Part:
    def __init__(s, name, pivot): s.name, s.p, s.bm = name, Vector(pivot), bmesh.new(); s.uv = s.bm.loops.layers.uv.new('UVMap'); s.mats = []
    def mi(s, m):
        if m not in s.mats: s.mats.append(m)
        return s.mats.index(m)
    def fin(s, faces, m, smooth):
        for f_ in faces:
            f_.material_index = s.mi(m); f_.smooth = smooth; f_.normal_update(); ax_ = max(range(3), key=lambda i: abs(f_.normal[i])); i, j = [(1, 2), (0, 2), (0, 1)][ax_]
            for l in f_.loops: l[s.uv].uv = (l.vert.co[i] * 1.3, l.vert.co[j] * 1.3)
    def loft(s, rings, m, seg=12, axis='z', sq=1.0, smooth=True):
        """rings: (t, rx, ry, cx, cy); sq < 1 squares the cross-section off."""
        R = []
        for t, rx, ry, cx, cy in rings:
            r = []
            for k in range(seg):
                a = (k + .5) / seg * 6.28318; c, n = math.cos(a), math.sin(a); x = cx + rx * math.copysign(abs(c)**sq, c); y = cy + ry * math.copysign(abs(n)**sq, n); r.append(s.bm.verts.new((x, y, t) if axis == 'z' else (x, t, y)))
            R.append(r)
        F = [s.bm.faces.new([A[k], A[(k + 1) % seg], B[(k + 1) % seg], B[k]]) for A, B in zip(R, R[1:]) for k in range(seg)]; F += [s.bm.faces.new(R[0][::-1]), s.bm.faces.new(R[-1])]; bmesh.ops.recalc_face_normals(s.bm, faces=F); s.fin(F, m, smooth)
    def box(s, c, d, m, bev=.006, rot=0, ax='X'):
        r = bmesh.ops.create_cube(s.bm, size=1); vs = r['verts']; from mathutils import Matrix
        bmesh.ops.transform(s.bm, matrix=Matrix.Translation(c) @ Matrix.Rotation(rot, 4, ax) @ Matrix.Diagonal((*d, 1)), verts=vs); ed = list({e for v_ in vs for e in v_.link_edges}); fs = {f_ for v_ in vs for f_ in v_.link_faces}
        if bev: q = bmesh.ops.bevel(s.bm, geom=ed, offset=min(bev, min(d) * .3), segments=1, affect='EDGES', profile=.5); fs = {f_ for f_ in fs if f_.is_valid} | set(q['faces'])
        s.fin(fs, m, False)
    def done(s, parent=None):
        me = bpy.data.meshes.new(s.name); s.bm.to_mesh(me); s.bm.free(); [me.materials.append(CM[m]) for m in s.mats]
        for v_ in me.vertices: v_.co -= s.p
        o = bpy.data.objects.new(s.name, me); o.location = s.p; bpy.context.scene.collection.objects.link(o); return o


SOL = []        # faces -y in Blender, +z in Three.js
p = Part('pelvis', (0, 0, .95)); p.loft([(.80, .10, .09, 0, 0), (.86, .165, .115, 0, 0), (.98, .165, .115, 0, 0), (1.04, .15, .105, 0, 0)], 'camo', 14, sq=.85); p.loft([(.985, .172, .122, 0, 0), (1.035, .172, .122, 0, 0)], 'vest', 14, sq=.85); p.box((.19, .0, .93), (.06, .11, .16), 'vest'); p.box((-.17, .06, .95), (.09, .06, .11), 'vest'); SOL.append(p.done())
p = Part('torso', (0, 0, 1.02)); p.loft([(1.0, .145, .10, 0, 0), (1.12, .15, .105, 0, 0), (1.3, .185, .118, 0, 0), (1.42, .19, .11, 0, .005), (1.485, .12, .085, 0, .01), (1.53, .065, .065, 0, .01)], 'camo', 14, sq=.85)
p.loft([(1.06, .168, .135, 0, 0), (1.1, .175, .145, 0, 0), (1.36, .185, .148, 0, 0), (1.41, .15, .13, 0, 0)], 'vest', 14, sq=.6)
for a in (-.1, 0, .1): p.box((a, -.165, 1.14), (.085, .055, .15), 'vest')
p.box((0, -.155, 1.3), (.2, .03, .1), 'vest'); p.box((.13, -.15, 1.33), (.05, .05, .12), 'black'); p.box((0, .19, 1.26), (.29, .15, .36), 'vest', .02); p.box((0, .28, 1.2), (.2, .06, .18), 'vest', .015); [p.box((a, .0, 1.445), (.055, .2, .03), 'vest') for a in (-.11, .11)]; SOL.append(p.done())
p = Part('head', (0, 0, 1.5)); p.loft([(1.47, .058, .06, 0, .01), (1.54, .062, .066, 0, .005), (1.56, .07, .085, 0, -.01), (1.62, .078, .1, 0, -.005), (1.7, .08, .102, 0, 0), (1.77, .06, .08, 0, 0), (1.795, .02, .03, 0, 0)], 'black', 14)
p.loft([(1.655, .115, .135, 0, .012), (1.67, .118, .14, 0, .01), (1.74, .112, .132, 0, .01), (1.80, .08, .098, 0, .01), (1.825, .03, .04, 0, .01)], 'camo', 16); p.box((0, -.098, 1.655), (.135, .035, .032), 'skin', .008); p.box((0, -.115, 1.645), (.02, .03, .045), 'black'); p.box((0, -.13, 1.705), (.17, .035, .055), 'black', .012); [p.box((a, .01, 1.64), (.035, .07, .085), 'black', .01) for a in (-.105, .105)]; SOL.append(p.done())
for sd, sg in (('L', 1), ('R', -1)):
    x = sg * .215
    p = Part('uarm' + sd, (x, 0, 1.43)); p.loft([(1.47, .03, .03, x, 0), (1.44, .064, .062, x, 0), (1.36, .062, .062, x, 0), (1.22, .05, .052, x, 0), (1.14, .046, .047, x, 0)], 'camo'); p.box((x + sg * .05, 0, 1.36), (.02, .07, .07), 'vest'); SOL.append(p.done())
    p = Part('farm' + sd, (x, 0, 1.15)); p.loft([(1.185, .035, .035, x, 0), (1.15, .048, .048, x, 0), (1.05, .044, .044, x, 0), (.93, .034, .034, x, 0)], 'camo'); p.loft([(.94, .037, .037, x, 0), (.90, .036, .042, x, 0), (.84, .03, .045, x, -.005), (.79, .022, .035, x, -.01)], 'glove', 10); p.box((x, .045, 1.15), (.075, .03, .09), 'vest', .012); SOL.append(p.done())
    x = sg * .098
    p = Part('thigh' + sd, (x, 0, .92)); p.loft([(.95, .07, .075, x, 0), (.88, .092, .098, x, 0), (.72, .083, .088, x, 0), (.5, .06, .065, x, 0), (.46, .055, .06, x, 0)], 'camo'); p.box((x + sg * .085, 0, .7), (.035, .13, .16), 'camo', .012); SOL.append(p.done())
    p = Part('shin' + sd, (x, 0, .49)); p.loft([(.53, .045, .05, x, 0), (.49, .06, .064, x, 0), (.38, .058, .064, x, .008), (.2, .046, .05, x, .006), (.16, .046, .05, x, .004)], 'camo'); p.box((x, -.058, .5), (.1, .035, .13), 'vest', .012); p.loft([(.24, .05, .055, x, .005), (.1, .048, .058, x, .0), (.075, .05, .1, x, -.04), (.03, .052, .135, x, -.055), (0, .05, .135, x, -.055)], 'boot', 14, sq=.8); SOL.append(p.done())

GUN = []        # barrel along +y in Blender = -z in Three.js, origin at the grip
p = Part('rifle', (0, 0, 0)); p.box((0, .05, .055), (.042, .23, .05), 'gun'); p.box((0, .045, .018), (.036, .2, .034), 'gun'); p.box((0, .30, .058), (.05, .29, .055), 'tan', .01)
for i in range(11): p.box((0, .175 + i * .025, .092), (.022, .013, .012), 'gun', .002)
for i in range(6): [p.box((a, .2 + i * .042, .058), (.004, .026, .012), 'black', 0) for a in (-.0255, .0255)]
for i in range(8): p.box((0, -.045 + i * .025, .086), (.022, .013, .010), 'gun', .002)
p.loft([(.43, .0105, .0105, 0, .058), (.60, .0095, .0095, 0, .058)], 'gun', 10, 'y'); p.loft([(.56, .015, .015, 0, .058), (.565, .0165, .0165, 0, .058), (.635, .0165, .0165, 0, .058), (.64, .012, .012, 0, .058)], 'black', 10, 'y'); p.box((0, .46, .082), (.012, .02, .045), 'gun', .002)
p.box((0, -.02, -.045), (.032, .045, .11), 'poly', .01, .32); p.box((0, .035, -.012), (.012, .055, .006), 'gun', .001); p.box((0, .018, -.004), (.006, .008, .022), 'gun', .001, -.3)
p.loft([(-.06, .016, .016, 0, .05), (-.22, .016, .016, 0, .05)], 'gun', 10, 'y'); p.box((0, -.19, .04), (.036, .12, .055), 'poly', .01); p.box((0, -.215, .005), (.03, .07, .06), 'poly', .01, .35); p.box((0, -.262, .02), (.038, .022, .125), 'poly', .008)
p.box((0, .05, .094), (.034, .066, .012), 'black', .003); p.box((0, .05, .1), (.03, .05, .012), 'black', .003)
[p.box((a, .058, .126), (.004, .042, .046), 'black', .001) for a in (-.0205, .0205)]; p.box((0, .058, .150), (.045, .042, .005), 'black', .001); p.box((0, .05, .106), (.045, .05, .006), 'black', .001)
p.box((.024, .06, .06), (.004, .05, .02), 'black', .001); p.box((-.024, .035, .035), (.006, .014, .014), 'black', .002); p.box((0, -.05, .078), (.03, .02, .012), 'black', .002); p.box((0, .335, .005), (.026, .035, .085), 'poly', .008, .1); p.box((-.034, .37, .06), (.022, .075, .022), 'black', .005); GUN.append(p.done())
p = Part('mag', (0, .098, .0)); [p.box((0, .098 + i * i * .0022, -.02 - i * .034), (.026, .062, .038), 'poly', .003, i * .06) for i in range(5)]; GUN.append(p.done())
p = Part('handR', (0, 0, 0)); p.box((0, -.032, -.03), (.066, .055, .07), 'glove', .02, .3); [p.box((.004, .018 - i * .006, -.022 - i * .021), (.062, .04, .021), 'glove', .008, .2) for i in range(1, 4)]; p.box((.028, .025, -.008), (.018, .075, .019), 'glove', .007); p.box((-.03, .0, .012), (.018, .06, .02), 'glove', .007, .2)
def limb(p, a, b, r0, r1, m, seg=12):
    a, b = np.array(a), np.array(b); d = (b - a) / np.linalg.norm(b - a); u = np.cross(d, [0, 0, 1.]); u /= np.linalg.norm(u); w = np.cross(d, u); R = []
    for t, k in ((0, .9), (.03, 1), (.35, 1), (.7, 1), (1, 1)): r = (r0 + (r1 - r0) * t) * k; c = a + (b - a) * t; R.append([p.bm.verts.new(c + r * (math.cos(q) * u + math.sin(q) * w)) for q in [i / seg * 6.28318 for i in range(seg)]])
    F = [p.bm.faces.new([A[k], A[(k + 1) % seg], B[(k + 1) % seg], B[k]]) for A, B in zip(R, R[1:]) for k in range(seg)] + [p.bm.faces.new(R[0][::-1]), p.bm.faces.new(R[-1])]; bmesh.ops.recalc_face_normals(p.bm, faces=F); p.fin(F, m, True)
limb(p, (.0, -.055, -.055), (.03, -.15, -.12), .031, .036, 'glove'); limb(p, (.02, -.12, -.10), (.12, -.55, -.34), .046, .066, 'sleeve'); GUN.append(p.done())
p = Part('handL', (0, .335, .0)); p.box((0, .325, -.012), (.062, .075, .06), 'glove', .018); [p.box((-.004, .295 + i * .021, .008), (.07, .018, .07), 'glove', .008) for i in range(4)]; p.box((-.034, .36, .045), (.018, .06, .02), 'glove', .007); limb(p, (-.005, .31, -.03), (-.05, .22, -.09), .03, .036, 'glove'); limb(p, (-.04, .24, -.077), (-.25, -.22, -.33), .044, .066, 'sleeve'); GUN.append(p.done())

# ---------------------------------------------------------------- export
def export(name, objs, folder=OUT):
    bpy.ops.object.select_all(action='DESELECT'); [o.select_set(True) for o in objs]; path = os.path.join(folder, name + '.glb')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_image_format='NONE', export_yup=True, export_apply=False, export_animations=False, export_normals=True, export_texcoords=True); print('glb', name, os.path.getsize(path) // 1024, 'KB', 'tris', sum(sum(len(q.vertices) - 2 for q in o.data.polygons) for o in objs))
export('vegetation', VEG + RK); export('structures', [ST, GL, CO]); export('soldier', SOL, WORK); export('rifle', GUN, WORK)      # not used by the game yet
def inst(a): return [round(float(v_), 3) for x, y, z, s, yw, k in a for v_ in (x, z, -y, s, yw, k)]      # Three.js axes
rd = [R3((LY.road_x(y), z, -y)) for y, z in zip(L['road_y'], L['road_z'])]
json.dump(dict(size=LY.SIZE, n=LY.N, play=LY.PLAY, water=LY.WATER, sun=R3((SUN_DIR[0], SUN_DIR[2], -SUN_DIR[1])), roadHalf=LY.ROAD_HALF, bridge=dict(x=LY.RX0, z=-LY.YC, half=17.0, deck=LY.DECK_Z),
    pads=[dict(x=p_['x'], z=-p_['y'], r=p_['r'], y=round(p_['z'], 3), name=p_['name']) for p_ in L['pads']], trees=inst(TREES), rocks=inst(ROCKS), bushes=inst(BUSHES), road=rd,
    river=[R3((x, 0, -float(LY.river_y(x)))) + [round(float(LY.river_half(x)), 2)] for x in range(-200, 201, 4)],
    boxes=[R3((b_[0], b_[2], -b_[1], b_[3], b_[5], b_[4], b_[6])) for b_ in BOX], cylinders=[R3((c[0], -c[1], c[2], c[3], c[4])) for c in CYL], carMats={'car_' + k: dict(color=R3(c), f0=f0) for k, (c, f0) in carlib.CAR_MATS.items()}, tints={k: dict(tex='m_' + t, color=R3(c)) for k, (t, c) in TINT.items()}), open(os.path.join(OUT, 'map.json'), 'w'), separators=(',', ':'))
L['h'][::-1].astype('<f4').tofile(os.path.join(OUT, 'height.bin'))     # row 0 = Three.js -z = north
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(WORK, 'assets.blend')); print('DONE')
