"""Stage 3: lighting. blender -b -P bake.py -- <sky|terrain|structures|cars|carshadows|impostors|preview> <low|high>"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *
import layout as LY
JOB, Q = args()[0], args()[1]; HI = Q == 'high'
LIGHT_SCALE = 2.0            # lightmaps store radiance / LIGHT_SCALE, sRGB-encoded
HORIZON = (.60, .69, .78)
common_tmp = os.path.join(WORK, f'_tmp_{JOB}.exr')
L = LY.build()


def open_assets(spp):
    bpy.ops.wm.open_mainfile(filepath=os.path.join(WORK, 'assets.blend')); s = bpy.context.scene
    s.cycles.samples = spp; s.cycles.use_adaptive_sampling = False; s.cycles.max_bounces = 4; s.cycles.transparent_max_bounces = 16; return s


def sky(clouds=False):
    w = bpy.context.scene.world; nt = w.node_tree; bg = flat_world(strength=1.0); t = nt.nodes.new('ShaderNodeTexSky'); t.sky_type = 'PREETHAM' if 0 else 'HOSEK_WILKIE'
    t.sun_direction = SUN_DIR.tolist(); t.turbidity = 3.2; t.ground_albedo = .25
    bg.inputs['Strength'].default_value = SKY_STRENGTH; src = t.outputs[0]
    if clouds:
        N, K = nt.nodes, nt.links; g = N.new('ShaderNodeNewGeometry'); sp = N.new('ShaderNodeSeparateXYZ'); tc = N.new('ShaderNodeTexCoord'); K.new(tc.outputs['Generated'], sp.inputs[0])
        def mt(op, a, b=0.):
            m = N.new('ShaderNodeMath'); m.operation = op
            for i_, v in zip(m.inputs, (a, b)):
                if hasattr(v, 'is_linked'): K.new(v, i_)
                else: i_.default_value = v
            return m.outputs[0]
        z = mt('ADD', mt('MAXIMUM', sp.outputs['Z'], 0.), .13); c = N.new('ShaderNodeCombineXYZ'); K.new(mt('DIVIDE', sp.outputs['X'], z), c.inputs[0]); K.new(mt('DIVIDE', sp.outputs['Y'], z), c.inputs[1])
        def cl(off, sc, lo, hi):
            a = N.new('ShaderNodeVectorMath'); a.operation = 'ADD'; a.inputs[1].default_value = (off[0], off[1], 3.3); K.new(c.outputs[0], a.inputs[0]); n = N.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = sc; n.inputs['Detail'].default_value = 9; n.inputs['Roughness'].default_value = .57; K.new(a.outputs[0], n.inputs['Vector'])
            r = N.new('ShaderNodeMapRange'); r.interpolation_type = 'SMOOTHSTEP'; r.inputs['From Min'].default_value = lo; r.inputs['From Max'].default_value = hi; K.new(n.outputs['Factor'], r.inputs['Value']); return r.outputs[0]
        m = mt('MULTIPLY', cl((0, 0), .85, .49, .67), .93); lit = cl((SUN_DIR[0] * .11, SUN_DIR[1] * .11), .85, .50, .85); shade = N.new('ShaderNodeMixRGB'); K.new(lit, shade.inputs[0]); k = 1 / SKY_STRENGTH
        shade.inputs[1].default_value = (1.12 * k, 1.10 * k, 1.06 * k, 1); shade.inputs[2].default_value = (.50 * k, .54 * k, .61 * k, 1); mx = N.new('ShaderNodeMixRGB'); K.new(m, mx.inputs[0]); K.new(src, mx.inputs[1]); K.new(shade.outputs[0], mx.inputs[2])
        hz = N.new('ShaderNodeMixRGB'); f = N.new('ShaderNodeMapRange'); f.inputs['From Min'].default_value = -.02; f.inputs['From Max'].default_value = .20; f.inputs['To Min'].default_value = 1; f.inputs['To Max'].default_value = 0; f.interpolation_type = 'SMOOTHSTEP'; K.new(sp.outputs['Z'], f.inputs['Value']); K.new(f.outputs[0], hz.inputs[0]); K.new(mx.outputs[0], hz.inputs[1]); hz.inputs[2].default_value = (*[h * k for h in HORIZON], 1); src = hz.outputs[0]
    nt.links.new(src, bg.inputs['Color'])


SKY_STRENGTH = 4.0


def sun():
    l = bpy.data.lights.new('sun', 'SUN'); l.energy = 3.5; l.angle = math.radians(.8); l.color = (1, .93, .80); o = bpy.data.objects.new('sun', l)
    from mathutils import Vector; o.rotation_euler = Vector((-SUN_DIR).tolist()).to_track_quat('-Z', 'Y').to_euler(); bpy.context.scene.collection.objects.link(o)


SPLAT = 1024


def terrain():
    M = LY.masks(L, SPLAT); im = bpy.data.images.new('splat', SPLAT, SPLAT, float_buffer=True); im.colorspace_settings.name = 'Non-Color'; px = np.ones((SPLAT, SPLAT, 4), np.float32); px[..., 0], px[..., 1], px[..., 2] = M['forest'], M['rock'], M['dirt']; im.pixels.foreach_set(px.ravel())
    n = LY.N; v = np.stack([L['X'], L['Y'], L['h']], -1).reshape(-1, 3); i = (np.arange(n - 1)[:, None] * n + np.arange(n - 1)).ravel(); f = np.concatenate([np.stack([i, i + 1, i + n], -1), np.stack([i + 1, i + n + 1, i + n], -1)]); uv = v[f.ravel(), :2] / LY.SIZE + .5
    m, b = principled('terrain'); nt = m.node_tree; N, K = nt.nodes, nt.links; t = N.new('ShaderNodeTexImage'); t.image = im; t.interpolation = 'Cubic'; s = N.new('ShaderNodeSeparateColor'); K.new(t.outputs['Color'], s.inputs[0])
    g = N.new('ShaderNodeNewGeometry')
    def noise(sc, d=6): x = N.new('ShaderNodeTexNoise'); x.inputs['Scale'].default_value = sc; x.inputs['Detail'].default_value = d; K.new(g.outputs['Position'], x.inputs['Vector']); return x.outputs['Factor']
    def mix(f_, a, b_, mode='MIX'):
        x = N.new('ShaderNodeMixRGB'); x.blend_type = mode
        for q, v_ in zip(x.inputs, (f_, a, b_)):
            if hasattr(v_, 'is_linked'): K.new(v_, q)
            else: q.default_value = v_ if isinstance(v_, float) else (*v_, 1)
        return x.outputs[0]
    def rg(f_, lo, hi): x = N.new('ShaderNodeMapRange'); x.inputs['From Min'].default_value = lo; x.inputs['From Max'].default_value = hi; K.new(f_, x.inputs['Value']); return x.outputs[0]
    c = mix(rg(noise(.045), .38, .62), (.105, .150, .040), (.185, .185, .070)); c = mix(rg(noise(.21), .45, .72), c, (.085, .125, .038)); c = mix(s.outputs[0], c, mix(rg(noise(.12), .35, .65), (.085, .062, .034), (.120, .100, .050)))
    c = mix(s.outputs[2], c, mix(rg(noise(.15), .35, .65), (.17, .13, .09), (.25, .20, .145))); c = mix(s.outputs[1], c, mix(rg(noise(.2), .35, .65), (.16, .155, .14), (.27, .255, .23))); c = mix(.35, c, mix(rg(noise(1.1), .3, .7), (.3, .3, .3), (.7, .7, .7)), 'OVERLAY'); K.new(c, b.inputs['Base Color'])
    return mesh_obj('terrain', v, f, {'UVMap': uv}, [m], smooth=True)


def road():
    y = L['road_y']; x = LY.road_x(y); k = np.abs(y - LY.YC) > 16.6; V, F = [], []
    for i in range(len(y) - 1):
        if k[i] and k[i + 1]:
            for j in (i, i + 1): s = (LY.road_x(y[j] + .5) - LY.road_x(y[j] - .5)); w = LY.ROAD_HALF / math.hypot(1, s); V += [(x[j] - w, y[j] + w * s, L['road_z'][j] + .04), (x[j] + w, y[j] - w * s, L['road_z'][j] + .04)]
            b = len(V) - 4; F.append((b, b + 1, b + 3, b + 2))
    return mesh_obj('road', V, F, None, [principled('road', (.09, .09, .09))[0]])


def forest():
    import json; T, R, B = json.load(open(os.path.join(WORK, 'placement.json'))); c = bpy.data.collections.new('forest'); bpy.context.scene.collection.children.link(c)
    for a, n in ((T, 'tree'), (R, 'rock'), (B, 'bush')):
        for x, y, z, s, yaw, k in a: o = bpy.data.objects.new(n, bpy.data.objects[f'{n}{k}'].data); o.location = (x, y, z); o.scale = (s,) * 3; o.rotation_euler = (0, 0, yaw); c.objects.link(o)
    for o in list(bpy.context.scene.collection.objects):
        if o.name[:4] in ('tree', 'rock', 'bush') or o.name in ('pelvis', 'torso', 'head', 'rifle', 'mag', 'handR', 'handL') or o.name[:4] in ('uarm', 'farm', 'thig', 'shin'): o.hide_render = True


def bake(o, res, uv, kind, passes):
    im = bpy.data.images.new('bk', res, res, float_buffer=True); im.colorspace_settings.name = 'Non-Color'
    for m in o.data.materials:
        nt = m.node_tree; t = nt.nodes.get('BAKE') or nt.nodes.new('ShaderNodeTexImage'); t.name = 'BAKE'; t.image = im; nt.nodes.active = t
        for x in nt.nodes: x.select = x == t
    o.data.uv_layers.active = o.data.uv_layers[uv]; bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
    bpy.ops.object.bake(type=kind, pass_filter=passes, margin=2, use_clear=True); a = np.empty(res * res * 4, np.float32); im.pixels.foreach_get(a); return a.reshape(res, res, 4)


def report(n, a): print(n, 'pct 5/50/95/99.5', np.round(np.percentile(a[..., :3].mean(-1), (5, 50, 95, 99.5)), 3), 'mean', np.round(a[..., :3].mean((0, 1)), 3))


if JOB == 'sky':
    s = reset(24 if HI else 6); sky(True); sun(); nr, na = 60, 420; r = 330 * (12 ** np.linspace(0, 1, nr)); a = np.linspace(0, 2 * np.pi, na, endpoint=False); Rr, A = np.meshgrid(r, a, indexing='ij'); X, Y = Rr * np.cos(A), Rr * np.sin(A)
    h = 30 + LY.smooth((Rr - 420) / 2300) * (330 + 420 * np.maximum(LY.fbm(X / 900, Y / 900, 70, 2), -.3)) + (1 - np.abs(LY.fbm(X / 520, Y / 520, 71, 5))) * 210 * LY.smooth((Rr - 500) / 1600) - 60 * LY.smooth((Rr - 420) / 800) + 9 * LY.fbm(X / 60, Y / 60, 72, 3)
    i = (np.arange(nr - 1)[:, None] * na + np.arange(na)).ravel(); j = (np.arange(nr - 1)[:, None] * na + (np.arange(na) + 1) % na).ravel(); m, b = principled('mtn'); nt = m.node_tree; N, K = nt.nodes, nt.links
    n = N.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = .012; n.inputs['Detail'].default_value = 12; n.inputs['Roughness'].default_value = .7; g = N.new('ShaderNodeNewGeometry'); K.new(g.outputs['Position'], n.inputs['Vector']); rp = N.new('ShaderNodeValToRGB'); rp.color_ramp.elements[0].position = .35; rp.color_ramp.elements[0].color = (.018, .035, .015, 1); rp.color_ramp.elements[1].position = .7; rp.color_ramp.elements[1].color = (.075, .10, .035, 1); K.new(n.outputs['Factor'], rp.inputs[0]); K.new(rp.outputs[0], b.inputs['Base Color'])
    cd = N.new('ShaderNodeCameraData'); e = N.new('ShaderNodeMath'); e.operation = 'MULTIPLY'; e.inputs[1].default_value = -1 / 1500; K.new(cd.outputs['View Distance'], e.inputs[0]); ex = N.new('ShaderNodeMath'); ex.operation = 'EXPONENT'; K.new(e.outputs[0], ex.inputs[0]); em = N.new('ShaderNodeEmission'); em.inputs['Color'].default_value = (*HORIZON, 1); ms = N.new('ShaderNodeMixShader'); K.new(ex.outputs[0], ms.inputs[0]); K.new(em.outputs[0], ms.inputs[1]); K.new(b.outputs[0], ms.inputs[2]); K.new(ms.outputs[0], next(x for x in N if x.type == 'OUTPUT_MATERIAL').inputs['Surface'])
    mesh_obj('mtn', np.stack([X, Y, h], -1).reshape(-1, 3), np.stack([i, j, j + na, i + na], -1), None, [m], smooth=True); c = bpy.data.cameras.new('p'); c.type = 'PANO'
    try: c.panorama_type = 'EQUIRECTANGULAR'
    except Exception: c.cycles.panorama_type = 'EQUIRECTANGULAR'
    c.clip_end = 1e4; o = bpy.data.objects.new('p', c); o.location = (0, 0, 14); o.rotation_euler = (math.pi / 2, 0, 0); s.collection.objects.link(o); s.camera = o
    W = 4096 if HI else 1024; a = render_array(W, W // 2); report('sky upper', a[W // 4:]); save_image('sky', a / 1.25, quality=88)
if JOB == 'terrain':
    s = open_assets(40 if HI else 8); s.cycles.max_bounces = 2; sky(); sun(); t = terrain(); r = road(); r.hide_render = True; forest(); a = bake(t, 2048 if HI else 512, 'UVMap', 'DIFFUSE', {'COLOR'}); report('macro', a); save_image('macro', a, quality=88)
    a = bake(t, 4096 if HI else 512, 'UVMap', 'DIFFUSE', {'DIRECT', 'INDIRECT'}); report('light', a); a[..., :3] = blur(a[..., :3], .7) if HI else a[..., :3]; save_image('light_terrain', a / LIGHT_SCALE, quality=86)
    M = LY.masks(L, SPLAT); save_image('splat', np.stack([M['forest'], M['rock'], M['dirt']], -1), encode=False, quality=92)
if JOB == 'carshadows':           # after changing only the cars: relight the ground around them and blend it into the existing map
    s = open_assets(40 if HI else 8); s.cycles.max_bounces = 2; sky(); sun(); t = terrain(); road().hide_render = True; forest()
    v = np.array([q.co for q in bpy.data.objects['cars'].data.vertices])[:, :2]; cc = []
    for q in v[::50]:
        if all(np.hypot(*(q - np.mean(k, 0))) > 6 for k in cc): cc.append([q])
        else: min(cc, key=lambda k: np.hypot(*(q - np.mean(k, 0)))).append(q)
    cc = np.array([(np.min(k, 0) + np.max(k, 0)) / 2 for k in cc]); print('cars at', np.round(cc, 1).tolist()); dist = lambda X, Y: np.min([np.hypot(X - c[0], Y - c[1]) for c in cc], 0)
    uv = t.data.uv_layers['UVMap'].data; a = np.empty(len(uv) * 2, np.float32); uv.foreach_get('uv', a); a = a.reshape(-1, 3, 2); far = dist(*(np.moveaxis(a.mean(1), 1, 0) - .5) * LY.SIZE) > 10; a[far] = -5; uv.foreach_set('uv', a.ravel())
    im = bpy.data.images.load(os.path.join(OUT, 'light_terrain.webp')); W = im.size[0]; im.colorspace_settings.name = 'Non-Color'; old = np.empty(W * W * 4, np.float32); im.pixels.foreach_get(old); old = old.reshape(W, W, 4)[..., :3]; old = np.where(old <= .04045, old / 12.92, ((old + .055) / 1.055) ** 2.4)
    new = blur(bake(t, W, 'UVMap', 'DIFFUSE', {'DIRECT', 'INDIRECT'})[..., :3], .7) / LIGHT_SCALE; g = ((np.arange(W) + .5) / W - .5) * LY.SIZE; X, Y = np.meshgrid(g, g); k = np.clip((9 - dist(X, Y)) / 1.5, 0, 1)[..., None]
    ring = (k[..., 0] > 0) & (k[..., 0] < 1); print('ring old/new', old[ring].mean(0), new[ring].mean(0)); save_image('light_terrain', old * (1 - k) + new * k, quality=90)
if JOB == 'structures':
    open_assets(160 if HI else 12); sky(); sun(); terrain(); road(); forest(); o = bpy.data.objects['structures']; a = bake(o, 2048 if HI else 512, 'LM', 'DIFFUSE', {'DIRECT', 'INDIRECT'}); report('struct', a); save_image('light_structures', a / LIGHT_SCALE, quality=92)
if JOB == 'cars':
    open_assets(128 if HI else 12); sky(); sun(); terrain(); road(); forest(); o = bpy.data.objects['cars']; a = bake(o, 1024 if HI else 512, 'LM', 'DIFFUSE', {'DIRECT', 'INDIRECT'}); report('cars', a); save_image('light_cars', a / LIGHT_SCALE, quality=92)
if JOB == 'impostors':
    s = open_assets(48 if HI else 8)
    for o in list(s.collection.objects): o.hide_render = not o.name.startswith('tree') or len(o.name) != 5
    for i in range(4): bpy.data.objects[f'tree{i}'].location = (i * 8 + 4, 0, 0)
    flat_world((.92, .97, 1), .62); l = bpy.data.lights.new('k', 'SUN'); l.energy = 2.0; l.angle = .3; o = bpy.data.objects.new('k', l); o.rotation_euler = (math.radians(42), 0, math.radians(25)); s.collection.objects.link(o); ortho_cam((16, -60, 8), (math.pi / 2, 0, 0), 32); a = dilate_rgb(render_array(2048 if HI else 1024, 1024 if HI else 512, True)); save_image('c_impostors', a, alpha=True, quality=92)
if JOB == 'preview':
    s = open_assets(24); sky(True); sun(); terrain(); road(); forest(); s.render.use_persistent_data = True
    from mathutils import Vector
    for n, p, q in (('village', (30, 40, 14), (60, 66, 6)), ('depot', (-4, -58, 13), (-38, -82, 6)), ('bridge', (36, -34, 7), (8, -12, 2)), ('car', (26, 34, 7.0), (19.5, 39, 5.3))):
        c = bpy.data.cameras.new('c'); c.lens = 24; o = bpy.data.objects.new('c', c); o.location = p; o.rotation_euler = (Vector(q) - Vector(p)).to_track_quat('-Z', 'Y').to_euler(); s.collection.objects.link(o); s.camera = o; s.render.resolution_x, s.render.resolution_y = 960, 540; s.render.image_settings.file_format = 'PNG'; s.render.filepath = os.path.join(WORK, f'pv_{n}.png'); bpy.ops.render.render(write_still=True)
