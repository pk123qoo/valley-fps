"""Factory-resolution vehicles for the game: every original triangle is kept, nothing is simplified.

Reads NVIDIA SimReady models through nvidia-simready-3d's library.py, splits scooter and bicycle into moving parts,
and joins UDIM tiles into one image per kind at their original size.
Usage: python vehicles.py <nvidia-simready-3d/scripts> <out folder> <model> [preview]
Writes <model>.glb (uncompressed), parts-<model>.json (pivots) and <image>.rgba/.json for the KTX2 encoder.
"""
import json, os, struct, sys
import numpy as np
sys.path.insert(0, sys.argv[1])
import library as lib
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

OUT, NAME = sys.argv[2], sys.argv[3]
os.makedirs(OUT, exist_ok=True)
P, M = lib.read(NAME)
ride = 'scooter' if 'scooter' in NAME else 'bicycle' if 'bicycle' in NAME and 'damaged' not in NAME else None


# ---- pieces ----
def pieces():
    v = np.concatenate([p['v'] for p in P]); o = np.cumsum([0] + [len(p['v']) for p in P])
    t = np.concatenate([p['t'] + k for p, k in zip(P, o)])
    _, w = np.unique(np.round(v / 2e-5).astype(np.int64), axis=0, return_inverse=True); w = w.ravel(); a = w[t]; n = w.max() + 1
    e = np.r_[a[:, :2], a[:, 1:]]; _, c = connected_components(coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), (n, n)), directed=False)
    c = np.unique(c[a[:, 0]], return_inverse=True)[1].ravel(); return v, t, c


def boxes(v, t, c):
    q = v[t]; k = c.max() + 1; lo = np.full((k, 3), 9.); hi = -lo; np.minimum.at(lo, c, q.min(1)); np.maximum.at(hi, c, q.max(1)); return lo, hi


def turn(p, about, axis, a):
    q = p - about; return about + q * np.cos(a) + np.cross(axis, q) * np.sin(a) + np.outer(q @ axis, axis) * (1 - np.cos(a))


v, t, c = pieces(); group = np.zeros(len(t), int); names = ['body']; info = {}
if ride:
    lo, hi = boxes(v, t, c); n = np.bincount(c); mid, ext = (lo + hi) / 2, hi - lo
    tyres = [i for i in np.argsort(-n)[:12] if .3 < ext[i, 1] < .7 and abs(ext[i, 0] - ext[i, 1]) < .09 and lo[i, 1] < .01]
    front, rear = max(tyres, key=lambda i: mid[i, 0]), min(tyres, key=lambda i: mid[i, 0]); R = ext[rear, 1] / 2
    # The factory pose has the bars turned: wheel axle direction gives both the head angle and how far
    q = v[t[c == front]].reshape(-1, 3); m = (lo[front] + hi[front]) / 2; ax = np.linalg.eigh(np.cov((q - q.mean(0)).T))[1][:, 0]; ax *= np.sign(ax[2])
    turned = np.arctan2(np.hypot(ax[0], ax[1]) * np.sign(ax[0]), ax[2]); rake = np.arctan2(ax[1], ax[0]) if ax[0] > 0 else np.arctan2(-ax[1], -ax[0])
    axis = np.array((-np.sin(rake), np.cos(rake), 0)); u = np.array((np.cos(rake), np.sin(rake), 0)); pivot = u * (m @ u + m[2] / np.tan(turned)) + axis * (m @ axis)
    print(NAME, 'wheel radius', R.round(3), 'head angle', np.degrees(rake).round(1), 'turned', np.degrees(turned).round(1), 'pivot', pivot.round(3))
    s = turn(v, pivot, axis, -turned); lo2, hi2 = boxes(s, t, c); mid2 = (lo2 + hi2) / 2; F, B = mid2[front], mid[rear]
    ahead = (mid - pivot) @ u; along = (mid - pivot) @ axis

    def wheel(mid, lo, hi, C, w):
        r = np.hypot(mid[:, 0] - C[0], mid[:, 1] - C[1]); far = np.maximum(abs(lo[:, 0] - C[0]), abs(hi[:, 0] - C[0])); zc = abs(mid[:, 2] - C[2])
        round_ = (r < .012) & (abs((hi - lo)[:, 0] - (hi - lo)[:, 1]) < .02)
        return (far < R + .01) & (hi[:, 1] < 2 * R + .01) & (r < R) & (round_ | (ride == 'scooter') & (r < .075) & ((hi - lo).max(1) < .03) | (r < .22) & (abs(lo[:, 2] - C[2]) < w) & (abs(hi[:, 2] - C[2]) < w) & (ride == 'bicycle') | (r > .22) & (zc < .009) & (ride == 'bicycle'))
    g = np.zeros(len(n), int); names = ['body', 'steer', 'front', 'rear']
    if ride == 'scooter':      # bars and headlamp on top; fork, mudguard and wheel below. Shield, horn and rack are symmetric and stay
        even = abs(lo[:, 2] + hi[:, 2]) < .004
        g[(mid[:, 1] > .76) & (mid[:, 0] > .08)] = 1; g[(mid[:, 0] > .43) & (hi[:, 1] < .515) & ~even & (ahead > -.05)] = 1; g[(mid[:, 1] < .515) & (lo[:, 0] > .47) & (hi[:, 1] < .5)] = 1
    else:
        g[(ahead > -.055) & (n < 15000) & (mid[:, 0] > .24)] = 1
    g[wheel(mid2, lo2, hi2, F, .05) & (g == 1)] = 2; g[front] = 2; g[wheel(mid, lo, hi, B, .036) & (g == 0)] = 3; g[rear] = 3
    info = dict(radius=float(R), axis=axis.tolist(), pivot=pivot.tolist(), turned=float(turned), front=F.tolist(), rear=B.tolist())
    if ride == 'bicycle':
        names += ['crank', 'pedalL', 'pedalR']; ped = [i for i in range(len(n)) if n[i] == 3339]; L_, R_ = sorted(ped, key=lambda i: mid[i, 2]); C = (mid[L_] + mid[R_]) / 2; C[2] = 0
        r = np.hypot(mid[:, 0] - C[0], mid[:, 1] - C[1]); free = g == 0; ch = free & (r < .012) & (abs(ext[:, 0] - ext[:, 1]) < .03) & (n < 20000); arm = free & (np.hypot(*(np.maximum(abs(lo - C), abs(hi - C))[:, :2]).T) < .27) & (r < .14) & (abs(mid[:, 2]) > .05) & (abs(mid[:, 2]) < .078)
        g[ch | arm] = 4; g[free & (n == 10133)] = 4
        for k, i in ((5, L_), (6, R_)): g[free & (np.hypot(mid[:, 0] - mid[i, 0], mid[:, 1] - mid[i, 1]) < .06) & (mid[:, 2] * np.sign(mid[i, 2]) > .077)] = k
        info |= dict(crank=C.tolist(), pedalL=mid[L_].tolist(), pedalR=mid[R_].tolist())
    grips = [i for i in range(len(n)) if (n[i] == 6858 if ride == 'bicycle' else False)]
    info['grips'] = [mid2[i].tolist() for i in sorted(grips, key=lambda i: mid2[i, 2])] or [[.284, .871, -.255], [.284, .871, .255]]; group = g[c]
    print({k: int((group == i).sum()) for i, k in enumerate(names)}, info)
    if ride == 'scooter':
        k = (g == 1) & (abs(mid2[:, 2]) > .22) & (n > 200)
        for i in np.where(k)[0]: print('  bar piece', n[i], lo2[i].round(3), hi2[i].round(3))

if 'preview' in sys.argv:
    import cv2
    col = np.array([(150, 150, 150), (60, 60, 255), (0, 200, 0), (255, 120, 0), (0, 200, 255), (255, 0, 255), (255, 255, 0)]); q = v[t].mean(1); S = 560; ims = []
    for a, b, d, sg in ((0, 1, 2, 1), (0, 2, 1, 1), (2, 1, 0, 1)):
        for only in (None, 1):
            k = np.argsort(q[:, d] * sg); k = k if only is None else k[group[k] > 0]; im = np.full((S, S, 3), 255, np.uint8); x = ((q[k, a] / 1.8 + .5) * S).astype(int); y = ((.95 if b == 1 else .5) * S + (-1 if b == 1 else 1) * q[k, b] / 1.8 * S).astype(int); sh = .55 + .45 * (q[k, d] - q[:, d].min()) / np.ptp(q[:, d])
            for dx in (0, 1): im[np.clip(y, 0, S - 1), np.clip(x + dx, 0, S - 1)] = col[group[k]] * sh[:, None]
            ims.append(im)
    cv2.imwrite(os.path.join(OUT, NAME + '.png'), np.vstack([np.hstack(ims[::2]), np.hstack(ims[1::2])])); sys.exit()


# ---- images: one set per material family, UDIM tiles side by side ----
import cv2
sets, place = {}, {}
for p in P:
    m = M[p['mat']]; key = 'glass' if 'trans__' in p['mat'] else m['d']
    if key != 'glass' and key and ('<UDIM>' in key or 'ecal' in key): key = 'atlas'
    p['set'] = key or 'plain-' + p['mat']
for key in {p['set'] for p in P}:
    if key == 'glass' or key.startswith('plain-'): continue
    use = [p for p in P if p['set'] == key]; tiles = []
    for p in use:
        m = M[p['mat']]; tri = p['uv'][p['t']]; k = 1001 + np.floor(tri.mean(1)[:, 0]).astype(int) + 10 * np.floor(tri.mean(1)[:, 1]).astype(int) if '<UDIM>' in m['d'] else np.zeros(len(tri), int); p['tile'] = k
        for u in np.unique(k):
            f = tuple((m[a] or '').replace('<UDIM>', str(u)) for a in 'dnr')
            if f not in tiles: tiles.append(f)
        p['index'] = np.array([tiles.index(tuple((m[a] or '').replace('<UDIM>', str(u)) for a in 'dnr')) for u in k])
    cols = int(np.ceil(np.sqrt(len(tiles)))); rows = -(-len(tiles) // cols); short = 'main' if key == 'atlas' or len({p['set'] for p in P if p['set'] != 'glass' and not p['set'].startswith('plain-')}) == 1 else 'body' if 'body' in key else 'parts'; place[key] = (short, cols, rows)
    for a, kind, blank in (('d', 'color', (200, 200, 200)), ('n', 'normal', (128, 128, 255)), ('r', 'orm', (255, 150, 0))):
        L = [lib.texture(NAME, f['dnr'.index(a)], 8192, a == 'n') if f['dnr'.index(a)] else None for f in tiles]; S = max(i.shape[0] for i in L if i is not None); im = np.zeros((S * rows, S * cols, 3), np.uint8); im[:] = blank
        for i, x in enumerate(L):
            if x is not None: im[i // cols * S:i // cols * S + S, i % cols * S:i % cols * S + S] = (x if x.shape[0] == S else cv2.resize(x, (S, S)))[..., ::-1]
        base = f'{NAME}-{short}-{kind}'; np.dstack([im, np.full(im.shape[:2], 255, np.uint8)]).tofile(os.path.join(OUT, base + '.rgba')); json.dump(dict(w=im.shape[1], h=im.shape[0], kind=kind), open(os.path.join(OUT, base + '.json'), 'w')); print(base, im.shape)

# ---- glb ----
blob, views, acc, meshes, nodes, mats = bytearray(), [], [], [], [], []
def push(a, target, kind, comp):
    blob.extend(b'\0' * (-len(blob) % 4)); views.append(dict(buffer=0, byteOffset=len(blob), byteLength=a.nbytes, target=target)); blob.extend(a.tobytes())
    acc.append(dict(bufferView=len(views) - 1, componentType=comp, count=len(a), type=kind, **(dict(min=a.min(0).tolist(), max=a.max(0).tolist()) if target == 34962 and kind == 'VEC3' else {}))); return len(acc) - 1

o = np.cumsum([0] + [len(p['t']) for p in P]); total = 0
for gi, g_ in enumerate(names):
    for key in sorted({p['set'] for p in P}):
        rows_ = []
        for p, k in zip(P, o):
            if p['set'] != key: continue
            w = np.where(group[k:k + len(p['t'])] == gi)[0]
            if not len(w): continue
            f = p['t'][w]; uv = p['uv'][f] * [1, -1] + [0, 1]
            if key in place and place[key][1] > 1:
                _, cols, r_ = place[key]; base = np.floor(p['uv'][f].mean(1)); loc = p['uv'][f] - base[:, None]; i = p['index'][w]; uv = np.stack([(loc[..., 0] + (i % cols)[:, None]) / cols, (1 - loc[..., 1] + (i // cols)[:, None]) / r_], -1)
            rows_.append(np.concatenate([p['v'][f], p['n'][f], uv], -1).reshape(-1, 8))
        if not rows_: continue
        a = np.concatenate(rows_).astype(np.float32); u, ix = np.unique(a.view(np.dtype((np.void, 32))).ravel(), return_inverse=True); u = u.view(np.float32).reshape(-1, 8).copy(); total += len(ix) // 3
        nm = 'glass' if key == 'glass' else place[key][0] if key in place else key; mats.append(dict(name=nm)) if nm not in [m['name'] for m in mats] else 0; mi = [m['name'] for m in mats].index(nm)
        meshes.append(dict(name=f'{g_}-{nm}', primitives=[dict(attributes=dict(POSITION=push(u[:, :3], 34962, 'VEC3', 5126), NORMAL=push(u[:, 3:6], 34962, 'VEC3', 5126), TEXCOORD_0=push(u[:, 6:], 34962, 'VEC2', 5126)), indices=push(ix.astype(np.uint32), 34963, 'SCALAR', 5125), material=mi)]))
        nodes.append(dict(name=f'{g_}-{nm}', mesh=len(meshes) - 1))
assert total == len(t), (total, len(t))
js = json.dumps(dict(asset=dict(version='2.0'), scene=0, scenes=[dict(nodes=list(range(len(nodes))))], nodes=nodes, meshes=meshes, materials=mats, accessors=acc, bufferViews=views, buffers=[dict(byteLength=len(blob))])).encode(); js += b' ' * (-len(js) % 4); blob.extend(b'\0' * (-len(blob) % 4))
with open(os.path.join(OUT, NAME + '.glb'), 'wb') as f: f.write(struct.pack('<4sII', b'glTF', 2, 28 + len(js) + len(blob)) + struct.pack('<I4s', len(js), b'JSON') + js + struct.pack('<I4s', len(blob), b'BIN\0') + blob)
json.dump(info | dict(triangles=total, plain={'plain-' + k: dict(color=m['col'], rough=m['rough'], metal=m['metal']) for k, m in M.items() if 'plain-' + k in {p['set'] for p in P}}), open(os.path.join(OUT, f'parts-{NAME}.json'), 'w')); print(NAME, 'triangles', total, 'of', len(t), [n['name'] for n in nodes])
