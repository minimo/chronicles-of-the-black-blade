"""Blender で住人4体の動きを編集する。使い方は docs/ASSETS.md を参照。"""
from pathlib import Path
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from assemble_people import ASSETS, base_model, organize, show_colors
from blender_motions import BoneSpace, FPS, make_action, read_action
from common import reset
from motion_file import MotionFile
from people_heads import BODIES

PREVIEW = {'merchant': 'talk', 'smith': 'work', 'keeper': 'walk', 'herbalist': 'draw'}


def source(kind):
    if kind not in BODIES:
        raise ValueError(kind)
    return MotionFile(ASSETS / 'motions' / f'{kind}.bin')


def build(path):
    if path.exists():
        raise FileExistsError(path)
    reset()
    scene = bpy.context.scene
    scene.name = '住人の動き'
    scene.render.fps = FPS
    scene.frame_end = 10 * FPS
    for index, kind in enumerate(BODIES):
        motions = source(kind)
        rig, body, head, props = base_model(kind)
        group = bpy.data.collections.new(kind)
        scene.collection.children.link(group)
        for obj, part in [(rig, 'rig'), (body, 'body'), (head, 'head')]:
            organize(group, obj, f'{kind} / {part}')
        for prop in props:
            organize(group, prop, f'{kind} / tool')
        # 横に並べるための移動は、ゲームに書き戻す腰の座標から除く
        rig['bind'] = [v for row in rig.matrix_world for v in row]
        space = BoneSpace(rig, motions, rig.matrix_world)
        actions = {name: make_action(rig, space, motions, kind, name) for name in motions.clips}
        animation = rig.animation_data_create()
        animation.action = actions[PREVIEW[kind]]
        animation.action_slot = animation.action.slots[0]
        rig.location.x += (index - 1.5) * 1.6
        rig.show_in_front = False
    show_colors()
    bpy.ops.object.select_all(action='DESELECT')
    rig.select_set(True)
    bpy.context.view_layer.objects.active = rig
    scene.frame_set(1)
    for area in bpy.context.screen.areas:
        if area.type == 'VIEW_3D':
            space = area.spaces.active
            space.overlay.show_overlays = False
            space.shading.color_type = 'TEXTURE'
            view = space.region_3d
            view.view_perspective = 'ORTHO'
            view.view_rotation = Vector((0.25, -1, 0.2)).to_track_quat('Z', 'Y')
            view.view_location = (0, 0, 0.95)
            view.view_distance = 5
        elif area.type == 'DOPESHEET_EDITOR':
            area.ui_type = 'DOPESHEET'
            area.spaces.active.mode = 'ACTION'
    bpy.ops.outliner.orphans_purge(do_recursive=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(path), compress=True)


def export(kind, names, path):
    motions = source(kind)
    rig = bpy.context.scene.objects[f'{kind} / rig']
    for name in names:
        read_action(rig, motions, kind, name)
    with path.open('xb') as file:
        file.write(motions.data)


if __name__ == '__main__':
    command, *args = sys.argv[sys.argv.index('--') + 1:]
    if command == 'build':
        output, = args
        build(Path(output).resolve())
    elif command == 'check':
        for kind in BODIES:
            motions = source(kind)
            rig = bpy.context.scene.objects[f'{kind} / rig']
            for name in motions.clips:
                before = motions.samples(name).tobytes()
                read_action(rig, motions, kind, name)
                if before != motions.samples(name).tobytes():
                    raise ValueError(f'{kind} / {name} がゲーム用のデータと異なります')
            print(kind, len(motions.clips), '本が一致')
    elif command == 'export':
        kind, name, *others, output = args
        export(kind, [name, *others], Path(output))
    else:
        raise ValueError(command)
