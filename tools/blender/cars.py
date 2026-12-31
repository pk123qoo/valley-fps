"""Modern vehicles: a lofted body shell, wheel arches cut with booleans, and
glass / lights / trim laid onto the shell by ray casting."""
from common import *
import bmesh
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

# name: (base colour, reflectance at normal incidence)
CAR_MATS = dict(paint_white=((.72, .73, .74), .05), paint_grey=((.085, .092, .10), .06), paint_red=((.36, .018, .02), .05), paint_blue=((.025, .07, .19), .06), paint_olive=((.12, .135, .095), .05),
                glass=((.010, .012, .014), .10), trim=((.018, .018, .019), .025), tire=((.022, .022, .023), .008), rim=((.40, .41, .43), .30), disc=((.13, .13, .14), .15), seam=((.004, .004, .004), .0),
                lamp=((.80, .84, .88), .16), tail=((.42, .008, .010), .10), plate=((.72, .72, .68), .03), chrome=((.55, .56, .58), .45))


def curve(pts):
    """Monotone cubic through control points: no overshoot on the body lines."""
    x, y = np.array(sorted(pts), float).T; h = np.diff(x); d = np.diff(y) / h; m = np.zeros_like(x); m[0], m[-1] = d[0], d[-1]
    for i in range(1, len(x) - 1): m[i] = 0 if d[i - 1] * d[i] <= 0 else 3 * (h[i - 1] + h[i]) / ((2 * h[i] + h[i - 1]) / d[i - 1] + (h[i] + 2 * h[i - 1]) / d[i])
    def f(q):
        q = np.clip(q, x[0], x[-1]); i = np.clip(np.searchsorted(x, q) - 1, 0, len(h) - 1); t = (q - x[i]) / h[i]
        return (2 * t**3 - 3 * t**2 + 1) * y[i] + (t**3 - 2 * t**2 + t) * h[i] * m[i] + (3 * t**2 - 2 * t**3) * y[i + 1] + (t**3 - t**2) * h[i] * m[i + 1]
    return f


# Proportions read off real side-view photographs, scaled by each car's published length and wheelbase.
#   sedan  - Tesla Model 3      wheelbase 2.875, 4.69 long, 1.44 high
#   suv    - Toyota RAV4 (XA50) wheelbase 2.69,  4.60 long, 1.69 high
#   pickup - Ford Ranger (P703) wheelbase 3.27,  5.36 long, 1.88 high
# x runs forward from the middle of the wheelbase. No badges or lettering are modelled.
SPECS = dict(
    sedan=dict(belt=[(-2.41, .84), (-2.37, 1.00), (-2.0, 1.055), (-1.4, 1.055), (-.8, 1.0), (0, .955), (.8, .91), (1.44, .85), (1.9, .77), (2.18, .68), (2.28, .58)],
               roof=[(-2.41, .88), (-2.37, 1.055), (-2.1, 1.105), (-1.77, 1.175), (-1.38, 1.285), (-.985, 1.37), (-.33, 1.42), (0, 1.40), (.32, 1.30), (.98, .955), (1.44, .885), (1.9, .80), (2.18, .705), (2.28, .60)],
               width=[(-2.41, .72), (-2.33, .83), (-2.0, .895), (-1.4, .925), (0, .905), (1.4, .922), (1.85, .885), (2.1, .81), (2.28, .64)], bottom=[(-2.41, .36), (-2.2, .22), (-1.4, .165), (1.6, .16), (2.05, .18), (2.28, .25)],
               wheels=(-1.4375, 1.4375), R=.337, wind=(.30, 1.0), rear=(-.80, -1.93), dlo=(.86, -1.52), pillars=(-.22, -1.16), kick=(-.75, -1.55, .10), nose=2.28, tail=-2.41, lamp=.70, tz=.92, clad=0),
    suv=dict(belt=[(-2.34, .96), (-2.30, 1.13), (-1.7, 1.165), (-.3, 1.11), (.8, 1.065), (1.5, 1.02), (2.0, .955), (2.2, .885), (2.26, .79)],
             roof=[(-2.34, 1.0), (-2.29, 1.22), (-2.08, 1.55), (-1.9, 1.595), (-1.2, 1.635), (-.3, 1.655), (.08, 1.635), (.33, 1.55), (.98, 1.15), (1.5, 1.085), (2.0, 1.01), (2.2, .93), (2.26, .83)],
             width=[(-2.34, .77), (-2.27, .855), (-1.95, .90), (-1.35, .928), (0, .912), (1.35, .925), (1.85, .895), (2.1, .84), (2.26, .70)], bottom=[(-2.34, .42), (-2.05, .30), (-1.3, .235), (1.6, .23), (2.0, .25), (2.26, .34)],
             wheels=(-1.345, 1.345), R=.365, wind=(.30, .98), rear=(-2.07, -2.29), dlo=(.84, -1.70), pillars=(-.24, -1.17), kick=(-1.15, -1.72, .29), nose=2.26, tail=-2.34, lamp=.85, tz=1.09, clad=1),
    pickup=dict(belt=[(-2.83, 1.10), (-2.80, 1.30), (-1.2, 1.305), (0, 1.255), (1, 1.215), (1.7, 1.185), (2.25, 1.13), (2.46, 1.06), (2.53, .94)],
                roof=[(-2.83, 1.13), (-2.80, 1.335), (-1.22, 1.345), (-1.10, 1.70), (-.88, 1.79), (-.2, 1.83), (.12, 1.805), (.33, 1.72), (1.08, 1.29), (1.7, 1.25), (2.25, 1.19), (2.46, 1.11), (2.53, .98)],
                width=[(-2.83, .895), (-2.76, .935), (-1.6, .952), (0, .935), (1.6, .955), (2.15, .935), (2.4, .885), (2.53, .78)], bottom=[(-2.83, .56), (-2.4, .47), (-1.6, .43), (1.7, .42), (2.3, .43), (2.53, .50)],
                wheels=(-1.635, 1.635), R=.394, wind=(.30, 1.08), rear=(-1.12, -1.18), dlo=(.92, -1.02), pillars=(-.17,), kick=(-.9, -1.1, .0), nose=2.53, tail=-2.83, lamp=1.0, tz=1.06, clad=1))


def build(kind, paint, name):
    S = SPECS[kind]; belt, roof, wid, bot = (curve(S[k]) for k in ('belt', 'roof', 'width', 'bottom')); T, Nn = S['tail'], S['nose']
    e = np.array([0, .012, .035, .075, .13, .2]); xs = np.unique(np.concatenate([T + e, np.linspace(T + .26, Nn - .26, 44), Nn - e]))
    if kind == 'pickup': xs = np.unique(np.concatenate([xs, [-1.24, -1.21, -1.18, -1.15, -1.12, -1.08, -1.0]]))
    rows = []
    for x in xs:
        b, r, w, z0 = belt(x), roof(x), wid(x), bot(x); h = max(r - b, .02); wr = w * (.90 - .44 * h); H = b - z0
        P = np.array([(0, z0), (.6 * w, z0), (.86 * w, z0 + .02), (.965 * w, z0 + .16 * H), (.985 * w, z0 + .34 * H), (.962 * w, z0 + .55 * H), (1.0 * w, z0 + .78 * H), (.982 * w, z0 + .91 * H), (.935 * w, b), ((.93 * w + wr) / 2 + .012, b + .48 * h), (wr, b + .88 * h), (wr * .90, b + .985 * h), (wr * .5, r + .018), (0, r + .024)])
        Q = [P[0]]                                    # Catmull-Rom between the design points
        for i in range(len(P) - 1):
            a, c, d, f = P[max(i - 1, 0)], P[i], P[i + 1], P[min(i + 2, len(P) - 1)]
            for t in (.5, 1.0): Q.append(.5 * (2 * c + (d - a) * t + (2 * a - 5 * c + 4 * d - f) * t * t + (3 * c - a - 3 * d + f) * t**3))
        rows.append(np.array(Q))
    n = len(rows[0]); V = []; m = 2 * n - 2
    for x, Q in zip(xs, rows): V += [(x, q[0], q[1]) for q in Q] + [(x, -q[0], q[1]) for q in Q[-2:0:-1]]
    F = [(i * m + j, (i + 1) * m + j, (i + 1) * m + (j + 1) % m, i * m + (j + 1) % m) for i in range(len(xs) - 1) for j in range(m)] + [tuple(range(m)), tuple((len(xs) - 1) * m + j for j in range(m))[::-1]]
    ob = mesh_obj(name, V, F, smooth=True); bm = bmesh.new(); bm.from_mesh(ob.data); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bmesh.ops.triangulate(bm, faces=bm.faces); bm.normal_update(); hull = BVHTree.FromBMesh(bm); HV = [[(v.co.copy(), v.normal.copy()) for v in f.verts] for f in bm.faces]; bm.to_mesh(ob.data); bm.free()
    cut = bmesh.new(); R = S['R']
    for wx in S['wheels']:
        for sg in (1, -1): bmesh.ops.create_cone(cut, cap_ends=True, segments=36, radius1=R + .055, radius2=R + .055, depth=.62, matrix=Matrix.Translation((wx, sg * .86, R)) @ Matrix.Rotation(math.pi / 2, 4, 'X'))
    if kind == 'pickup': bmesh.ops.create_cube(cut, size=1, matrix=Matrix.Translation((-1.99, 0, 1.42)) @ Matrix.Diagonal((1.50, 1.46, 1.2, 1)))
    me = bpy.data.meshes.new('cut'); cut.to_mesh(me); cut.free(); co = bpy.data.objects.new('cut', me); bpy.context.scene.collection.objects.link(co)
    md = ob.modifiers.new('b', 'BOOLEAN'); md.operation = 'DIFFERENCE'; md.object = co; md.solver = 'EXACT'; dg = bpy.context.evaluated_depsgraph_get(); new = bpy.data.meshes.new_from_object(ob.evaluated_get(dg)); ob.modifiers.clear(); ob.data = new; bpy.data.objects.remove(co)
    keys = [paint] + [k for k in CAR_MATS if not k.startswith('paint')]; idx = {k: i for i, k in enumerate(keys)}
    bm = bmesh.new(); bm.from_mesh(new); bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4]); bm.normal_update()
    for f in bm.faces:
        c = f.calc_center_median(); f.material_index = 0; f.smooth = True
        if min(math.hypot(c.x - w, c.z - R) for w in S['wheels']) < R + .058 and abs(c.y) > .5 or max((v.co.z - float(bot(v.co.x))) / float(belt(v.co.x) - bot(v.co.x)) for v in f.verts) < (.166 if S['clad'] else .10): f.material_index = idx['trim']
        if kind == 'pickup' and -2.745 < c.x < -1.235 and abs(c.y) < .735 and .8 < c.z < 1.4 and (f.normal.z > .9 and c.z < 1 or abs(f.normal.z) < .1): f.material_index = idx['trim']
    bvh = BVHTree.FromBMesh(bm)
    DIR = dict(L=((0, 1, 0), lambda a, b: (a, 2, b)), R=((0, -1, 0), lambda a, b: (a, -2, b)), F=((1, 0, 0), lambda a, b: (4, a, b)), B=((-1, 0, 0), lambda a, b: (-4, a, b)), T=((0, 0, 1), lambda a, b: (a, b, 4)))

    def hit(side, a, b, off):
        d, o = DIR[side]; d = Vector(d); p, nn, _, _ = bvh.ray_cast(Vector(o(a, b)), -d)
        if p is None or (p - Vector(o(a, b))).length > 3.6 and side in 'LR': p, nn, _, _ = bvh.find_nearest(Vector(o(a, b)) - d * (1.15 if side in 'LR' else 1.8))
        return p + (nn if nn.dot(d) > 0 else d) * off

    def patch(side, fn, mat, nu=8, nv=3, off=.007):
        """fn(u, v) -> 2D point in the projection plane."""
        if mat == 'seam': off += .003
        G = [[bm.verts.new(hit(side, *fn(i / nu, j / nv), off)) for i in range(nu + 1)] for j in range(nv + 1)]
        for j in range(nv):
            for i in range(nu):
                f = bm.faces.new((G[j][i], G[j][i + 1], G[j + 1][i + 1], G[j + 1][i])); f.normal_update(); f.material_index = idx[mat]; f.smooth = True
                if f.normal.dot(Vector(DIR[side][0])) < 0: f.normal_flip()

    def rect(side, a0, a1, b0, b1, mat, nu=8, nv=2, off=.007, skew=0): patch(side, lambda u, v: (a0 + (a1 - a0) * u + skew * v, b0 + (b1 - b0) * v), mat, nu, nv, off)

    def solid(c, d, mat, bev=.02, rot=None, seg=2):
        r = bmesh.ops.create_cube(bm, size=1, matrix=Matrix.Translation(c) @ (rot or Matrix.Identity(4)) @ Matrix.Diagonal((*d, 1))); vs = r['verts']; fs = {f for v in vs for f in v.link_faces}
        if bev: q = bmesh.ops.bevel(bm, geom=list({e for v in vs for e in v.link_edges}), offset=min(bev, min(d) * .45), segments=seg, affect='EDGES', profile=.5); fs = {f for f in fs if f.is_valid} | set(q['faces'])
        for f in fs: f.material_index = idx[mat]; f.smooth = True

    def wrap(end, fn, mat, nu=10, nv=2, off=.008):
        """Lay a panel around a bumper corner: fn(u, v) -> (degrees from straight ahead / astern, z)."""
        nu, nv = nu * 2, nv + 2; c0 = Vector((Nn - 1.0, 0, 0)) if end == 'F' else Vector((T + 1.0, 0, 0)); s0 = 1 if end == 'F' else -1; G = []
        for j in range(nv + 1):
            for i in range(nu + 1):
                th, z = fn(i / nu, j / nv); th = math.radians(th); d = Vector((s0 * math.cos(th), math.sin(th), 0)); o = c0 + d * 4 + Vector((0, 0, z)); p, nn, _, _ = bvh.ray_cast(o, -d)
                if p is None: p, nn, _, _ = bvh.find_nearest(c0 + d + Vector((0, 0, z)))
                G.append((bm.verts.new(p + (nn if nn.dot(d) > 0 else d) * off), d))
        w = nu + 1
        for j in range(nv):
            for i in range(nu):
                q = [G[j * w + i], G[j * w + i + 1], G[(j + 1) * w + i + 1], G[(j + 1) * w + i]]; f = bm.faces.new([a[0] for a in q]); f.normal_update(); f.material_index = idx[mat]; f.smooth = True
                if f.normal.dot(q[0][1]) < 0: f.normal_flip()

    def poly(end, sg, low, high, mat, nu=12, nv=3, off=.008):
        """Panel between two polylines of (degrees, z), mirrored by sg."""
        A, B = (np.array(k, float) for k in (low, high)); at = lambda K, u: [np.interp(u, np.linspace(0, 1, len(K)), K[:, i]) for i in (0, 1)]
        def fn(u, v): a, b = at(A, u), at(B, u); return sg * (a[0] + (b[0] - a[0]) * v), a[1] + (b[1] - a[1]) * v
        wrap(end, fn, mat, nu, nv, off)

    def band(end, a, z0, z1, mat, nu=20, nv=2, off=.008): wrap(end, lambda u, v: ((2 * u - 1) * a, z0 + (z1 - z0) * v), mat, nu, nv, off)

    def bar(pts, w, h, mat):
        """Box section swept along points."""
        R_ = []
        for i, p in enumerate(pts):
            t = (Vector(pts[min(i + 1, len(pts) - 1)]) - Vector(pts[max(i - 1, 0)])).normalized(); l = Vector((0, 0, 1)).cross(t).normalized(); k = t.cross(l); p = Vector(p)
            R_.append([bm.verts.new(p + l * w * a + k * h * b) for a, b in ((-.5, -.3), (-.3, -.5), (.3, -.5), (.5, -.3), (.5, .3), (.3, .5), (-.3, .5), (-.5, .3))])
        F = [bm.faces.new((a[j], b[j], b[(j + 1) % 8], a[(j + 1) % 8])) for a, b in zip(R_, R_[1:]) for j in range(8)] + [bm.faces.new(R_[0]), bm.faces.new(R_[-1])]; bmesh.ops.recalc_face_normals(bm, faces=F)
        for f in F: f.material_index = idx[mat]; f.smooth = True

    ka, kb, kz = S['kick']; kick = lambda x: kz * min(max((ka - x) / (ka - kb), 0), 1) ** 2
    for sd, sg in (('L', 1), ('R', -1)):
        # side glass: one black surround, then panes between the pillars; the lower edge kicks up towards the tail
        lo = lambda x, o: float(belt(x)) + o + kick(x); hi = lambda x, o: max(float(roof(x)) - o, lo(x, 0) + .004)
        def pane(x0, x1, mat, a, b, off): patch(sd, lambda u, v: (x0 + (x1 - x0) * u, lo(x0 + (x1 - x0) * u, a) + max(hi(x0 + (x1 - x0) * u, b) - lo(x0 + (x1 - x0) * u, a), .003) * v), mat, 18, 5, off)
        x0, x1 = S['dlo']; pane(x0 + .05, x1 - .06, 'trim', .006, .066, .005); cuts = [x0, *S['pillars'], x1]
        for a, b in zip(cuts, cuts[1:]): pane(a - .024, b + .024, 'glass', .026, .088, .009)
        # doors: shut lines, handles, sill
        dz = lambda x: float(bot(x)) + .12; rd = S['wheels'][0] + R + .12; Z = lambda x: float(belt(x))
        for x in (x0 + .04, cuts[1]): rect(sd, x - .005, x + .005, dz(x), Z(x) + .005, 'seam', 1, 12, .006)
        xe = cuts[2] if len(cuts) > 3 else x1 - .04         # the rear door edge steps forward over the wheel arch
        patch(sd, lambda u, v: ((xe if v > .55 else xe + (rd - xe) * (1 - v / .55) ** .7) + .010 * u, dz(0) + (Z(xe) + kick(xe) - dz(0)) * v), 'seam', 1, 18, .006)
        rect(sd, rd, x0 + .04, dz(0), dz(0) + .009, 'seam', 16, 1, .006)
        for x in (cuts[1] + .19, xe + .20):
            z = Z(x) - .10
            if kind == 'sedan': rect(sd, x - .10, x + .10, z - .013, z + .013, 'seam', 4, 1, .004); rect(sd, x - .092, x + .092, z - .008, z + .009, paint, 4, 1, .012)
            else: p = hit(sd, x, z, .018); solid(p, (.20, .026, .03), 'trim' if kind == 'pickup' else paint, .012)
        rect(sd, S['wheels'][0] + R + .1, S['wheels'][1] - R - .1, float(bot(0)) + .02, float(bot(0)) + (.05 if kind == 'sedan' else .115), 'trim', 14, 2, .012)
        if S['clad']:                                     # squared-off arch cladding
            def arch(u, v, wx):
                a = math.pi * (u * 1.10 - .05); c, s_ = math.cos(a), math.sin(a); ro = (R + .135) / max(abs(c), abs(s_), (abs(c) + abs(s_)) * .765) if kind == 'suv' else R + .125; ri = R + .057; r = ri + (ro - ri) * v; return wx + c * r, R + s_ * r
            for wx in S['wheels']: patch(sd, lambda u, v, wx=wx: arch(u, v, wx), 'trim', 30, 2, .014)
        # mirrors
        mx = x0 - .10; mz = Z(mx) + .115; my = float(wid(mx)); solid((mx, sg * (my + .10), mz), (.13, .21, .135), paint if kind != 'pickup' else 'chrome', .05, Matrix.Rotation(sg * -.18, 4, 'Z') @ Matrix.Rotation(sg * .06, 4, 'X'), 3); solid((mx - .062, sg * (my + .098), mz), (.02, .175, .10), 'glass', .008, Matrix.Rotation(sg * -.18, 4, 'Z')); solid((mx + .015, sg * (my - .02), mz - .05), (.07, .14, .035), 'trim', .012)
        for wx in S['wheels']: wheel(bm, idx, wx, sg, R, float(wid(wx)) - .012)
        # lamps
        if kind == 'sedan':                               # slim swept-back headlamps, C-shaped tail lamps
            poly('F', sg, [(24, .600), (38, .640), (56, .715)], [(23, .628), (37, .690), (57, .760)], 'trim', 14, 3, .006); poly('F', sg, [(26, .612), (38, .656), (54, .722)], [(26, .622), (37.5, .676), (54.5, .742)], 'lamp', 14, 2, .011)
            poly('B', sg, [(19, .865), (32, .855), (46, .875), (62, .965)], [(20, .955), (34, .968), (48, .985), (62, .985)], 'trim', 16, 3, .007); poly('B', sg, [(20, .930), (34, .945), (48, .962), (61, .974)], [(20, .950), (34, .963), (48, .980), (61, .982)], 'tail', 16, 1, .013); poly('B', sg, [(20, .870), (32, .862), (45, .884)], [(20.5, .892), (32, .884), (45, .904)], 'tail', 12, 1, .013); poly('B', sg, [(19.5, .872), (19.8, .948)], [(22.5, .872), (22.8, .948)], 'tail', 4, 3, .0135)
            poly('F', sg, [(40, .285), (52, .33)], [(40, .36), (51, .415)], 'trim', 6, 2, .008)
        elif kind == 'suv':
            poly('F', sg, [(22, .800), (34, .800), (52, .860)], [(20, .872), (34, .895), (56, .935)], 'trim', 14, 3, .006); poly('F', sg, [(24, .812), (34, .814), (50, .868)], [(23, .862), (34, .882), (53, .922)], 'lamp', 14, 2, .012)
            poly('B', sg, [(18.5, 1.045), (34, 1.002), (48, .992), (66, 1.092)], [(18.5, 1.135), (34, 1.138), (49, 1.158), (68, 1.140)], 'trim', 16, 3, .007); poly('B', sg, [(21, 1.070), (34, 1.036), (46, 1.028), (60, 1.098)], [(21, 1.112), (34, 1.110), (47, 1.126), (62, 1.122)], 'tail', 16, 2, .014)
            poly('F', sg, [(33, .47), (47, .47)], [(31, .60), (46, .62)], 'trim', 6, 3, .009); poly('F', sg, [(36.5, .505), (42, .505)], [(36.5, .555), (42, .555)], 'lamp', 4, 2, .018)
            poly('B', sg, [(29, .56), (42, .56)], [(29, .60), (42, .60)], 'tail', 6, 1, .02)
            bar([hit('T', x_, sg * .585, .012 if x_ in (-1.75, .02) else .045) for x_ in (-1.75, -1.62, -1.3, -.95, -.6, -.25, -.08, .02)], .034, .034, 'trim')
        else:                                             # C-clamp headlamps, upright tail lamps
            poly('F', sg, [(31, .875), (39, .875), (50, .90)], [(30, 1.090), (39, 1.090), (52, 1.075)], 'trim', 12, 4, .008); C = 'lamp'
            poly('F', sg, [(32, 1.055), (40, 1.055), (50.5, 1.045)], [(32, 1.080), (40, 1.080), (51.5, 1.066)], C, 10, 1, .016); poly('F', sg, [(33, .885), (40, .885), (49.5, .908)], [(33, .910), (40, .910), (50, .930)], C, 10, 1, .016); poly('F', sg, [(47, .905), (48, 1.05)], [(50, .912), (51, 1.05)], C, 4, 3, .0165); poly('F', sg, [(35, .93), (43.5, .935)], [(35, 1.035), (44, 1.030)], C, 6, 2, .013)
            poly('B', sg, [(37.5, .86), (44, .86), (56, .88)], [(37.5, 1.235), (44, 1.235), (56, 1.225)], 'trim', 10, 4, .007); poly('B', sg, [(38, .885), (44, .885), (54, .90)], [(38, 1.215), (44, 1.215), (54, 1.205)], 'tail', 10, 4, .013)
            poly('F', sg, [(33, .60), (47, .62)], [(33, .72), (46, .73)], 'trim', 6, 2, .009); poly('F', sg, [(36, .645), (42, .65)], [(36, .69), (42, .695)], 'lamp', 4, 1, .017)
            bar([(x_, sg * (float(wid(x_)) + .03), .385) for x_ in (-1.05, -1.0, 0, 1.0, 1.06)], .17, .05, 'trim')
            bar([hit('T', x_, sg * .555, .012 if x_ in (-.95, .0) else .042) for x_ in (-.95, -.84, -.5, -.12, .0)], .034, .034, 'chrome')
    # windscreen, roof and rear glass, bonnet seams
    a, b = S['wind']; f = lambda x: float(wid(x)) * (.90 - .44 * float(max(roof(x) - belt(x), .02)))
    def screen(x0, x1, mat, k, off, nv=8): patch('T', lambda u, v: (x0 + (x1 - x0) * v, (2 * u - 1) * f(x0 + (x1 - x0) * v) * k), mat, 14, nv, off)
    screen(a - .03, b + .04, 'trim', .905, .005); screen(a, b, 'glass', .86, .009); c, d = S['rear']
    if kind == 'pickup': patch('B', lambda u, v: ((2 * u - 1) * (.60 - .06 * v), 1.40 + .29 * v), 'trim', 8, 4, .006); patch('B', lambda u, v: ((2 * u - 1) * (.57 - .06 * v), 1.42 + .25 * v), 'glass', 8, 4, .010)
    elif kind == 'sedan': screen(c + .02, a - .03, 'trim', .87, .005, 10); screen(c + .05, a - .05, 'glass', .85, .009, 10); screen(d - .02, c + .02, 'trim', .87, .005, 12); screen(d + .02, c, 'glass', .83, .009, 12)
    else:
        patch('B', lambda u, v: ((2 * u - 1) * (.70 - .10 * v), 1.215 + .31 * v), 'trim', 12, 6, .006); patch('B', lambda u, v: ((2 * u - 1) * (.66 - .10 * v), 1.235 + .27 * v), 'glass', 12, 6, .010)
        solid((-2.03, 0, 1.588), (.42, 1.14, .036), paint, .014, Matrix.Rotation(-.10, 4, 'Y')); solid((-2.236, 0, 1.568), (.02, .34, .014), 'tail', .004)
    for sg in (1, -1): patch('T', lambda u, v: (b + .08 + (Nn - .17 - b - .08) * u, sg * (.84 - .13 * u) * float(wid(1.2)) + .011 * v), 'seam', 48, 1, .010)
    # fascias
    if kind == 'sedan':
        band('F', 27, .235, .315, 'trim', 18, 2, .009); band('F', 7.5, .43, .515, 'plate', 4, 1, .014); band('B', 33, .27, .40, 'trim', 18, 3, .009); band('B', 9, .66, .75, 'plate', 4, 1, .014); band('B', 40, 1.004, 1.012, 'seam', 18, 1, .006); band('B', 33, .585, .592, 'seam', 14, 1, .006)
    elif kind == 'suv':
        band('F', 21, .70, .865, 'trim', 18, 3, .009); [band('F', 20, z, z + .014, 'disc', 18, 1, .016) for z in (.725, .760, .795, .830)]; band('F', 29, .44, .60, 'trim', 18, 3, .009); band('F', 34, .345, .385, 'chrome', 18, 1, .014); band('F', 8, .485, .57, 'plate', 4, 1, .018)
        band('B', 38, .47, .66, 'trim', 18, 3, .010); band('B', 24, .425, .47, 'chrome', 14, 1, .016); band('B', 9, .83, .92, 'plate', 4, 1, .014); band('B', 17, .945, .975, 'trim', 10, 1, .012); band('B', 37, .70, .707, 'seam', 14, 1, .006)
    else:
        band('F', 30, .80, 1.085, 'trim', 20, 4, .010); band('F', 29, .925, .985, paint, 20, 2, .030); [band('F', 28, z, z + .016, 'disc', 20, 1, .018) for z in (.825, .865, 1.01, 1.05)]; band('F', 31, .555, .74, 'trim', 18, 3, .010); band('F', 27, .515, .56, 'chrome', 16, 1, .018); band('F', 8, .67, .755, 'plate', 4, 1, .022)
        bar([(T + .16, -.93, .60), (T + .0, -.90, .60), (T - .07, -.80, .60), (T - .085, 0, .60), (T - .07, .80, .60), (T + .0, .90, .60), (T + .16, .93, .60)], .11, .15, 'chrome'); rect('B', -.46, .46, .672, .682, 'trim', 8, 1, .02); band('B', 34, .705, .713, 'seam', 14, 1, .006); band('B', 9, .80, .89, 'plate', 4, 1, .014); band('B', 7, 1.10, 1.145, 'trim', 6, 1, .014)
        for sg in (1, -1): rect('B', sg * .755 - .004, sg * .755 + .004, .71, 1.28, 'seam', 1, 8, .006)
    if kind != 'sedan':                                   # shark-fin aerial
        p = hit('T', -1.72 if kind == 'suv' else -.80, 0, -.004); fv = [bm.verts.new(p + Vector(q)) for q in ((.10, 0, 0), (-.07, .028, 0), (-.07, -.028, 0), (-.075, .006, .06), (-.075, -.006, .06), (-.04, 0, .058))]
        F = [bm.faces.new([fv[i] for i in q]) for q in ((0, 1, 3, 5), (0, 5, 4, 2), (1, 2, 4, 3), (3, 4, 5))]; bmesh.ops.recalc_face_normals(bm, faces=F)
        for q in F: q.material_index = 0; q.smooth = True
    out = bpy.data.meshes.new(name); bm.to_mesh(out); bm.free()
    for k in keys:
        mt = bpy.data.materials.get('car_' + k) or principled('car_' + k, CAR_MATS[k][0])[0]; out.materials.append(mt)
    out.set_sharp_from_angle(angle=math.radians(38)); ob.data = out
    # Boolean cuts leave slivers; take the paint's shading from the uncut hull so reflections stay smooth
    nr = [None] * len(out.loops); cn = out.corner_normals
    for pl in out.polygons:
        for li in pl.loop_indices:
            nr[li] = cn[li].vector.copy()
            if pl.material_index: continue
            q, _, fi, ds = hull.find_nearest(out.vertices[out.loops[li].vertex_index].co)
            if ds > .002: continue
            (a, na), (b, nb), (c, nc) = HV[fi]; ab, ac, ap = b - a, c - a, q - a; d0, d1, d2, d3, d4 = ab.dot(ab), ab.dot(ac), ac.dot(ac), ap.dot(ab), ap.dot(ac); den = d0 * d2 - d1 * d1
            if den < 1e-14: continue
            v, w = (d2 * d3 - d1 * d4) / den, (d0 * d4 - d1 * d3) / den; h = (na * (1 - v - w) + nb * v + nc * w).normalized()
            if h.dot(pl.normal) > .80: nr[li] = h
    out.normals_split_custom_set(nr); return ob


def wheel(bm, idx, x, sg, R, yo):
    """Tyre and rim are lathed around the axle; five double spokes."""
    rr = R * .73
    def lathe(prof, mat, seg=26):
        G = [[bm.verts.new((x + r * math.cos(a), sg * (yo + y), R + r * math.sin(a))) for a in [k / seg * 6.28318 for k in range(seg)]] for y, r in prof]; F = [bm.faces.new((A[k], A[(k + 1) % seg], B[(k + 1) % seg], B[k])) for A, B in zip(G, G[1:]) for k in range(seg)]
        bmesh.ops.recalc_face_normals(bm, faces=F)
        for f in F: f.material_index = idx[mat]; f.smooth = True
        return F
    lathe([(-.22, rr), (-.225, R * .93), (-.20, R * .995), (-.03, R * .995), (-.004, R * .95), (.006, R * .86), (-.004, rr + .008), (-.02, rr - .004)], 'tire'); lathe([(-.008, rr + .008), (-.006, rr - .012), (-.04, rr - .03), (-.20, rr - .035)], 'rim')
    def disc(y, r, mat):
        f = bm.faces.new([bm.verts.new((x + r * math.cos(a), sg * (yo + y), R + r * math.sin(a))) for a in [k / 24 * 6.28318 for k in range(24)]]); f.normal_update(); f.material_index = idx[mat]
        if f.normal.y * sg < 0: f.normal_flip()
    disc(-.13, rr - .03, 'trim'); disc(-.11, rr * .74, 'disc'); disc(-.012, rr * .17, 'trim')
    for i in range(5):
        for k in (-1, 1):
            a0 = i / 5 * 6.28318 + .31; ang = [(.12, a0 + k * .34, .055), (.93, a0 + k * .19, .035)]; P = []
            for r, a, w in ang: c, s = math.cos(a), math.sin(a); P += [(rr * r * c - s * w * .5, rr * r * s + c * w * .5), (rr * r * c + s * w * .5, rr * r * s - c * w * .5)]
            Q = [P[0], P[1], P[3], P[2]]; f0 = [bm.verts.new((x + q[0], sg * (yo - (.022 if j < 2 else .014)), R + q[1])) for j, q in enumerate(Q)]; f1 = [bm.verts.new((x + q[0], sg * (yo - .06), R + q[1])) for q in Q]
            F = [bm.faces.new(f0), bm.faces.new(f1[::-1])] + [bm.faces.new((f0[j], f1[j], f1[(j + 1) % 4], f0[(j + 1) % 4])) for j in range(4)]; bmesh.ops.recalc_face_normals(bm, faces=F)
            for f in F: f.material_index = idx['rim']
