"""Review renders of single models: blender -b -P closeup.py -- <cars|trees|house>"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.argv += ['low'] if len(args_ := sys.argv[sys.argv.index('--') + 1:]) < 2 else []
WHAT = args_[0]; sys.argv[sys.argv.index('--') + 1] = 'none'
import bake as B
from common import *
from mathutils import Vector
import cars as K
if WHAT == 'house':
    s = B.open_assets(32); B.terrain(); shots = [('house', (56, 60, 8.0), (62, 72, 8.3), 28), ('garage', (56, 53, 7.6), (68, 52, 7.6), 24)]; bpy.data.objects['window_glass'].hide_render = True
elif WHAT == 'cars':
    s = reset(48); mesh_obj('g', [(-60, -60, 0), (60, -60, 0), (60, 60, 0), (-60, 60, 0)], [(0, 1, 2, 3)], None, [principled('g', (.2, .19, .17))[0]])
    for i, (k, p) in enumerate((('sedan', 'white'), ('suv', 'red'), ('pickup', 'grey'))): K.build(k, 'paint_' + p, k).location = (0, i * 3.4, 0)
    for k, (c, f) in K.CAR_MATS.items():
        m = bpy.data.materials.get('car_' + k)
        if m: b = next(x for x in m.node_tree.nodes if x.type == 'BSDF_PRINCIPLED'); b.inputs['Roughness'].default_value = .12 if f > .04 else .6; b.inputs['Specular IOR Level'].default_value = .6
    shots = [('car_f', (6.5, -3.6, 1.9), (0, 2.2, .7), 32), ('car_b', (-6.8, -3.4, 2.0), (0, 2.4, .7), 32)] + [(f'side_{k}', (0, i * 3.4 - 1.3 - 40, 1.1), (0, i * 3.4, .85), 260) for i, k in enumerate(('sedan', 'suv', 'pickup'))]
else:
    s = B.open_assets(48)
    for o in s.collection.objects: o.hide_render = not (o.name[:4] in ('tree', 'bush') and len(o.name) == 5)
    for i in range(4): bpy.data.objects[f'tree{i}'].location = (i * 7.5, 0, 0)
    bpy.data.objects['bush0'].location = (11, -5, 0); mesh_obj('g', [(-60, -60, 0), (90, -60, 0), (90, 60, 0), (-60, 60, 0)], [(0, 1, 2, 3)], None, [principled('g', (.1, .13, .05))[0]]); shots = [('trees', (11, -21, 4), (11, 0, 6.6), 24)]
B.sky(); B.sun()
for n, p, q, lens in shots:
    if n[:5] == 'side_': [setattr(o, 'hide_render', o.name in ('sedan', 'suv', 'pickup') and o.name != n[5:]) for o in s.collection.objects]
    c = bpy.data.cameras.new('c'); c.lens = lens; o = bpy.data.objects.new('c', c); o.location = p; o.rotation_euler = (Vector(q) - Vector(p)).to_track_quat('-Z', 'Y').to_euler(); s.collection.objects.link(o); s.camera = o; s.render.resolution_x, s.render.resolution_y = 1200, 675; s.render.image_settings.file_format = 'PNG'; s.render.filepath = os.path.join(WORK, f'cu_{n}.png'); bpy.ops.render.render(write_still=True)
