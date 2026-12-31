"""Map layout: the single source of truth for terrain height, river, road and
object placement. Pure numpy. Blender axes: x east, y north, z up, metres.

To use real elevation data, replace `raw_height()` with an array sampled from
a DEM; river, road and building pads are carved on top of whatever it returns.
"""
import numpy as np

SIZE = 400.0          # terrain edge length
N = 401               # samples per edge (1 m grid)
PLAY = 150.0          # playable half extent
WATER = 0.0           # river surface height
RX0, YC = 10.0, -15.0 # bridge position
DECK_Z = 3.0
BRIDGE_HALF = 15.0
ROAD_HALF = 3.6
PADS = [  # x, y, radius, name
    (54.0, 62.0, 27.0, 'village'),
    (-34.0, -78.0, 25.0, 'depot'),
]
SEED = 11


def smooth(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


def perlin(x, y, seed):
    rng = np.random.default_rng(seed)
    perm = rng.permutation(256)
    ang = rng.random(256) * 2 * np.pi
    gx, gy = np.cos(ang), np.sin(ang)
    xi, yi = np.floor(x).astype(int), np.floor(y).astype(int)
    xf, yf = x - xi, y - yi
    u = xf**3 * (xf * (xf * 6 - 15) + 10)
    v = yf**3 * (yf * (yf * 6 - 15) + 10)

    def g(ix, iy, dx, dy):
        k = perm[(perm[ix & 255] + iy) & 255]
        return gx[k] * dx + gy[k] * dy
    a = g(xi, yi, xf, yf) * (1 - u) + g(xi + 1, yi, xf - 1, yf) * u
    b = g(xi, yi + 1, xf, yf - 1) * (1 - u) + g(xi + 1, yi + 1, xf - 1, yf - 1) * u
    return (a * (1 - v) + b * v) * 1.5


def fbm(x, y, seed, octaves=4):
    s, a, f = 0, 1.0, 1.0
    for o in range(octaves):
        s = s + a * perlin(x * f, y * f, seed + o * 17)
        a *= 0.5
        f *= 2.03
    return s


def river_y(x):
    u = np.asarray(x, float) - RX0
    return YC + 24 * (1 - np.cos(u / 46)) * np.tanh(u / 30) + 4 * (1 - np.cos(u / 17))


def road_x(y):
    d = np.asarray(y, float) - YC
    t = np.maximum(np.abs(d) - 24, 0)
    return RX0 + np.sign(d) * 22 * (1 - np.cos(t / 45))


def edge_norm(X, Y):
    """Rounded-square distance from the map centre."""
    return (np.abs(X)**5 + np.abs(Y)**5)**0.2


def _dist(f, a, b):
    e = 0.05
    s = (f(a + e) - f(a - e)) / (2 * e)
    return np.abs(b - f(a)) / np.sqrt(1 + s * s)


def river_dist(x, y): return _dist(river_y, x, y)
def road_dist(x, y): return _dist(road_x, y, x)
def river_half(x): return 7.5 + 1.5 * np.sin(np.asarray(x) / 30)


def river_bed(x):
    ford = np.exp(-((np.asarray(x) + 66) / 13.0)**2)   # shallow crossing in the west
    return -2.3 + 1.75 * ford


def raw_height(X, Y):
    h = 7 + 9 * fbm(X / 95, Y / 95, SEED, 2) + 3.5 * fbm(X / 34, Y / 34, SEED + 5, 3)
    h += 0.35 * fbm(X / 8, Y / 8, SEED + 9, 2)
    h += 17 * np.exp(-(((X + 78)**2 + (Y - 78)**2) / 34**2))     # lookout hill NW
    h += 12 * np.exp(-(((X - 98)**2 + (Y + 88)**2) / 32**2))     # hill SE
    # Terraced, rocky outcrop on the lookout hill
    m = np.exp(-(((X + 60)**2 + (Y - 62)**2) / 20**2))
    h += m * 5 * smooth((fbm(X / 14, Y / 14, SEED + 21, 2) + 0.05) * 5)
    edge = edge_norm(X, Y) + 9 * fbm(X / 40, Y / 40, SEED + 30, 2)
    h += 34 * smooth((edge - 122) / 78)
    return h


def build():
    ax = np.linspace(-SIZE / 2, SIZE / 2, N)
    X, Y = np.meshgrid(ax, ax)          # [row=y][col=x]
    h = raw_height(X, Y)
    dr, w = river_dist(X, Y), river_half(X)
    h = 1.7 + (h - 1.7) * smooth((dr - w) / 42)
    h = np.where(h < 1.3, 1.3 + 0.25 * np.tanh((h - 1.3) / 2), h)
    pads = []
    for px, py, pr, name in PADS:
        d = np.hypot(X - px, Y - py)
        z = float(max(3.0, np.mean(h[d < pr])))
        h = z + (h - z) * smooth((d - pr) / 16)
        pads.append(dict(x=px, y=py, r=pr, z=z, name=name))
    # Road: smooth longitudinal profile, level over the bridge
    ys = ax
    xs = road_x(ys)
    prof = sample(h, xs, ys)
    k = np.exp(-0.5 * (np.arange(-36, 37) / 12.0)**2); k /= k.sum()
    prof = np.convolve(np.pad(prof, 36, mode='edge'), k, 'valid')
    b = smooth((np.abs(ys - YC) - 19) / 34)
    prof = DECK_Z + (prof - DECK_Z) * b
    c = int(round(YC + SIZE / 2))
    for rng_ in (range(c + 1, N), range(c - 1, -1, -1)):     # cap the grade at 16 %
        for i in rng_:
            p = prof[i - 1 if i > c else i + 1]
            prof[i] = np.clip(prof[i], p - 0.16, p + 0.16)
    dd = road_dist(X, Y)
    pz = np.interp(Y, ys, prof)
    h = pz + (h - pz) * smooth((dd - 5.0) / 14)
    # River last, so the bridge spans open water
    bed = river_bed(X)
    h = np.where(dr < w + 3.5, bed + (h - bed) * smooth((dr - (w - 3.5)) / 7), h)
    return dict(ax=ax, X=X, Y=Y, h=h, pads=pads, road_y=ys, road_z=prof)


def sample(h, x, y):
    """Height using the same triangle split as the render mesh (diagonal i,j+1 - i+1,j)."""
    fx = np.clip((np.asarray(x) + SIZE / 2) / SIZE * (N - 1), 0, N - 1.0001)
    fy = np.clip((np.asarray(y) + SIZE / 2) / SIZE * (N - 1), 0, N - 1.0001)
    i, j = fx.astype(int), fy.astype(int)
    u, v = fx - i, fy - j
    a, b, c, d = h[j, i], h[j, i + 1], h[j + 1, i], h[j + 1, i + 1]
    return np.where(u + v <= 1, a + (b - a) * u + (c - a) * v,
                    d + (c - d) * (1 - u) + (b - d) * (1 - v))


def masks(L, res=None):
    X, Y, h = L['X'], L['Y'], L['h']
    if res:                                   # texel centres of a res x res texture
        a = (np.arange(res) + 0.5) / res * SIZE - SIZE / 2
        X, Y = np.meshgrid(a, a)
        gy0, gx0 = np.gradient(h, SIZE / (N - 1))
        gx, gy, h = sample(gx0, X, Y), sample(gy0, X, Y), sample(h, X, Y)
    else:
        gy, gx = np.gradient(h, SIZE / (N - 1))
    slope = np.hypot(gx, gy)
    dr, w = river_dist(X, Y), river_half(X)
    dd = road_dist(X, Y)
    forest = smooth((fbm(X / 48, Y / 48, SEED + 40, 3) + 0.12) * 3.2)
    forest = np.maximum(forest, smooth((edge_norm(X, Y) - 128) / 25))
    clear = np.ones_like(h)
    for p in L['pads']:
        clear *= smooth((np.hypot(X - p['x'], Y - p['y']) - p['r'] - 1) / 8)
    clear *= smooth((dd - 7) / 5) * smooth((dr - w - 4) / 6)
    forest = forest * clear * (1 - smooth((slope - 0.8) / 0.4))
    n = fbm(X / 6, Y / 6, SEED + 50, 3)
    rock = smooth((slope + n * 0.18 - 0.72) / 0.28)
    dirt = 1 - smooth((dr - w - 1.0 + n * 2.5) / 3.0)
    for p in L['pads']:
        d = np.hypot(X - p['x'], Y - p['y'])
        dirt = np.maximum(dirt, (1 - smooth((d - p['r'] * 0.72 + n * 7) / 7)) * 0.92)
        # track from the pad to the road
        rx = road_x(p['y'])
        on = (X > min(rx, p['x'])) & (X < max(rx, p['x']))
        dirt = np.maximum(dirt, np.where(on, 1 - smooth((np.abs(Y - p['y']) - 2.2 + n * 1.2) / 1.5), 0))
    dirt = np.maximum(dirt, 1 - smooth((dd - 4.0 + n * 0.8) / 1.3))
    return dict(forest=forest, rock=rock, dirt=dirt, slope=slope)


def scatter(L, M):
    """Tree, bush and rock placement. Returns lists of (x, y, z, scale, yaw, kind)."""
    rng = np.random.default_rng(SEED)
    h = L['h']

    def at(a, x, y):
        i = int(round((x + SIZE / 2))); j = int(round((y + SIZE / 2)))
        return a[min(max(j, 0), N - 1), min(max(i, 0), N - 1)]
    cell, grid = 4.0, {}

    def free(x, y, r):
        ci, cj = int(x // cell), int(y // cell)
        for a in range(-1, 2):
            for b in range(-1, 2):
                for q in grid.get((ci + a, cj + b), ()):
                    if (q[0] - x)**2 + (q[1] - y)**2 < r * r:
                        return False
        return True
    trees, rocks, bushes = [], [], []
    for _ in range(26000):
        x, y = rng.uniform(-196, 196, 2)
        f = at(M['forest'], x, y)
        outer = max(abs(x), abs(y)) > PLAY + 4
        lone = 0.012 if at(M['dirt'], x, y) < 0.05 and at(M['slope'], x, y) < 0.6 else 0
        if rng.random() > max(f * 0.8, lone) or road_dist(x, y) < 8 or \
           river_dist(x, y) < river_half(x) + 3 or any(np.hypot(x - p['x'], y - p['y']) < p['r'] for p in L['pads']):
            continue
        if not free(x, y, 3.9 if not outer else 3.95):
            continue
        z = float(sample(h, x, y))
        conifer = fbm(np.array(x / 60), np.array(y / 60), SEED + 60, 2) * 1.6 + (z - 9) / 14 + rng.normal() * 0.18
        kind = (0 if rng.random() < 0.6 else 1) if conifer > 0 else (2 if rng.random() < 0.6 else 3)
        grid.setdefault((int(x // cell), int(y // cell)), []).append((x, y))
        trees.append((x, y, z - 0.12, float(rng.uniform(0.78, 1.25)), float(rng.uniform(0, 6.283)), kind))
    for _ in range(9000):
        x, y = rng.uniform(-190, 190, 2)
        dr = river_dist(x, y) - river_half(x)
        bank = -1.5 < dr < 3
        p = 0.10 * at(M['rock'], x, y) + (0.10 if bank else 0) + 0.004 + 0.01 * at(M['forest'], x, y)
        if rng.random() > p or road_dist(x, y) < 6.5 or not free(x, y, 2.0) or \
           any(np.hypot(x - q['x'], y - q['y']) < q['r'] + 1 for q in L['pads']):
            continue
        s = float(np.exp(rng.normal(-0.35, 0.5)))
        s = min(s, 2.3)
        grid.setdefault((int(x // cell), int(y // cell)), []).append((x, y))
        rocks.append((x, y, float(sample(h, x, y)) - 0.18 * s, s, float(rng.uniform(0, 6.283)), int(rng.integers(3))))
    for _ in range(6000):
        x, y = rng.uniform(-165, 165, 2)
        f = at(M['forest'], x, y)
        if rng.random() > 0.05 + 0.25 * f * (1 - f) * 4 or road_dist(x, y) < 7 or \
           river_dist(x, y) < river_half(x) + 3 or not free(x, y, 1.8) or at(M['dirt'], x, y) > 0.2 or at(M['rock'], x, y) > 0.5:
            continue
        grid.setdefault((int(x // cell), int(y // cell)), []).append((x, y))
        bushes.append((x, y, float(sample(h, x, y)) - 0.1, float(rng.uniform(0.7, 1.4)), float(rng.uniform(0, 6.283)), 0))
    return trees, rocks, bushes


if __name__ == '__main__':
    L = build(); M = masks(L); t, r, b = scatter(L, M)
    h = L['h']
    print('h', h.min(), h.max(), 'trees', len(t), 'in play', sum(max(abs(a[0]), abs(a[1])) < 150 for a in t),
          'rocks', len(r), 'bushes', len(b), 'pads', L['pads'])
    print('steep>1.0 frac in play', (M['slope'][50:351, 50:351] > 1.0).mean(), 'forest', M['forest'].mean(),
          'kinds', np.bincount([a[5] for a in t]), 'road slope', np.abs(np.gradient(L['road_z'])).max())
