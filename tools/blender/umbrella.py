"""Umbrella gun modelled and textured in Blender -> public/assets/umbrella.glb, plus umbrella.blend to open by hand.
Usage: blender -b -P umbrella.py -- [draft] [preview]      draft: small, quick textures. preview: also renders the photo's view to work/.

Shapes are given in the "picture frame": pixels of the 928 x 1664 photo (umbrella-photo.webp), x right from the shaft, y DOWN from the top, z towards the viewer.
put() turns them into Blender metres: blade +Z, trigger +Y, photo side -X, origin where the hand holds it. In Three.js: blade +Y, trigger -Z.
From the photo: outlines, ribs, shaft rings, engraving. Assumed: real size, far side (near side repeated or mirrored), everything inside.
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *
from mathutils import Vector

PI = np.pi
UNIT, W, H, AXIS, TURN = .001, 928, 1664, 461, .35          # metres per pixel, photo size, x of the shaft, how far the gun is turned in the photo
FAR = H / 2 / np.tan(np.radians(20)); GRIP = (9, 1412)      # distance of a 40 degree camera in pixels, and the hand's place
PHOTO = os.path.join(HERE, 'umbrella-photo.webp'); GLOW = (.012, .885, .715)
T = 30                                                      # thickness of the gun

N = 16; STEP = 2 * PI / N; FIRST = .15 - TURN               # ribs
CANOPY = [[136, 8], [200, 38], [300, 87], [400, 134], [500, 181], [560, 209], [590, 226], [612, 244], [634, 271]]      # y, radius
LEAF = [[580, 212], [612, 230], [648, 252], [686, 277], [700, 286]]                                                    # line the rim blades hang along
SHAFT = [[560, 9], [640, 9], [641, 12], [667, 12], [668, 10.5], [671, 10.5]] + [p for i in range(5) for p in ([671.5 + i * 7.2, 13], [672.3 + i * 7.2, 13.6], [675.7 + i * 7.2, 13.6], [676.5 + i * 7.2, 13], [677 + i * 7.2, 11], [678.3 + i * 7.2, 11])] + [
    [708, 12.4], [709, 13], [723, 13], [724, 12.4], [725.5, 11.5], [726, 8.6], [789, 8.6], [790, 11], [791.5, 12], [811, 12], [813, 10], [815, 10], [815.6, 11.6], [816.4, 12], [818.6, 12], [819.4, 11.6], [820, 9.6], [850, 9.6], [850.6, 11], [851.6, 11.6], [854.4, 11.6], [855.4, 11], [856, 9.6],
    [891, 9.6], [891.6, 11], [892.6, 11.6], [895.4, 11.6], [896.4, 11], [897, 9.6], [972, 9.6], [973, 12.6], [975, 14], [979, 14], [981, 12.6], [982, 10], [1040, 10]]

# Gun outline and light strips as (y, x) in photo pixels on the near face
LEFT = [(1031, 436), (1231, 431.5), (1289, 457), (1379, 457.5), (1414, 443), (1612, 394), (1631, 390)]
RIGHT = [(1031, 484), (1225, 483.5), (1241, 486), (1279, 503), (1345, 502), (1379, 492), (1418, 493), (1529, 503), (1634, 514.4)]
GLOW_L = [(1031, 443), (1100, 441), (1231, 438), (1289, 463.5), (1381, 463.5), (1416, 450), (1604, 402), (1631, 395)]
GLOW_R = [(1031, 480.6), (1226, 480.4), (1242, 483), (1273, 497), (1290, 499)]
# In model x of the gun: where the face bends down towards its right edge, and by how much (y, x, drop)
BEND = [(1031, 17, 0), (1240, 19, 0), (1280, 28.5, 2.5), (1345, 28.5, 2.5), (1385, 19, 2.5), (1405, 18.2, 5), (1500, 27, 7), (1634, 39.5, 8)]
# Engraved fields, corners on the flattened photo (see carving())
WIN = (-80, 1020, 144, 624)
FIELDS = [[(-15, 1034), (8, 1034), (7, 1190), (5.6, 1221), (12, 1252.5), (28.3, 1277), (29.5, 1311), (28, 1345), (13.4, 1376), (-1, 1406), (4, 1383), (6.2, 1347), (5.5, 1299), (1.2, 1277), (-9.6, 1243), (-19.4, 1219), (-17.4, 1141)],
          [(-3.6, 1405), (1.4, 1420), (5, 1456), (11, 1517), (13.6, 1553), (18.6, 1612), (-53.3, 1614), (-62, 1599), (-48.4, 1553), (-31.4, 1495), (-19.3, 1446)]]

rng = np.random.default_rng(7)
lerp = lambda tab, y, k=1: np.interp(y, [p[0] for p in tab], [p[k] for p in tab])


def along(tab, y):
    """Value of a [position, value] list, smoothly joined."""
    t = np.array(tab, float); m = np.gradient(t[:, 1], t[:, 0]); y = np.asarray(y, float); i = np.clip(np.searchsorted(t[:, 0], y) - 1, 0, len(t) - 2)
    w = t[i + 1, 0] - t[i, 0]; u = (y - t[i, 0]) / w; a, b = t[i, 1], t[i + 1, 1]
    return a * (2 * u ** 3 - 3 * u ** 2 + 1) + b * (3 * u ** 2 - 2 * u ** 3) + w * m[i] * (u ** 3 - 2 * u ** 2 + u) + w * m[i + 1] * (u ** 3 - u ** 2)


def face(px, py, z=T / 2):
    """Photo point to model x, y on plane z of the turned gun (undoes turn and perspective)."""
    c, s = np.cos(TURN), np.sin(TURN); X = 0.
    for _ in range(5): f = FAR / (FAR - (z * c - X * s)); X = ((px - W / 2) / f + W / 2 - AXIS - z * s) / c
    return X, H / 2 + (py - H / 2) / f


def photo(X, Y, z=T / 2):
    c, s = np.cos(TURN), np.sin(TURN); f = FAR / (FAR - (z * c - X * s)); return (X * c + z * s + AXIS - W / 2) * f + W / 2, (Y - H / 2) * f + H / 2


flat = lambda tab: sorted([tuple(reversed(face(x, y))) for y, x in tab])
P = lambda x, y, z: np.stack(np.broadcast_arrays(np.asarray(x, float), y, z), -1)
put = lambda p: np.stack([-p[..., 2], -(p[..., 0] - GRIP[0]), GRIP[1] - p[..., 1]], -1) * UNIT
ring = lambda a, y, r: P(np.sin(a) * r, y, np.cos(a) * r)

parts = {}


def sheet(part, p, box, out, uv=None, wear=0., keep=None):
    """Surface through a (rows, cols, 3) grid. box: its place in the texture (u0, v0, u1, v1). out: outward direction (or the point set it points away from)."""
    r, c = p.shape[:2]; i, j = np.mgrid[:r - 1, :c - 1]; q = (i * c + j).ravel(); f = np.stack([q, q + 1, q + c + 1, q + c], -1); v = put(p).reshape(-1, 3)
    if keep is not None: f = f[keep.ravel()]
    n = np.cross(v[f[:, 2]] - v[f[:, 0]], v[f[:, 3]] - v[f[:, 1]]); o = np.asarray(out, float)
    d = v[f].mean(1) - put(np.broadcast_to(o, p.shape)).reshape(-1, 3)[f].mean(1) if o.ndim > 1 else np.broadcast_to(np.array([-o[2], -o[0], -o[1]]), n.shape)
    if (n * d).sum() < 0: f = f[:, ::-1]
    if uv is None: uv = np.stack(np.meshgrid(np.linspace(0, 1, c), np.linspace(0, 1, r)), -1)
    uv = uv.reshape(-1, 2) * (box[2] - box[0], box[3] - box[1]) + (box[0], box[1])
    o = mesh_obj(part, v, f, {'UVMap': uv[f.ravel()]}, None, None, True); a = o.data.attributes.new('wear', 'FLOAT', 'POINT'); a.data.foreach_set('value', np.broadcast_to(np.asarray(wear, np.float32), (r, c)).ravel().astype(np.float32))
    parts.setdefault(part, []).append(o); return o


def tube(part, pts, radii, sides, box, section=(1, 1), up=(0, 0, 1), wear=0., loop=False, shape=None):
    """Closed rod along points, each with its own radius. section: width across and along `up`; shape: outline (n, 2) instead of a circle."""
    p = np.array(pts, float); n = len(p); r = np.broadcast_to(np.asarray(radii, float), n)
    t = np.roll(p, -1, 0) - np.roll(p, 1, 0) if loop else np.gradient(p, axis=0); t /= np.linalg.norm(t, axis=1)[:, None]; u = np.broadcast_to(np.array(up, float), p.shape); u = u - (u * t).sum(1)[:, None] * t; u /= np.linalg.norm(u, axis=1)[:, None]; b = np.cross(t, u)
    if shape is None: a = np.linspace(0, 2 * PI, sides + 1); shape = np.stack([np.sin(a) * section[0], np.cos(a) * section[1]], -1)
    else: shape = np.concatenate([shape, shape[:1]])
    g = p[:, None] + (b[:, None] * shape[None, :, :1] + u[:, None] * shape[None, :, 1:]) * r[:, None, None]; mid = np.broadcast_to(p[:, None], g.shape)
    if loop: g, mid = np.concatenate([g, g[:1]]), np.concatenate([mid, mid[:1]])
    else: g = np.concatenate([mid[:1] + 0, g, mid[-1:] + 0]); mid = np.concatenate([mid[:1] + (p[0] - p[1]) * -.2, mid, mid[-1:] + (p[-1] - p[-2]) * -.2])
    return sheet(part, g, box, mid, wear=wear)


def lathe(part, prof, n, box):
    q = np.array(prof, float); a = np.linspace(0, 2 * PI, n + 1); return sheet(part, ring(a[None], q[:, :1], q[:, 1:]), box, ring(a[None] * 0, q[:, :1], q[:, 1:] * 0), np.stack(np.meshgrid(np.linspace(0, 1, n + 1), (q[:, 0] - q[0, 0]) / (q[-1, 0] - q[0, 0])), -1))


# ---------------------------------------------------------------- shapes
def column(i, v0, v1, pad=.0018): return (i / N + pad, v0, (i + 1) / N - pad, v1)


def umbrella():
    rib = lambda i: FIRST + i * STEP; hem = lambda u: 633 - 30 * (1 - np.abs(2 * u - 1) ** 2.3)
    sunk = lambda u, r: r * np.cos(STEP / 2) / np.cos((u - .5) * STEP) * (1 - .012 * np.sin(u * PI))
    place = lambda i, u, y, lift=0.: ring(rib(i) + u * STEP, y, sunk(u, along(CANOPY, y)) + lift)
    for i in range(N):
        u, v = np.meshgrid(np.linspace(0, 1, 11), np.linspace(0, 1, 26)); y = 190 + (hem(u) - 190) * v; uv = np.stack([u, 1 - v], -1)
        sheet('panels', place(i, u, y), column(i, .64, .996), ring(rib(i), y, 0 * y), uv, np.clip((v - .93) / .07, 0, 1) * .8 + (np.abs(u - .5) > .49) * .35)
        sheet('inside', place(i, u, y, -1.4), column(i, .42, .632), np.array([-np.sin(rib(i) + STEP / 2), 0, -np.cos(rib(i) + STEP / 2)]), uv)
        u = np.linspace(0, 1, 17); tube('hem', place(i, u, hem(u), -.6), 1.15, 6, (.52, .004, .75, .018), wear=.7)
        y = np.linspace(192, 636, 26); r = np.where(y > 594, 3.2 * (1 - (y - 594) / 43) + .2, 1.8 + 1.5 * np.clip((y - 138) / 250, 0, 1))
        tube('ribs', ring(np.full_like(y, rib(i)), y, along(CANOPY, y) + .8), r, 8, (.52, .094, .98, .114), section=(1, .85), up=(np.sin(rib(i)), 0, np.cos(rib(i))), wear=.25)
        y = np.linspace(215, 560, 9); tube('inner-ribs', ring(np.full_like(y, rib(i)), y, along(CANOPY, y) - 2.6), 1.9, 5, (.62, .0835, .98, .092))
        blade(i, rib(i) + rng.normal(0, .045), 0); blade(i, rib(i) + STEP * .5 + rng.normal(0, .06), 1)
        if i in (1, 7, 9, 15): ray(place, i)
    # Cap: pleats with a sharp fold on every rib and a turned-in lower rim
    a = np.linspace(0, 2 * PI, N * 6 + 1); fold = np.abs(((a - FIRST) / STEP % 1) * 2 - 1) ** 1.5; v = np.linspace(0, 1, 8)[:, None]; y = 136 + (68 - 6 * (1 - fold[None])) * v; r = along(CANOPY, y) + 2.6 + 1.8 * v - 2.4 * (1 - fold[None]) * v ** .7
    y = np.concatenate([y, y[-1:] + .8, y[-1:] + .2]); r = np.concatenate([r, r[-1:] - .8, r[-1:] - 4.4]); w = np.zeros_like(y); w[-4:-1] = .8; w[:, fold > .95] = np.maximum(w[:, fold > .95], .6)
    sheet('cap', ring(a[None], y, r), (.002, .36, .998, .412), ring(a[None] * 0, y, r * 0), wear=w)
    # Stretchers and their ring, up in the shade
    for i in range(0, N, 2): tube('struts', [ring(rib(i), *q) for q in ((598, 9), (584, 120), (572, 206))], [2.3, 2.3, 1.7], 6, (.52, .022, .75, .034))
    a = np.linspace(0, 2 * PI, 48, endpoint=False); tube('struts', ring(a, 590., 168.), 2.6, 6, (.52, .022, .75, .034), up=(0, 1, 0), loop=True); lathe('struts', [[588, 9], [589, 15], [592, 17], [604, 17], [607, 15], [608, 9]], 24, (.77, .004, .98, .034))
    # Spike: four hollow-ground sides
    steps = np.array([[2, .15], [40, 6.6], [80, 13.2], [106, 17.8], [112, 18.6], [116, 16.6], [131, 6.5]]); s = np.linspace(-1, 1, 5)
    for j in range(4):
        a0 = j * PI / 2 - TURN + .12; k = steps[:, 1:]; c, d = ring(a0, 0., 1.), ring(a0 + PI / 2, 0., 1.); t = (s + 1) / 2; b = (c[None] * (1 - t[:, None]) + d[None] * t[:, None])[None] * (k * (1 - .1 * (1 - s ** 2))[None])[..., None]; b[..., 1] = steps[:, :1]
        sheet('spike', b, (.62 + j * .09, .036, .706 + j * .09, .082), b * [0, 1, 0], wear=np.maximum((np.abs(s) > .9) * .9, (np.arange(7)[:, None] == 4) * .7))
    lathe('spike', [[127, 5], [129, 7.4], [131, 8.4], [132, 10.4], [133, 11], [135.5, 11], [137, 10], [139, 8]], 24, (.52, .036, .61, .05))
    q = np.array(SHAFT); lathe('shaft', SHAFT, 32, (.002, .004, .5, .112)); tube('inner-ribs', [(0, 186, 0), (0, 565, 0)], [5, 8], 10, (.52, .052, .61, .090))


def blade(i, a, inner):
    """Leaf-shaped blade under the rim: a thin ground lens with a crease, every one different."""
    size = rng.uniform(.86, 1.16) * (.86 if inner else 1); long, wide = 106 * size * rng.uniform(.95, 1.06), 33 * size; twist, tilt = rng.normal(0, .42), rng.normal(0, .10); y0 = 576 + rng.uniform(-3, 3) - (4 if inner else 0)
    s, v = np.meshgrid(np.linspace(-1, 1, 9), np.linspace(0, 1, 13)); w = wide * np.where(v < .38, .5 + .5 * np.sin(np.minimum(v / .38, 1) * PI / 2), np.cos(np.clip((v - .38) / .62, 0, 1) * PI / 2) ** 1.1) * (1 + .05 * np.sin(v * 9 + i))
    base = ring(a, y0 + long * v, along(LEAF, y0 + long * v) - (18 if inner else 6) - 13 * np.clip(1 - v / .42, 0, 1)); across, out = np.array([np.cos(a), 0, -np.sin(a)]), np.array([np.sin(a), 0, np.cos(a)]); tw = twist * np.clip(v * 2.2 - .25, 0, 1); ct, st = np.cos(tw), np.sin(tw)
    x = s * w + tilt * long * v; z = -np.abs(s) * w * .26 + 2.2 * np.sin(v * 3 + i); mid = base + across * (x * ct)[..., None] + out * (x * st + z * np.clip(v * 3, .3, 1))[..., None]; mid[..., 1] -= np.abs(s) * 3
    th = 1.5 * (1 - np.abs(s) ** 3) * (1 - v ** 6); w = (np.abs(s) > .8) * .9 + (v > .93) * .5; uv = np.stack([(s + 1) / 2, 1 - v], -1); b = (.235, .349) if not inner else (.118, .231); o = i / N
    for sg, u0 in ((1, 0), (-1, .5)): sheet('rim-blades', mid + (out * ct[..., None] - across * st[..., None]) * (sg * th)[..., None], (o + (u0 + .02) / N, b[0], o + (u0 + .48) / N, b[1]), sg * (out * np.cos(twist) - across * np.sin(twist)), uv, w)


def ray(place, i):
    y = np.linspace(424, 598, 15); v = (y - 424) / 174; w = np.clip(1.9 * np.minimum(1, v * 1.9 + .03), .05, 2) * np.where(v > .93, .7, 1) / (along(CANOPY, y) * STEP); s = np.array([-1, -.7, 0, .7, 1]); u = .5 + s[None] * w[:, None]
    sheet('canopy-lights', place(i, u, y[:, None], np.array([-.4, .8, 1.3, .8, -.4])[None]), (0, 0, 1, 1), ring(FIRST + (i + .5) * STEP, 0., 1.))
    a = FIRST + (i + .5) * STEP; e = place(i, .5, 594.), place(i, .5, 603.); tube('struts', [e[0] + (0, 0, 0), e[1], ring(a, 606., along(CANOPY, 603) - 3), ring(a, 641., along(CANOPY, 640) - 8)], [2.2, 2.8, 1.7, .9], 8, (.77, .004, .98, .034), wear=.4)


def gun():
    L, R, GL, GR = flat(LEFT), flat(RIGHT), flat(GLOW_L), flat(GLOW_R); ys = np.unique(np.concatenate([[p[0] for t in (L, R, GL, GR) for p in t], [p[0] for p in BEND], np.linspace(1040, 1615, 42)]).round(2)); y0 = L[0][0]; ys = ys[(ys >= y0 + 1.2) & (ys <= 1612)]; ys = ys[np.append(True, np.diff(ys) > 1.2)]
    ends = np.array([[y0, 1.6], [y0 + .5, .7]]); y = np.concatenate([ends[:, 0], ys, [1620, 1626]]); inset = np.concatenate([ends[:, 1], 0 * ys, [0, .8]])
    l, r, gl, gr, f, drop = lerp(L, y), lerp(R, y), lerp(GL, y), lerp(GR, y), lerp(BEND, y), lerp(BEND, y, 2); h = T / 2; on = lambda a, b: np.clip((y - a) / 5, 0, 1) * np.clip((b - y) / 5, 0, 1); dl, dr = 2.4 * on(1034, face(402, 1607)[1]), 1.6 * on(1034, face(497, 1276)[1]); gr = np.minimum(gr, r - 3.4)
    cols = [(l, 0 * y), (l, h - 3.2 + 0 * y), (l + .9, h - .9 + 0 * y), (l + 3.0, h + 0 * y)]; e = 0 * y + h
    for c, w, d in ((gl, 2.3, dl), (gr, 1.0, dr)):      # light channel between two raised beads
        k = d / d.max(); cols += [(c - w - 1.5, e), (c - w - .8, e + .7 * k), (c - w - .15, e + .1 * k), (c - w + .1, e - d), (c + w - .1, e - d), (c + w + .15, e + .1 * k), (c + w + .8, e + .7 * k), (c + w + 1.5, e)]
    n1 = 12; cols.insert(n1, None); cols[n1] = ((gl + 3.6) * .5 + (gr - 2.5) * .5, e)
    cols += [(np.clip(f, gr + 2.6, r - 1.6), e), (r - .5, e - drop - .5), (r, e - drop - 1.6), (r, 0 * y)]
    # The bend runs over the face where no channel is cut: sort by x, so the order holds everywhere
    X = np.stack([c[0] for c in cols], 1); Z = np.stack([np.broadcast_to(c[1], y.shape) for c in cols], 1); b = 13; flatrow = dr < .01
    for q in np.where(flatrow)[0]: a0, a1 = gl[q] + 3.6, min(max(f[q], gl[q] + 6), r[q] - 1.6); X[q, 12:22] = np.linspace(a0, a1, 10); Z[q, 12:22] = h
    X = np.maximum.accumulate(X, 1); X[:, 0:2] += inset[:, None]; X[:, 2:4] += inset[:, None] * .5; X[:, -2:] -= inset[:, None]; X = np.minimum(X, X[:, -1:]); Z = np.where(Z > 1, np.maximum(Z - inset[:, None], 1), Z)
    x01 = (X - l[:, None]) / (r - l)[:, None]; Y = y[:, None] + np.where(y > 1600, (y - 1600) / 26, 0)[:, None] * (6 * x01 - 7 * np.sin(np.clip(x01, 0, 1) * PI) + 4 * (1 - x01) * 0)      # hollow butt
    x, yy, w, hh = WIN; planar = np.stack([(X - x) / w, 1 - (Y - yy) / hh], -1); wear = np.zeros_like(X); wear[:, [2, 3, 5, 10, -3, -2]] = .8; long = 1 - (y - y0) / (y[-1] - y0)
    for sg, u0 in ((1, .004), (-1, .366)):
        p = P(X, Y, Z * sg); o = np.array([0, 0, sg]); sheet('gun', p[:, 1:-1], (u0, .004, u0 + .354, .996), o, planar[:, 1:-1], wear[:, 1:-1])
        for a, b2, u1, d in ((0, 2, .73, -1), (X.shape[1] - 2, X.shape[1], .80, 1)): s = np.stack([np.abs(Z[:, a:b2]) / T + .5 * (1 if sg > 0 else 0), np.broadcast_to(long[:, None], (len(y), 2))], -1); s[..., 0] = .5 + sg * np.abs(Z[:, a:b2]) / T; sheet('gun', p[:, a:b2], (u1, .004, u1 + .062, .996), np.array([d, 0, 0]), s)
        for q, name in ((0, 'top'), (-1, 'end')): mid = p[q].copy(); mid[:, 2] = 0; sheet('gun', np.stack([p[q], mid]), (.94, .30 if q else .34, .99, .33 if q else .37), np.array([0, 1 if q else -1, 0]))
        for c, w, d in ((lerp(GL, y), 2.3, dl), (gr, 1.0, dr)):
            k = np.where(d > .05)[0]; t = np.clip(d[k] / d.max(), .25, 1); s = np.array([-1, -.5, .5, 1]); sheet('gun-lights', P(c[k][:, None] + s[None] * (w * t)[:, None], Y[k, 5:6] if 0 else y[k][:, None], sg * (h - d[k][:, None] * .55 + np.array([-.5, .1, .1, -.5])[None])), (0, 0, 1, 1), o)
    # Trigger guard: slim rounded frame, drawn as one closed sweep
    m = lambda x, y: face(x, y, 5); (x0, y0), (x1, y1) = m(403.5, 1292), m(463, 1354.5); path = []
    for cx, cy, a0, rd in ((x1 - 4, y0 + 4, 0, 4), (x1 - 4, y1 - 4, 1, 4), (x0 + 11, y1 - 11, 2, 11), (x0 + 9, y0 + 9, 3, 9)): t = (a0 - 1 + np.linspace(0, 1, 7)) * PI / 2; path += list(P(cx + np.cos(t) * rd, cy + np.sin(t) * rd, 0 * t))
    sq = np.array([(-1, -.72), (-1, .72), (-.8, .93), (.0, 1), (.8, .93), (1, .72), (1, -.72), (.8, -.93), (0, -1), (-.8, -.93)]); tube('gun-parts', path, 1, 0, (.872, .004, .93, .5), shape=sq * (3.1, 6.5), loop=True, wear=.45)
    a, b, c = (np.array([*m(*q), 0]) for q in ((456, 1311), (450, 1357), (415, 1330))); t = np.linspace(0, 1, 16)[:, None]; tube('gun-parts', a * (1 - t) ** 2 + 2 * b * t * (1 - t) + c * t ** 2, (3.8 * (1 - t[:, 0]) ** .8 + .6), 10, (.94, .004, .99, .15), section=(.8, 1.5), wear=.6)
    # Lip in front of the guard, butt plate, barrel band and the thin rod beside the barrel
    (x0, y0), (x1, y1) = m(423, 1229), m(441, 1231); tube('gun-parts', [(x0, y0, 0), (x0 + 1, y0, 0), (x1, y1, 0)], [.8, 1, 1], 0, (.94, .16, .99, .2), shape=sq * (2.1, 16), wear=.6)
    k = np.linspace(0, 1, 15); xb = lerp(L, 1626) - 1 + (lerp(R, 1626) - lerp(L, 1626) + 2.4) * k; yb = 1626 + 6 * k - 7 * np.sin(k * PI); tube('gun-parts', P(xb, yb + .6, 0 * k), 1, 0, (.94, .21, .99, .29), shape=sq * (1.9, T / 2 + .8), wear=.3)
    tube('gun-parts', [(17, 981, 0), (17, 1036, 0)], 3.6, 14, (.94, .40, .99, .5)); tube('gun-parts', [(6, 976.5, 0), (13, 976.5, 0), (15.6, 977.6, 0), (17, 980, 0), (17, 984, 0)], [4.2, 4.3, 4.3, 4.3, 4.1], 12, (.94, .52, .99, .6), wear=.4)


# ---------------------------------------------------------------- engraving, taken from the photo
def carving(res=5):
    """The photo's engraving, flattened on the gun's side and turned into heights: lit ridges are high, grooves low. Returns an image over WIN."""
    i = bpy.data.images.load(PHOTO); a = np.empty(W * H * 4, np.float32); i.pixels.foreach_get(a); lum = a.reshape(H, W, 4)[::-1, :, :3].mean(2); bpy.data.images.remove(i); x0, y0, w, h = WIN
    def blur(a, s):
        n = int(s * 3) + 1; k = np.exp(-.5 * (np.arange(-n, n + 1) / s) ** 2); k /= k.sum()
        for ax in (0, 1): a = np.apply_along_axis(lambda v: np.convolve(np.pad(v, n, 'edge'), k, 'valid'), ax, a)
        return a
    X, Y = np.meshgrid(x0 + (np.arange(w * res) + .5) / res, y0 + (np.arange(h * res) + .5) / res); px, py = photo(X, Y); ix, iy = np.floor(px - .5).astype(int), np.floor(py - .5).astype(int); fx, fy = px - .5 - ix, py - .5 - iy
    c = lambda t: (-.5 * t + t * t - .5 * t ** 3, 1 - 2.5 * t * t + 1.5 * t ** 3, .5 * t + 2 * t * t - 1.5 * t ** 3, -.5 * t * t + .5 * t ** 3); g = sum(q * r * lum[iy + j - 1, ix + k - 1] for j, q in enumerate(c(fy)) for k, r in enumerate(c(fx)))
    g = blur(g, .55 * res); d = g - blur(g, 3.2 * res); d /= np.sqrt(blur(d * d, 9 * res)) + .012; high = .5 + .5 * np.tanh(d * .9); mask = np.zeros(X.shape)
    for F in FIELDS:
        inside = np.zeros(X.shape, bool)
        for (ax, ay), (bx, by) in zip(F, F[1:] + F[:1]):
            if ay != by: inside ^= ((ay > Y) != (by > Y)) & (X < (bx - ax) * (Y - ay) / (by - ay) + ax)
        mask = np.maximum(mask, inside)
    mask = np.clip(blur(mask, .5 * res), 0, 1); out = np.ones((*X.shape, 4), np.float32); out[..., 0] = .72 + (high * .9 - .72) * mask; out[..., 1] = mask; out[..., 2] = 0      # red: height, green: inside a field
    n = bpy.data.images.new('carving', w * res, h * res, float_buffer=True, is_data=True); n.pixels.foreach_set(out[::-1].ravel()); n.pack(); return n


# ---------------------------------------------------------------- steel, as shader nodes that are then baked
class Steel:
    """Worn steel. dark, mid, light: colours. patch: how much worn metal shows. fine: thread on the shaft. deep: ambient shade reaches this far (metres)."""
    def __init__(s, name, dark, mid, light, rough, patch=.5, thread=0, carve=None, deep=.03, edge=1., metal=.85, fleck=.45):
        spots = fleck
        m = s.mat = bpy.data.materials.new('bake-' + name); m.use_nodes = True; t = s.t = m.node_tree; t.nodes.clear(); s.out = t.nodes.new('ShaderNodeOutputMaterial'); s.metal = metal; new, link = t.nodes.new, t.links.new
        def node(kind, **inputs):
            n = new('ShaderNode' + kind)
            for k, v in inputs.items():
                q = n.inputs[k.replace('_', ' ')]
                if hasattr(v, 'is_output'): link(v, q)
                else: q.default_value = v
            return n
        def math(op, a, b=0., c=None):
            n = new('ShaderNodeMath'); n.operation = op
            for k, v in enumerate((a, b) if c is None else (a, b, c)):
                if hasattr(v, 'is_output'): link(v, n.inputs[k])
                else: n.inputs[k].default_value = v
            return n.outputs[0]
        def step(v, a, b, lo=0., hi=1.): n = node('MapRange', Value=v, From_Min=a, From_Max=b, To_Min=lo, To_Max=hi); n.interpolation_type = 'SMOOTHSTEP'; return n.outputs['Result']
        def mix(f, a, b, kind='MIX'):
            n = new('ShaderNodeMix'); n.data_type = 'RGBA'; n.blend_type = kind
            for q, v in ((n.inputs[0], f), (n.inputs[6], a), (n.inputs[7], b)):
                if hasattr(v, 'is_output'): link(v, q)
                else: q.default_value = v if not isinstance(v, tuple) else (*v, 1)
            return n.outputs[2]
        at = new('ShaderNodeTexCoord').outputs['Object']; noise = lambda scale, detail, rough=.6, vec=at, warp=0.: node('TexNoise', Vector=vec, Scale=scale, Detail=detail, Roughness=rough, Distortion=warp).outputs[0]
        stretch = node('Mapping', Vector=at, Scale=(1, 1, .12)).outputs[0]
        cloud, patches, speck, grain, scratch = noise(9, 3), noise(26, 9, .72, warp=.4), noise(150, 6, .7), noise(700, 3), noise(420, 4, .75, stretch)
        worn = math('MULTIPLY', step(patches, .60 - .2 * patch, .72 - .2 * patch), step(cloud, .34, .62)); fl = math('MULTIPLY', step(speck, .52, .62), step(patches, .42, .60)); line = math('MULTIPLY', step(scratch, .63, .70), step(cloud, .3, .7)); pit = step(speck, .40, .31)
        wear = node('Attribute'); wear.attribute_name = 'wear'; wear = wear.outputs['Fac']; geo = new('ShaderNodeNewGeometry'); bev = node('Bevel', Radius=.0016); bev.samples = 8; dot = new('ShaderNodeVectorMath'); dot.operation = 'DOT_PRODUCT'; link(bev.outputs[0], dot.inputs[0]); link(geo.outputs['Normal'], dot.inputs[1])
        rim = math('MULTIPLY', math('MAXIMUM', step(dot.outputs['Value'], .995, .90), math('MULTIPLY', wear, .8)), step(math('ADD', speck, math('MULTIPLY', patches, .5)), .60, .84, .25, 1.)); rim = math('MULTIPLY', rim, edge)
        col = mix(math('MULTIPLY', worn, .8), dark, mid); col = mix(math('MULTIPLY', fl, spots), col, light); col = mix(math('MULTIPLY', line, .35), col, light); col = mix(math('MULTIPLY', pit, .55), col, tuple(c * .35 for c in dark))
        high = math('ADD', math('MULTIPLY', speck, .22), math('MULTIPLY', grain, .06)); high = math('SUBTRACT', high, math('MULTIPLY', pit, .10)); size = .0006
        if carve:
            sep = new('ShaderNodeSeparateXYZ'); link(at, sep.inputs[0]); x0, y0, w, h = WIN; uv = new('ShaderNodeCombineXYZ'); link(math('DIVIDE', math('SUBTRACT', math('MULTIPLY', sep.outputs[1], -1 / UNIT), x0 - GRIP[0]), w), uv.inputs[0]); link(math('DIVIDE', math('ADD', math('MULTIPLY', sep.outputs[2], 1 / UNIT), y0 + h - GRIP[1]), h), uv.inputs[1])
            im = node('TexImage', Vector=uv.outputs[0]); im.image = carve; im.extension = 'EXTEND'; rgb = new('ShaderNodeSeparateColor'); link(im.outputs[0], rgb.inputs[0]); up, field = rgb.outputs[0], rgb.outputs[1]
            ink = mix(step(up, .10, .80), (.050, .058, .060), (.62, .66, .66)); ink = mix(.3, ink, col, 'MULTIPLY'); col = mix(math('MULTIPLY', field, .85), col, ink); high = math('ADD', high, math('MULTIPLY', up, 2.0))
        if thread: wave = node('TexWave', Vector=at, Scale=thread); wave.bands_direction = 'Z'; high = math('ADD', high, math('MULTIPLY', wave.outputs[1], .5)); col = mix(math('MULTIPLY', step(wave.outputs[1], .45, .05), .45), col, dark)
        col = mix(rim, col, light); ao = node('AmbientOcclusion', Distance=deep); ao.samples = 12; shade = step(ao.outputs['AO'], 0., .85, .16, 1.); s.color = mix(1., col, node('CombineColor', Red=shade, Green=shade, Blue=shade).outputs[0], 'MULTIPLY')
        ru = math('SUBTRACT', math('ADD', rough, math('MULTIPLY', math('SUBTRACT', patches, .5), .55)), math('MULTIPLY', math('MAXIMUM', rim, worn), .10)); ru = math('ADD', ru, math('MULTIPLY', pit, .2)); ru = math('ADD', ru, math('MULTIPLY', math('SUBTRACT', 1., shade), .2)); s.rough = math('MINIMUM', math('MAXIMUM', ru, .18), .95)
        bump = node('Bump', Height=high, Distance=size, Strength=1.); s.emit = new('ShaderNodeEmission'); s.bsdf = node('BsdfPrincipled', Normal=bump.outputs[0]); s.white = node('BsdfDiffuse', Color=(1, 1, 1, 1)); s.target = new('ShaderNodeTexImage')

    def pass_(s, kind, image):
        link = s.t.links.new; s.target.image = image; s.t.nodes.active = s.target; shader = s.emit
        if kind == 'color': link(s.color, s.emit.inputs[0])
        elif kind == 'mr': c = s.t.nodes.new('ShaderNodeCombineColor'); c.inputs[0].default_value = 1; link(s.rough, c.inputs[1]); c.inputs[2].default_value = s.metal; link(c.outputs[0], s.emit.inputs[0])
        elif kind == 'normal': shader = s.bsdf
        else: shader = s.white
        link(shader.outputs[0], s.out.inputs[0])


def bake(objects, styles, name, sizes, lights):
    s = bpy.context.scene; s.render.bake.margin = 6; made = {}
    for kind, (size, samples) in sizes.items():
        i = made[kind] = bpy.data.images.new(f'{name}-{kind}', size, size, is_data=kind in ('mr', 'normal')); s.cycles.samples = samples
        for st in styles: st.pass_(kind, i)
        lights.use_fake_user = True; bpy.ops.object.select_all(action='DESELECT')
        for o in objects: o.select_set(True)
        bpy.context.view_layer.objects.active = objects[0]
        if kind == 'glow': bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT'})
        else: bpy.ops.object.bake(type='NORMAL' if kind == 'normal' else 'EMIT')
        if kind == 'glow':      # soft light of the strips on the steel around them, tinted
            a = np.empty(size * size * 4, np.float32); i.pixels.foreach_get(a); a = a.reshape(size, size, 4); g = a[..., :3].mean(2)
            for _ in range(2): g = (g * 2 + sum(np.roll(g, d, ax) for d, ax in ((1, 0), (-1, 0), (1, 1), (-1, 1)))) / 6
            g = np.clip(g, 0, 1); a[..., :3] = g[..., None] * np.array(GLOW); a[..., 3] = 1; i.pixels.foreach_set(a.ravel())
        i.pack(); print('baked', name, kind, size, flush=True)
    return made


def final(name, im):
    """The material that is exported: baked pictures only."""
    m, b = principled(name); nt = m.node_tree; tex = {}; b.inputs['Specular IOR Level'].default_value = .5; m.use_backface_culling = True
    for k, i in im.items(): tex[k] = nt.nodes.new('ShaderNodeTexImage'); tex[k].image = i
    link = nt.links.new; link(tex['color'].outputs[0], b.inputs['Base Color']); sp = nt.nodes.new('ShaderNodeSeparateColor'); link(tex['mr'].outputs[0], sp.inputs[0]); link(sp.outputs[1], b.inputs['Roughness']); link(sp.outputs[2], b.inputs['Metallic']); n = nt.nodes.new('ShaderNodeNormalMap'); link(tex['normal'].outputs[0], n.inputs['Color']); link(n.outputs[0], b.inputs['Normal'])
    link(tex['glow'].outputs[0], b.inputs['Emission Color']); b.inputs['Emission Strength'].default_value = 1; return m


def assemble():
    objs = {}
    for name, list_ in parts.items():
        bpy.ops.object.select_all(action='DESELECT')
        for o in list_: o.select_set(True)
        bpy.context.view_layer.objects.active = list_[0]
        if len(list_) > 1: bpy.ops.object.join()
        o = objs[name] = bpy.context.view_layer.objects.active; o.name = o.data.name = name; bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.remove_doubles(threshold=2e-5); bpy.ops.mesh.dissolve_degenerate(threshold=1e-6); bpy.ops.object.mode_set(mode='OBJECT')
        o.data.polygons.foreach_set('use_smooth', np.ones(len(o.data.polygons), bool)); o.data.set_sharp_from_angle(angle=np.radians(24 if name in ('spike', 'rim-blades', 'cap') else 38))
    return objs


def cam40():
    """The photo's camera: 40 degrees high, the gun turned .35."""
    c = bpy.data.cameras.new('photo'); c.sensor_fit = 'VERTICAL'; c.angle = np.radians(40); o = bpy.data.objects.new('photo', c); bpy.context.scene.collection.objects.link(o); bpy.context.scene.camera = o; k, q = np.cos(TURN), np.sin(TURN); sx = W / 2 - AXIS
    eye = P(sx * k - FAR * q, H / 2, sx * q + FAR * k); aim = P(sx * k, H / 2, sx * q); e, a = Vector(put(eye)), Vector(put(aim)); o.location = e; o.rotation_euler = (a - e).to_track_quat('-Z', 'Y').to_euler(); return o


def build(draft):
    umbrella(); gun(); objs = assemble(); steel = {
        'canopy': Steel('canopy', (.062, .082, .104), (.140, .180, .215), (.38, .44, .48), .46, .50, metal=.75, fleck=.28), 'inside': Steel('inside', (.016, .022, .031), (.040, .055, .072), (.13, .17, .20), .62, .4, deep=.06, metal=.7, fleck=.25), 'blade': Steel('blade', (.085, .105, .120), (.26, .30, .32), (.66, .70, .71), .42, .62, deep=.05, metal=.5, fleck=.45),
        'bright': Steel('bright', (.13, .17, .21), (.27, .33, .38), (.68, .74, .78), .36, .5, metal=.7), 'dark': Steel('dark', (.022, .030, .040), (.06, .08, .10), (.24, .29, .33), .48, .4, metal=.8), 'spike': Steel('spike', (.10, .15, .20), (.22, .30, .37), (.68, .76, .82), .32, .5), 'shaft': Steel('shaft', (.15, .20, .24), (.33, .40, .46), (.72, .78, .82), .30, .5, thread=130),
        'gun': Steel('gun', (.205, .225, .222), (.30, .325, .320), (.68, .72, .72), .44, .5, carve=carving(), deep=.02, metal=.5, fleck=.3), 'parts': Steel('parts', (.19, .22, .24), (.31, .35, .37), (.70, .75, .77), .36, .5, metal=.6, fleck=.3)}
    wears = {'panels': 'canopy', 'cap': 'canopy', 'inside': 'inside', 'inner-ribs': 'dark', 'struts': 'dark', 'ribs': 'bright', 'hem': 'bright', 'rim-blades': 'blade', 'spike': 'spike', 'shaft': 'shaft', 'gun': 'gun', 'gun-parts': 'parts'}
    lm = bpy.data.materials.new('light'); lm.use_nodes = True; lm.node_tree.nodes.clear(); e = lm.node_tree.nodes.new('ShaderNodeEmission'); o = lm.node_tree.nodes.new('ShaderNodeOutputMaterial'); lm.node_tree.links.new(e.outputs[0], o.inputs[0]); e.inputs[0].default_value = (1, 1, 1, 1); e.inputs[1].default_value = 1.1
    for n, ob in objs.items(): ob.data.materials.clear(); ob.data.materials.append(lm if n.endswith('lights') else steel[wears[n]].mat)
    flat_world((0, 0, 0), 0); k = 4 if draft else 1; q = 4 if draft else 8; sets = {'umbrella': [n for n in objs if n in wears and not n.startswith('gun')], 'gun': ['gun', 'gun-parts']}
    for name, names in sets.items():
        used = [steel[t] for t in dict.fromkeys(wears[n] for n in names)]; im = bake([objs[n] for n in names], used, name, {'color': (2048 // k, q), 'mr': (1024 // k, q // 2), 'normal': (2048 // k, q), 'glow': (512 // (k // 2 or 1), 24 if draft else 96)}, lm); m = final(name + '-steel', im)
        for n in names: objs[n].data.materials.clear(); objs[n].data.materials.append(m)
    e.inputs[0].default_value = (*GLOW, 1); e.inputs[1].default_value = 1
    for n, ob in objs.items():
        if 'wear' in ob.data.attributes: ob.data.attributes.remove(ob.data.attributes['wear'])
        if n in ('panels', 'inside', 'cap', 'ribs', 'inner-ribs', 'hem'): ob['dense'] = True      # the arsenal leaves these out of its wire picture
    for n, x, y in (('blade_base', 0, 690), ('blade_tip', 0, 2), ('blade_belly', -262, 640)): o = bpy.data.objects.new(n, None); o.location = put(P(x, y, 0)).tolist(); o.empty_display_size = .02; bpy.context.scene.collection.objects.link(o)
    for m in list(bpy.data.materials):
        if m.name.startswith('bake-'): bpy.data.materials.remove(m)
    return objs


if __name__ == '__main__':
    s = reset(16); s.cycles.max_bounces = 1; draft = 'draft' in args(); objs = build(draft); bpy.ops.object.select_all(action='SELECT'); path = os.path.join(OUT, 'umbrella.glb')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_yup=True, export_animations=False, export_normals=True, export_texcoords=True, export_extras=True, export_image_format='WEBP', export_image_quality=88)
    print('glb umbrella', os.path.getsize(path) // 1024, 'KB tris', sum(len(p.vertices) - 2 for o in objs.values() for p in o.data.polygons))
    cam40(); s.render.resolution_x, s.render.resolution_y = W, H; s.cycles.max_bounces = 6; bg = flat_world(); nt = s.world.node_tree; e = nt.nodes.new('ShaderNodeTexEnvironment'); e.image = load_tex('sky'); nt.links.new(e.outputs['Color'], bg.inputs['Color'])
    bpy.context.preferences.filepaths.save_version = 0
    if not draft: bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, 'umbrella.blend'), compress=True)
    if 'preview' in args(): s.cycles.samples = 48; s.view_settings.view_transform = 'AgX'; s.render.image_settings.file_format = 'PNG'; s.render.filepath = os.path.join(WORK, 'umbrella_photo.png'); bpy.ops.render.render(write_still=True)
