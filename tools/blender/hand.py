"""Right hand gripping the tachi -> public/assets/hand.glb. Usage: blender -b -P hand.py -- [preview]

Same axes as tachi.py: hilt along Z, cutting edge +Y, so the player looks along +Y. The hand is modelled around
the hilt from tapered capsules melted together.
Objects: hand, in sword coordinates; arm, with its origin at the wrist, running along -Y. The game turns both.
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *
import tachi as T
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

GRIP = .050                                    # where on the hilt the hand sits
WRIST = np.array((.031, -.082, -.020))
STEP = .0019
SKIN, CLOTH, LINING = (.62, .36, .24), (.030, .042, .095), (.55, .52, .46)


def capsule(P, a, b, ra, rb):
    a, b = np.array(a, float), np.array(b, float); d = b - a; t = np.clip(((P - a) @ d) / (d @ d), 0, 1)
    return np.linalg.norm(P - a - t[..., None] * d, axis=-1) - (ra + (rb - ra) * t)


def melt(a, b, k):
    h = np.maximum(k - np.abs(a - b), 0) / k; return np.minimum(a, b) - h * h * k / 4


def chain(P, pts, k):
    f = None
    for (a, ra), (b, rb) in zip(pts, pts[1:]): c = capsule(P, a, b, ra, rb); f = c if f is None else melt(f, c, k)
    return f


def hand_field(P):
    def around(deg, off): t = np.radians(deg); return (.0148 + off) * np.cos(t), (.0208 + off) * np.sin(t)
    fingers = palm = None
    for z, r, reach in ((.030, .0088, -4), (.0105, .0092, 6), (-.0095, .0088, 2), (-.0280, .0077, -8)):       # index to little finger
        k0 = (.0365, -.010 + reach * .0004, z); p1 = (*around(60, .0150), z - .001); p2 = (*around(133, .0108), z - .002); p3 = (*around(196 + reach, .0088), z - .002)
        f = chain(P, [(k0, r * 1.14), (p1, r * 1.06), (p2, r * .97), (p3, r * .86)], .003)
        fingers = f if fingers is None else melt(fingers, f, .0022)
        c = capsule(P, WRIST + (0, .004, z * .42), k0, .0150, r * 1.22); palm = c if palm is None else melt(palm, c, .012)
    for a, b, ra, rb in (((.022, -.068, -.012), (.010, -.040, .016), .0165, .0145), ((.030, -.070, -.034), (.026, -.026, -.034), .0135, .0115)): palm = melt(palm, capsule(P, a, b, ra, rb), .014)
    for z in (-.010, .009): palm = melt(palm, capsule(P, WRIST + (0, .014, z), WRIST + (0, -.002, z), .0185, .0185), .014)      # must stay inside the cuff at any wrist angle
    thumb = chain(P, [((.012, -.042, .016), .0135), ((-.010, -.038, .031), .0112), ((-.0262, -.016, .0405), .0098), ((-.0268, .008, .0370), .0080)], .004)
    return melt(melt(palm, fingers, .006), thumb, .008)


def surface(field, lo, hi, step):
    """Surface nets: one vertex per cell the surface crosses, one quad per crossed grid edge."""
    n = np.ceil((np.array(hi) - lo) / step).astype(int); g = np.stack(np.meshgrid(*[np.arange(k) for k in n], indexing='ij'), -1); f = field(g * step + lo)
    c = [(i, j, k) for i in (0, 1) for j in (0, 1) for k in (0, 1)]; m = n - 1; cut = lambda o: f[o[0]:o[0] + m[0], o[1]:o[1] + m[1], o[2]:o[2] + m[2]]
    tot = np.zeros((*m, 3)); cnt = np.zeros(tuple(m))
    for a in c:
        for ax in range(3):
            if a[ax]: continue
            b = list(a); b[ax] = 1; fa, fb = cut(a), cut(b); x = (fa < 0) != (fb < 0); t = np.where(x, fa / np.where(x, fa - fb, 1), 0)
            for d in range(3): tot[..., d] += x * (a[d] + (t if d == ax else 0))
            cnt += x
    on = cnt > 0; ids = np.full(tuple(m), -1); ids[on] = np.arange(on.sum()); v = (np.argwhere(on) + tot[on] / cnt[on][:, None]) * step + lo; faces = []
    for ax in range(3):
        u, w = (ax + 1) % 3, (ax + 2) % 3; e = [0, 0, 0]; e[ax] = 1; lim = [slice(1, m[d]) for d in range(3)]; lim[ax] = slice(0, m[ax]); g0 = f[tuple(lim)]; up = list(lim); up[ax] = slice(1, m[ax] + 1); g1 = f[tuple(up)]
        q = np.argwhere((g0 < 0) != (g1 < 0)); inside = g0[tuple(q.T)] < 0; off = np.array([lim[d].start for d in range(3)]); q = q + off
        du, dw = np.eye(3, dtype=int)[u], np.eye(3, dtype=int)[w]; quad = np.stack([ids[tuple((q - s).T)] for s in (0 * du, du, du + dw, dw)], 1); quad[~inside] = quad[~inside][:, ::-1]; faces.append(quad)
    return v, np.concatenate(faces)


def shade(o, tint, blockers=()):
    """Soft contact shadows and a little redness, stored as vertex colours."""
    dg = bpy.context.evaluated_depsgraph_get(); trees = [BVHTree.FromObject(x, dg) for x in (o, *blockers)]; rng = np.random.default_rng(3); d = rng.normal(size=(48, 3)); d /= np.linalg.norm(d, axis=1)[:, None]
    col = o.data.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT'); out = []
    for v in o.data.vertices:
        n = np.array(v.normal); w = d * np.sign(d @ n)[:, None]; p = v.co + v.normal * .0008; cos = w @ n
        seen = np.array([all(t.ray_cast(p, Vector(q), .045)[0] is None for t in trees) for q in w]); out.append((*tint(np.array(v.co), .30 + .70 * (seen * cos).sum() / cos.sum()), 1))
    col.data.foreach_set('color', np.array(out, np.float32).ravel()); o.data.color_attributes.active_color = col


def material(name, rough):
    m, b = principled(name, (1, 1, 1), rough); b.inputs['Specular IOR Level'].default_value = .4; n = m.node_tree.nodes.new('ShaderNodeVertexColor'); n.layer_name = 'Col'; m.node_tree.links.new(n.outputs['Color'], b.inputs['Base Color']); return m


def build():
    skin, cloth = material('skin', .58), material('cloth', .92); sword = T.build()
    v, f = surface(hand_field, np.array((-.045, -.130, -.055)), np.array((.065, .055, .068)), STEP)
    s = np.linspace(0, .36, 40); a = np.linspace(0, 2 * np.pi, 37)[:-1]; S, A = np.meshgrid(s, a, indexing='ij')           # sleeve: tapered tube with folds
    R = np.interp(S, [0, .012, .05, .36], [.037, .039, .041, .066]) + .0022 * np.sin(S * 95 + 2.2 * np.sin(A + 1) + A) * np.clip(S / .05, 0, 1) + .0012 * np.sin(S * 210 + 3 * np.sin(A * 2)) * np.clip(S / .05, 0, 1)
    tube = np.stack([R * np.cos(A) * .90, .018 - S, R * np.sin(A)], -1)
    inner = np.stack([np.stack([r * np.cos(a) * .90, np.full(36, y), r * np.sin(a)], -1) for r, y in ((.036, .018), (.0335, .0195), (.0315, .017), (.030, -.02))])
    hand = mesh_obj('hand', T.at(GRIP + v[:, 2], v[:, 0], v[:, 1]), f, None, [skin], None, True)
    d = hand.modifiers.new('d', 'DECIMATE'); d.ratio = .22; bpy.context.view_layer.objects.active = hand; bpy.ops.object.modifier_apply(modifier='d'); hand.data.polygons.foreach_set('use_smooth', np.full(len(hand.data.polygons), True))
    shade(hand, lambda q, k: np.array(SKIN) * np.array((k ** .75, k, k * (.97 + .03 * k))), [sword])
    parts = [T.sheet('arm', tube, cloth, closed=True), T.sheet('arm', inner, cloth, closed=True, flip=True)]
    for q, c in zip(parts, (CLOTH, LINING)): shade(q, lambda p, k, c=c: np.array(c) * (.45 + .55 * k))
    for q in bpy.context.scene.objects: q.select_set(q in parts)
    bpy.context.view_layer.objects.active = parts[0]; bpy.ops.object.join(); arm = parts[0]; arm.location = T.at(np.array([GRIP + WRIST[2]]), WRIST[0], WRIST[1])[0].tolist()
    return sword, [hand, arm]


if __name__ == '__main__':
    s = reset(16); sword, parts = build(); path = os.path.join(OUT, 'hand.glb')
    for o in s.objects: o.select_set(o in parts)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_yup=True, export_animations=False, export_normals=True, export_texcoords=False, export_vertex_color='ACTIVE')
    print('glb hand', os.path.getsize(path) // 1024, 'KB tris', sum(len(p.vertices) - 2 for o in parts for p in o.data.polygons))
    if 'preview' in args():
        flat_world((.55, .62, .70), .8); l = bpy.data.lights.new('sun', 'SUN'); l.energy = 3; l.angle = .1; lo = bpy.data.objects.new('sun', l); lo.rotation_euler = (.7, -.5, 0); s.collection.objects.link(lo)
        s.render.resolution_x, s.render.resolution_y = 800, 700; s.render.image_settings.file_format = 'PNG'
        for n, p in (('back', (.0, -1, .35)), ('left', (-1, -.25, .2)), ('right', (1, .1, .2)), ('front', (-.3, 1, .2))):
            c = ortho_cam((Vector(p) * 2).to_tuple(), Vector(p).to_track_quat('Z', 'Y').to_euler(), .36); s.render.filepath = os.path.join(WORK, f'hand_{n}.png'); bpy.ops.render.render(write_still=True)
