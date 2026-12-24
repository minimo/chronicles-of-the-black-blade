"""岩、草、武具、砦を1つの glb にまとめ、岩の凸包を JSON に書き出す。
使い方: blender -b -P build_props.py -- 素材フォルダ 出力フォルダ 凸包json"""
import json
import os
import sys

sys.path.append(os.path.dirname(os.path.abspath(__file__)))
import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
import common as c

folder, output, hull_path = sys.argv[sys.argv.index('--') + 1:]

# 出力名: [(素材, 元の名前の一部, 新しい名前, 三角形の上限)]
SETS = {
    'rocks': [('rock_moss_set_01', f'rock0{i}', f'rock{i - 1}', 2600) for i in range(1, 7)] +
             [('rock_moss_set_02', f'rock{i:02d}', f'rock{i - 1}', 1500) for i in range(7, 14)],
    'plants': [('grass_medium_01', f'{n}_LOD0', f'grass{i}', 330) for i, n in enumerate(['tall_a', 'tall_b', 'tall_c', 'mid_b', 'mid_a'])] +
              [('grass_medium_02', f'medium_02_{n}', f'dry{i}', 420) for i, n in enumerate(['a', 'b', 'e'])] +
              [('fern_02', f'fern_02_{n}', f'fern{i}', 1200) for i, n in enumerate('abcd')] +
              [('shrub_02', f'shrub_02_{n}', f'shrub{i}', 3200) for i, n in enumerate('abd')],
    'arms': [('antique_estoc', 'estoc', 'sword', 5000), ('kite_shield', 'body', 'shield_body', 2400),
             ('kite_shield', 'metal_trim', 'shield_trim', 2108), ('kite_shield', 'clamps_and_bolts', 'shield_clamps', 2600)],
    'ruins': [('modular_fort_01', 'tower_round', 'tower', 6000), ('modular_fort_01', 'wall_thin_straight_02', 'curtain', 3000),
              ('modular_fort_01', 'wall_thin_gate_01', 'gate', 3000), ('gothic_statue', 'statue', 'statue', 12000),
              ('dead_tree_trunk_02', 'trunk', 'log', 3500), ('tree_stump_01', 'stump', 'stump', 3000)]
}
HULL_DIRECTIONS = 60
hulls = {}
for output_name, items in SETS.items():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    kept = []
    for asset in dict.fromkeys(i[0] for i in items):
        before = set(bpy.context.scene.objects)
        bpy.ops.import_scene.gltf(filepath=f'{folder}/{asset}/{asset}.gltf')
        added = [o for o in bpy.context.scene.objects if o not in before and o.type == 'MESH']
        if output_name == 'plants':
            c.attach_alpha(folder, asset, added)
        for _, part, name, limit in (i for i in items if i[0] == asset):
            source = next(o for o in added if part in o.name and o not in kept)
            source.name = source.data.name = name
            c.decimate(source, limit)
            kept.append(source)
    for o in list(bpy.context.scene.objects):
        if o not in kept:
            bpy.data.objects.remove(o)
    for o in kept:
        world = o.matrix_world.copy()
        if output_name != 'arms':
            world.translation = Vector()
        o.parent = None
        o.data.transform(world)
        o.matrix_world = Matrix()
        co = c.coordinates(o.data)
        low, high = co.min(0), co.max(0)
        # 盾の部品どうしの位置関係は保つ。ほかは足元の中央を原点にする
        if output_name != 'arms':
            co -= [(low[0] + high[0]) / 2, (low[1] + high[1]) / 2, low[2]]
            c.set_coordinates(o.data, co)
        if output_name == 'rocks':
            solid = bmesh.new()
            solid.from_mesh(o.data)
            bmesh.ops.convex_hull(solid, input=solid.verts, use_existing_faces=False)
            shell = bpy.data.meshes.new('hull')
            loose = [v for v in solid.verts if not v.link_faces]
            bmesh.ops.delete(solid, geom=loose, context='VERTS')
            solid.to_mesh(shell)
            solid.free()
            corners = c.coordinates(shell)
            # 球面上の均等な方向ごとに最も外側の頂点を選び、点数を抑える
            k = np.arange(HULL_DIRECTIONS)
            up = 1 - 2 * (k + 0.5) / HULL_DIRECTIONS
            ring = np.sqrt(1 - up ** 2)
            directions = np.stack([np.cos(k * 2.39996) * ring, np.sin(k * 2.39996) * ring, up], 1)
            points = corners[np.unique((corners @ directions.T).argmax(0))]
            # glTF と同じ座標系 (Y が上) で書き出す
            hulls[o.name] = [[round(float(x), 3), round(float(z), 3), round(float(-y), 3)] for x, y, z in points]
            bpy.data.meshes.remove(shell)
        size = high - low
        print(output_name, o.name, len(o.data.polygons), [round(float(v), 2) for v in size], [round(float(v), 2) for v in low])
    c.export(f'{output}/{output_name}.glb', image='AUTO')
    print('==', output_name, os.path.getsize(f'{output}/{output_name}.glb') // 1024, 'KB')
json.dump(hulls, open(hull_path, 'w'), separators=(',', ':'))
print('hulls', {k: len(v) for k, v in hulls.items()})
