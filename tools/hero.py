"""Mixamo character to the game: public/assets/hero.glb (mesh and skeleton at rest, no motion) and hero-color, hero-normal, hero-orm .webp.
Usage: blender -b -P tools/hero.py -- "Start Walking.fbx" [output folder]"""
import bpy, sys, os, numpy as np
src, *rest = sys.argv[sys.argv.index('--') + 1:]; root = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); out = rest[0] if rest else os.path.join(root, 'public', 'assets')
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.fbx(filepath=os.path.abspath(src)); s = bpy.context.scene
arm = next(o for o in s.objects if o.type == 'ARMATURE'); arm.animation_data_clear(); arm.data.pose_position = 'REST'; meshes = [o for o in s.objects if o.type == 'MESH']
for b in arm.pose.bones: b.matrix_basis.identity()
for o in s.objects: o.select_set(True)
bpy.context.view_layer.objects.active = arm; bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
found = {}
for m in {m for o in meshes for m in o.data.materials}:
    p = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    for l in m.node_tree.links:
        n = l.from_node; q = l
        while n.type != 'TEX_IMAGE' and any(i.links for i in n.inputs): n = next(i for i in n.inputs if i.links).links[0].from_node
        if n.type == 'TEX_IMAGE' and l.to_node == p: found[l.to_socket.name] = n.image; print('map', l.to_socket.name, n.image.name, tuple(n.image.size))
def pixels(i): a = np.empty(i.size[0] * i.size[1] * 4, np.float32); i.pixels.foreach_get(a); return a.reshape(i.size[1], i.size[0], 4)
def save(name, a, size=None):
    h, w = a.shape[:2]; i = bpy.data.images.new(name, w, h, alpha=False); i.colorspace_settings.name = 'Non-Color'; i.pixels.foreach_set(a.astype(np.float32).ravel())
    if size: i.scale(size, size)
    s.render.image_settings.file_format = 'WEBP'; s.render.image_settings.quality = 92; s.view_settings.view_transform = 'Raw'; i.file_format = 'WEBP'; i.filepath_raw = os.path.join(out, name + '.webp'); i.save(quality=92); print(name, os.path.getsize(i.filepath_raw) // 1024, 'KB')
color = found['Base Color']; save('hero-color', pixels(color)); normal = found.get('Normal')
if normal: save('hero-normal', pixels(normal))
shine = next((v for k, v in found.items() if 'pecular' in k or 'ough' in k), None); c = pixels(color); g = pixels(shine)[..., :3].mean(-1) if shine else np.full(c.shape[:2], .2)
orm = np.ones_like(c); orm[..., 1] = np.clip(.82 - g * .75, .28, 1); orm[..., 2] = np.clip((g - .22) * 2.2, 0, .75); save('hero-orm', orm, 1024)
for m in {m for o in meshes for m in o.data.materials}: m.node_tree.nodes.clear()
bpy.ops.export_scene.gltf(filepath=os.path.join(out, 'hero.glb'), export_format='GLB', export_yup=True, export_animations=False, export_skins=True, export_materials='NONE', export_rest_position_armature=True, export_image_format='NONE'); print('hero.glb', os.path.getsize(os.path.join(out, 'hero.glb')) // 1024, 'KB')
for n in 'Hips Spine Spine1 Spine2 Neck Head HeadTop_End RightShoulder RightArm RightForeArm RightHand RightHandMiddle1 RightHandMiddle2 RightHandIndex1 RightHandPinky1 RightHandThumb1 RightHandThumb2 RightUpLeg RightLeg RightFoot RightToeBase LeftArm'.split():
    b = arm.data.bones['mixamorig:' + n]; print(n, [round(v, 3) for v in b.head_local], 'len', round(b.length, 3))
