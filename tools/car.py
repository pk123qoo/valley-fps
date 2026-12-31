"""The cars: othermodel/concept_car.glb ("Concept Car" by Giimann, CC BY 4.0) cut into parts that can come off, with fewer triangles: public/assets/car.glb.
Usage: blender -b -P tools/car.py -- [input] [output] [preview folder]
In the file: x ahead from the middle between the axles, y up from the ground, z to the right, metres. One mesh per part, named as src/cars.js knows them, and `far`, the whole car for a distance. The vertex colours hold colour and reflectance."""
import bpy, bmesh, sys, os, math
from mathutils import Matrix, Vector
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []; root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
src = args[0] if args else os.path.join(root, 'othermodel', 'concept_car.glb'); out = args[1] if len(args) > 1 else os.path.join(root, 'public', 'assets', 'car.glb'); preview = args[2] if len(args) > 2 else None
SIZE, MID, GROUND = 4.9, .09, 1.5335      # metres per unit of the model; there: the middle between the axles, and the ground
NEAR, FAR = 30000, 8000      # triangles
AXLES, R, TRACK = (1.225, -1.225), .30, .90      # wheels: places along the car, radius, and how far from the middle they begin
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=os.path.abspath(src)); s = bpy.context.scene
# Here the car stands with x ahead, y to the left, z up; the export turns that into y up and z to the right
place = Matrix(((0, SIZE, 0, -MID * SIZE), (-SIZE, 0, 0, 0), (0, 0, SIZE, -GROUND * SIZE), (0, 0, 0, 1)))

def part_of(c, mat, ny):
    x, y, z = c; side = 'L' if y > 0 else 'R'; half = abs(y)
    for i, a in enumerate(AXLES):
        if math.hypot(x - a, z - R) < R + .012 and half > TRACK: return 'wheel%d' % (i * 2 + (0 if y > 0 else 1))
    if mat == 14: return 'seat' + side
    if mat in (7, 18) and x > 1: return 'lampF' + side
    if mat in (11, 19) and x < -1.1: return 'lampB' + side
    if half > 1.0 and .55 < z < 1.0 and .15 < x < .75 and half > 1.02: return 'mirror' + side
    if x > AXLES[0] + R + .03: return 'bumperF'
    if z > .84 and -1.05 < x < .38 and half < .82: return 'roof'
    if x > .40 and z > .42 and half < .62: return 'hood'
    if x < -1.02 and z > .62: return 'trunk'
    if x < AXLES[1] - R - .03: return 'bumperB'
    if half > .62 and -.55 < x < .62 and .12 < z < .84: return 'door' + side
    return 'shell'

bins = {}
for o in [o for o in s.objects if o.type == 'MESH']:
    name = o.data.materials[0].name; mat = 0 if name == 'BaseMaterial0' else int(name.replace('BaseMaterial', '').split('.')[0]); p = next(n for n in o.data.materials[0].node_tree.nodes if n.type == 'BSDF_PRINCIPLED').inputs; metal = p['Metallic'].default_value; col = list(p['Base Color'].default_value)[:3]; glow = p['Emission Strength'].default_value * max(p['Emission Color'].default_value[:3])
    bm = bmesh.new(); bm.from_mesh(o.data); bm.transform(place @ o.matrix_world); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=.0004); bm.faces.ensure_lookup_table(); seen = set()
    # A piece that hangs together stays together, unless it runs along half the car
    for f0 in bm.faces:
        if f0 in seen: continue
        isle = []; stack = [f0]; seen.add(f0)
        while stack:
            f = stack.pop(); isle.append(f)
            for e in f.edges:
                for g in e.link_faces:
                    if g not in seen: seen.add(g); stack.append(g)
        vs = {v for f in isle for v in f.verts}; lo = Vector([min(v.co[i] for v in vs) for i in range(3)]); hi = Vector([max(v.co[i] for v in vs) for i in range(3)]); mid = (lo + hi) / 2; whole = part_of(mid, mat, 0) if (hi - lo).length < 1.25 and not (lo.y < -.3 and hi.y > .3 and (hi - lo).y > 1.5) else None
        for f in isle: bins.setdefault((whole or part_of(f.calc_center_median(), mat, f.normal.y), name), []).append([v.co.copy() for v in f.verts])
    bins.setdefault(('', name), []).append(([*col, .04 + .22 * metal], glow)); bm.free()
colours = {k[1]: v[0] for k, v in bins.items() if k[0] == ''}; parts = {}
for (part, name), faces in bins.items():
    if part: parts.setdefault(part, []).append((name, faces))
for o in list(s.objects): bpy.data.objects.remove(o)

def build(name, groups, target=None, ratio=None):
    obs = []
    for mat, faces in groups:
        bm = bmesh.new()
        for f in faces:
            try: bm.faces.new([bm.verts.new(v) for v in f])
            except ValueError: pass
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=.0004); me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); ob = bpy.data.objects.new(name + mat, me); s.collection.objects.link(ob); obs.append(ob)
        m = ob.modifiers.new('d', 'DECIMATE'); m.ratio = min(1, ratio); m.use_collapse_triangulate = True; bpy.context.view_layer.update(); new = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get())); ob.modifiers.clear(); ob.data = new
        for p in new.polygons: p.use_smooth = True
        new.set_sharp_from_angle(angle=math.radians(42)); (c, glow) = colours[mat]; a = new.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
        for d in a.data: d.color = c
    for o in s.objects: o.select_set(o in obs)
    bpy.context.view_layer.objects.active = obs[0]; bpy.ops.object.join(); o = bpy.context.view_layer.objects.active; o.name = o.data.name = name; o.data.materials.clear(); return o

total = sum(len(f) for g in parts.values() for _, f in g); done = {n: build(n, g, ratio=NEAR / total) for n, g in sorted(parts.items())}
for n, o in done.items(): print('part %-9s tri %5d verts %5d' % (n, len(o.data.polygons), len(o.data.vertices)), 'from', [round(min(v.co[i] for v in o.data.vertices), 2) for i in range(3)], 'to', [round(max(v.co[i] for v in o.data.vertices), 2) for i in range(3)])
allof = {}
for g in parts.values():
    for m, f in g: allof.setdefault(m, []).extend(f)
far = build('far', list(allof.items()), ratio=FAR / total); print('near', sum(len(o.data.polygons) for o in done.values()), 'far', len(far.data.polygons))
bpy.ops.object.select_all(action='SELECT'); bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_yup=True, export_materials='NONE', export_normals=True, export_texcoords=False, export_vertex_color='ACTIVE', export_all_vertex_colors=True, export_animations=False); print(out, os.path.getsize(out) // 1024, 'KB')

if preview:
    import colorsys; cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); s.collection.objects.link(cam); s.camera = cam; s.render.engine = 'BLENDER_WORKBENCH'; s.display.shading.light = 'STUDIO'; s.display.shading.color_type = 'OBJECT'; s.render.resolution_x, s.render.resolution_y = 900, 520
    for i, o in enumerate(done.values()): o.color = (*colorsys.hsv_to_rgb(i * .381 % 1, .8, 1), 1)
    for tag, hide, only in (('parts', True, None), ('far', False, 1)):
        for o in done.values(): o.hide_render = bool(only)
        far.hide_render = hide; far.color = (1, .45, .1, 1)
        for n, d in (('a', (4, 5, 2.4)), ('b', (-4, -5, 2.4)), ('c', (0, 6.5, .8))): cam.location = d; cam.rotation_euler = (Vector((0, 0, .5)) - Vector(d)).to_track_quat('-Z', 'Y').to_euler(); s.render.filepath = os.path.join(preview, f'{tag}_{n}.png'); bpy.ops.render.render(write_still=True)
