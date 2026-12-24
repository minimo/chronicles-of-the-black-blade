"""Mixamo の FBX を、動きを読み取れる glb に直す。

使い方: blender -b -P convert_fbx.py -- FBXのフォルダ 出力フォルダ [全体の分割数 担当番号]
"""
import os
import re
import sys

import bpy

folder, output, *split = sys.argv[sys.argv.index('--') + 1:]
count, turn = (int(x) for x in split) if split else (1, 0)
paths = sorted(os.path.join(root, name) for root, _, names in os.walk(folder) for name in names if name.endswith('.fbx'))
for path in paths[turn::count]:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=path)
    name = re.sub(r'[^a-z0-9]+', '_', os.path.basename(path)[:-4].lower()).strip('_')
    bpy.data.actions[0].name = name
    bpy.ops.export_scene.gltf(
        filepath=os.path.join(output, name + '.glb'), export_animation_mode='ACTIVE_ACTIONS', export_rest_position_armature=True,
        export_optimize_animation_size=False, export_force_sampling=True, export_frame_range=False
    )
