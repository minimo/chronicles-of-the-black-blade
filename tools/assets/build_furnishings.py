"""村や野営地に置く小物と、葉を落とした古木を1つの glb にまとめる。
使い方: blender -b -P build_furnishings.py -- 素材フォルダ 出力glb"""
import os
import sys

sys.path.append(os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
from mathutils import Matrix, Vector
import common as c

folder, output = sys.argv[sys.argv.index('--') + 1:]
# (素材, 新しい名前, 三角形の上限, 画像の大きさ)
ITEMS = [
    ('wine_barrel_01', 'barrel', 6500, 512), ('wooden_crate_01', 'crate', 1600, 512), ('wooden_bucket_01', 'bucket', 1200, 512),
    ('stone_fire_pit', 'firepit', 3400, 1024), ('wicker_basket_01', 'basket', 2400, 512), ('wooden_stool_01', 'stool', 1400, 512),
    ('WoodenTable_01', 'table', 952, 512), ('wooden_axe', 'axe', 1000, 512), ('island_tree_01', 'oldtree', 26000, 1024)
]
bpy.ops.wm.read_factory_settings(use_empty=True)
kept = []
for asset, name, limit, size in ITEMS:
    before, images = set(bpy.context.scene.objects), set(bpy.data.images)
    bpy.ops.import_scene.gltf(filepath=f'{folder}/{asset}/{asset}.gltf')
    added = [o for o in bpy.context.scene.objects if o not in before and o.type == 'MESH']
    bpy.ops.object.select_all(action='DESELECT')
    for o in added:
        o.select_set(True)
    obj = bpy.context.view_layer.objects.active = max(added, key=lambda o: len(o.data.polygons))
    if len(added) > 1:
        bpy.ops.object.join()
    obj.name = obj.data.name = name
    if name == 'oldtree':
        # 葉を落とし、枯れた巨木にする
        leaves = [i for i, m in enumerate(obj.data.materials) if m.name.endswith('_leaves')]
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='DESELECT')
        bpy.ops.object.mode_set(mode='OBJECT')
        slots = np.empty(len(obj.data.polygons), np.int32)
        obj.data.polygons.foreach_get('material_index', slots)
        obj.data.polygons.foreach_set('select', np.isin(slots, leaves))
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.delete(type='FACE')
        bpy.ops.mesh.separate(type='MATERIAL')
        bpy.ops.object.mode_set(mode='OBJECT')
        pieces = [o for o in bpy.context.selected_objects if len(o.data.polygons)]
        for piece in pieces:
            print('古木', piece.data.materials[piece.data.polygons[0].material_index].name, len(piece.data.polygons))
            c.decimate(piece, limit / len(pieces))
        bpy.ops.object.join()
        obj = bpy.context.view_layer.objects.active
        obj.name = obj.data.name = name
    else:
        c.decimate(obj, limit)
    world = obj.matrix_world.copy()
    obj.parent = None
    obj.data.transform(world)
    obj.matrix_world = Matrix()
    co = c.coordinates(obj.data)
    low, high = co.min(0), co.max(0)
    if name != 'oldtree':
        c.set_coordinates(obj.data, co - [(low[0] + high[0]) / 2, (low[1] + high[1]) / 2, low[2]])
    for image in set(bpy.data.images) - images:
        if image.size[0] > size:
            image.scale(size, size)
            image.pack()
    kept.append(obj)
    print('furnishing', name, len(obj.data.polygons), [round(float(v), 2) for v in high - low], [m.name for m in obj.data.materials], flush=True)
for o in list(bpy.context.scene.objects):
    if o not in kept:
        bpy.data.objects.remove(o)
c.export(output, image='AUTO')
print('furnishing', os.path.getsize(output) // 1024, 'KB')
