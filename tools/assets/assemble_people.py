"""配信用のモデルから住人の編集用シーンを作る。実行方法は docs/ASSETS.md を参照。"""
import json
import math
from pathlib import Path
import sys
from tempfile import TemporaryDirectory

import bpy
import numpy as np
from mathutils import Quaternion

sys.path.insert(0, str(Path(__file__).resolve().parent))
from blender_motions import BoneSpace
from common import reset, smoothstep
from motion_file import MotionFile
from gltf_motion import Rig
from people_glb import write_glb
from people_heads import BODIES, HEADS, BODY_MATERIAL, HEAD_MATERIAL

ROOT = Path(__file__).resolve().parents[2]
ASSETS = ROOT / 'public/assets'
MODELS = ASSETS / 'models'
FACES = json.loads((ROOT / 'data/villagerHeads.json').read_text())


def load_model(path):
    before = set(bpy.context.scene.objects)
    bpy.ops.import_scene.gltf(filepath=str(path), merge_vertices=True, disable_bone_shape=True)
    added = set(bpy.context.scene.objects) - before
    rig, = [o for o in added if o.type == 'ARMATURE']
    mesh, = [o for o in added if o.parent == rig and o.type == 'MESH']
    return rig, mesh


def base_model(kind):
    """体、元の頭、手道具を分ける。体のメッシュと骨格は同じ体格の住人で共有する。"""
    rig, mesh = load_model(MODELS / f'{kind}.glb')
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active = mesh
    mesh.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.separate(type='MATERIAL')
    bpy.ops.object.mode_set(mode='OBJECT')
    parts = {}
    for part in rig.children:
        material, = part.data.materials
        parts[material.name.split('.')[0]] = part
    torso, head = parts.pop(BODY_MATERIAL), parts.pop(HEAD_MATERIAL)
    rig.data.name = f'{kind} / skeleton'
    torso.data.name = f'{kind} / body'
    torso.active_material.name = f'{kind} / clothes'
    rig.data.display_type = 'STICK'
    return rig, torso, head, list(parts.values())


def fitted_part(folder, name, base, rig):
    """単体の頭や仕事着には骨がない。ゲームと同様に体の逆バインド行列で読み込む。"""
    part = Rig(MODELS / folder / f'{name}.glb')
    doc = part.json
    skin = base.json['skins'][0]
    inverse = base.accessor(skin['inverseBindMatrices']).astype('<f4')
    doc.update(nodes=base.nodes, scenes=base.json['scenes'],
               skins=[dict(skin, inverseBindMatrices=len(doc['accessors']))])
    doc['accessors'].append(dict(bufferView=len(doc['bufferViews']), componentType=5126,
                                 count=len(inverse), type='MAT4'))
    doc['bufferViews'].append(dict(buffer=0, byteOffset=len(part.binary), byteLength=inverse.nbytes))
    with TemporaryDirectory() as folder:
        path = Path(folder) / f'{name}.glb'
        write_glb(path, doc, part.binary + inverse.tobytes())
        temporary, mesh = load_model(path)
    mesh.parent = rig
    mesh.modifiers[0].object = rig
    bpy.data.objects.remove(temporary, do_unlink=True)
    return mesh


def idle_pose(rig, kind, clip='idle'):
    """モーションの編集シーンと同じ変換で、待機の最初の姿勢を取る。"""
    motions = MotionFile(ASSETS / 'motions' / f'{kind}.bin')
    space = BoneSpace(rig, motions, rig.matrix_world)
    for bone, prop, values in space.decode(motions.samples(clip)[:1]):
        setattr(bone, prop, values[0])


def dye_clothes(torso, person, dye):
    """VillagerSkin の染め分けを編集用の画像に焼く。元の材質と画像は共有のまま残す。"""
    material = torso.active_material.copy()
    material.name = f'{person} / clothes'
    torso.material_slots[0].link = 'OBJECT'
    torso.active_material = material
    shader = next(n for n in material.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    texture = shader.inputs['Base Color'].links[0].from_node
    image = texture.image.copy()
    image.name = f'{person} / dye'
    texture.image = image
    image.scale(1024, 1024)
    pixels = np.empty((1024, 1024, 4), np.float32)
    image.pixels.foreach_get(pixels.ravel())
    rgb = pixels[..., :3]
    shade = rgb @ np.array([0.3, 0.6, 0.1], np.float32)
    even = smoothstep(0.62, 0.82, rgb[..., 1] / np.maximum(rgb[..., 0], 0.001))
    bright = smoothstep(0.1, 0.19, shade)
    cloth = even * (1 - smoothstep(0.24, 0.42, shade))
    leather = (1 - even) * (1 - bright)

    def tint(color):
        value = np.array([color >> 16, color >> 8 & 255, color & 255]) / 255
        return np.where(value <= 0.04045, value / 12.92, ((value + 0.055) / 1.055) ** 2.4)

    rgb += cloth[..., None] * (tint(dye['cloth']) * np.clip(shade * 7 + 0.12, 0, 1.5)[..., None] - rgb)
    rgb += ((1 - even) * bright)[..., None] * rgb * (np.array(FACES[person]['skin']) - 1)
    rgb += leather[..., None] * (tint(dye['leather']) * np.clip(shade * 11 + 0.1, 0, 1.5)[..., None] - rgb)
    image.pixels.foreach_set(pixels.ravel())
    image.update()
    image.pack()


def organize(collection, obj, name):
    obj.name = name
    for old in list(obj.users_collection):
        old.objects.unlink(obj)
    collection.objects.link(obj)


def assemble(people, output):
    if output.exists():
        raise FileExistsError(f'編集済みのファイルを保護するため、別の出力先を指定してください: {output}')
    if set(people) != set(BODIES) | set(HEADS) or set(FACES) != set(HEADS):
        raise ValueError('people.ts、people_heads.py、villagerHeads.json の住人が一致しません')
    reset()
    scene = bpy.context.scene
    scene.name = '住人'
    for row, kind in enumerate(BODIES):
        base = Rig(MODELS / f'{kind}.glb')
        original, body, own_head, fixtures = base_model(kind)
        idle_pose(original, kind)
        origin, scale = original.location.copy(), original.scale.copy()
        group = bpy.data.collections.new(kind)
        scene.collection.children.link(group)
        members = [kind] + [key for key, spec in HEADS.items() if spec['body'] == kind]
        for column, person in enumerate(members):
            info = people[person]
            if info['model'] != kind:
                raise ValueError(f'{person} の体格が people.ts と一致しません')
            collection = bpy.data.collections.new(f"{info['name']}  /  {info['role']}")
            group.children.link(collection)
            if person == kind:
                rig, torso, head = original, body, own_head
                for part in fixtures:
                    organize(collection, part, f'{person} / tool')
                    part.hide_set(True)
                    part.hide_render = True
            else:
                rig = original.copy()
                head = fitted_part('heads', person, base, rig)
                if 'outfit' in info:
                    torso = fitted_part('outfits', info['outfit'], base, rig)
                    torso.data.name = torso.active_material.name = f'{person} / clothes'
                    rig.location = origin
                    rig.scale = scale
                    bpy.context.view_layer.update()
                    idle_pose(rig, kind, 'idle_' + info['outfit'])
                else:
                    torso = body.copy()
                    torso.parent = rig
                    torso.modifiers[0].object = rig
                    dye_clothes(torso, person, info['dye'])
            organize(collection, rig, f'{person} / rig')
            organize(collection, torso, f'{person} / body')
            organize(collection, head, f'{person} / head')
            head.data.name = head.active_material.name = head.name
            rig.show_in_front = True
            rig.hide_set(True)
            rig.location = origin
            rig.location.x += (column - (len(members) - 1) / 2) * 1.3
            rig.location.z -= row * 2.2
            rig.scale = scale * info.get('size', 1)
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active = None
    bpy.context.view_layer.update()
    show_colors()
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type == 'VIEW_3D':
                space = area.spaces.active
                space.overlay.show_floor = False
                space.overlay.show_axis_x = space.overlay.show_axis_y = False
                space.shading.color_type = 'TEXTURE'
                if screen == bpy.context.screen:
                    space.shading.type = 'MATERIAL'
                view = space.region_3d
                view.view_perspective = 'ORTHO'
                view.view_rotation = Quaternion((1, 0, 0), math.pi / 2)
                view.view_location = (0, 0, -2.35)
                view.view_distance = 9
    bpy.ops.outliner.orphans_purge(do_recursive=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(output), compress=True)


def show_colors():
    # ソリッド表示でも法線画像でなく服と顔の色を見せる
    for material in bpy.data.materials:
        if material.users and material.node_tree:
            nodes = material.node_tree.nodes
            shader = next(n for n in nodes if n.type == 'BSDF_PRINCIPLED')
            nodes.active = shader.inputs['Base Color'].links[0].from_node


if __name__ == '__main__':
    source, output = sys.argv[sys.argv.index('--') + 1:]
    assemble(json.loads(Path(source).read_text()), Path(output).resolve())
