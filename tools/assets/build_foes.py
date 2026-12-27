"""人型の敵のモデルを作る。骨組みは主人公と同じ名前なので、動きも同じ手順で移せる。

使い方: blender -b -P build_foes.py -- 種類 元のglb 素材フォルダ 出力glb
種類は marauder (略奪者) か wraith (亡霊)。素材フォルダは Poly Haven から取得した物"""
import json
import os
import sys

sys.path.append(os.path.dirname(os.path.abspath(__file__)))
import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
import common as c
import humanoid as h

kind, source, folder, output = sys.argv[sys.argv.index('--') + 1:]
SCALE = {'marauder': 0.985, 'wraith': 1.12}[kind]
TRIANGLES = {'marauder': 30000, 'wraith': 26000}[kind]
random = np.random.default_rng(11)

c.reset(source)
obj = c.npc_mesh(source)
rig = next(o for o in bpy.context.scene.objects if o.type == 'ARMATURE')
rig.animation_data_clear()
rig.data.pose_position = 'REST'
for action in list(bpy.data.actions):
    bpy.data.actions.remove(action)
bpy.context.view_layer.update()
mesh = obj.data
to_world = np.array(obj.matrix_world)
world = c.coordinates(mesh) @ to_world[:3, :3].T + to_world[:3, 3]
names = [g.name for g in obj.vertex_groups]
table = h.weight_table(obj)
weight = lambda name: table[:, names.index(name)]
images = {i.name: i for i in bpy.data.images}
base_image, orm_image = images['rig_basecolor'], images['rig_metallic-rig_roughness']
size = base_image.size[0]
color, orm = c.read_image(base_image), c.read_image(orm_image)
rgb = color[..., :3]
hue, saturation, value = c.hsv(rgb)
gray = rgb.mean(-1)


def paint(material_name, base, metalness, roughness):
    material = bpy.data.materials.new(material_name)
    material.use_nodes = True
    shader = next(n for n in material.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    shader.inputs['Base Color'].default_value = (*base, 1)
    shader.inputs['Metallic'].default_value = metalness
    shader.inputs['Roughness'].default_value = roughness
    return material


def attach(item, bones, points):
    """骨に従う部品として、体のモデルへ加える。bones は骨の名前か、骨ごとの頂点の重み"""
    c.set_coordinates(item.data, points @ np.linalg.inv(to_world)[:3, :3].T + np.linalg.inv(to_world)[:3, 3])
    item.parent = None
    item.matrix_world = obj.matrix_world
    item.vertex_groups.clear()
    for bone, weights in ({bones: [1.0] * len(points)} if isinstance(bones, str) else bones).items():
        group = item.vertex_groups.new(name=bone)
        for i, weight in enumerate(weights):
            if weight > 0:
                group.add([i], weight, 'REPLACE')
    return item


def join(items):
    bpy.ops.object.select_all(action='DESELECT')
    for item in (*items, obj):
        item.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.join()


def frame(x, y, z):
    return np.stack([x, y, z], 1)


def new_object(name, vertices, faces, uvs=None, material=None):
    data = bpy.data.meshes.new(name)
    data.from_pydata([tuple(map(float, v)) for v in vertices], [], faces)
    if uvs is not None:
        layer = data.uv_layers.new(name=mesh.uv_layers.active.name)
        for loop in data.loops:
            layer.data[loop.index].uv = uvs[loop.vertex_index]
    if material:
        data.materials.append(material)
    data.shade_smooth()
    item = bpy.data.objects.new(name, data)
    bpy.context.scene.collection.objects.link(item)
    return item


def marauder():
    big = 1.07
    h.rebuild_torso(obj, rig, world, (1.04, 1.168, 1.296, 1.40), scale=big)
    hands = {}
    for side, fingers in (('Left', (0.315, -0.179, -0.932)), ('Right', (-0.286, -0.175, -0.942))):
        grip, palm = h.close_hand(rig, world, weight(side + 'Hand'), side, fingers, 1.22)
        f = h.unit(fingers)
        # 柄は手のひらの幅に沿う。親指の側が前 (-Y)
        handle = h.unit(np.cross(f, palm))
        handle *= -np.sign(handle[1])
        hands[side] = grip, handle, f, palm

    # 毛皮、革、肌を、煤と泥で汚れた色へ
    skin = c.smoothstep(0.34, 0.5, saturation) * ((hue > 8) & (hue < 30)) * c.smoothstep(0.42, 0.6, value)
    muted = gray[..., None] + (rgb - gray[..., None]) * 0.62
    grime = np.clip(muted, 0, 1) ** 1.12 * 0.86 * np.array([0.98, 0.97, 0.95])
    color[..., :3] = c.mix(grime, np.clip(rgb, 0, 1) ** 1.1 * np.array([0.86, 0.8, 0.76]), skin)
    c.write_image(base_image, color)
    c.set_coordinates(mesh, world @ np.linalg.inv(to_world)[:3, :3].T + np.linalg.inv(to_world)[:3, 3])
    c.decimate(obj, TRIANGLES)

    # 曲刀。元の向きは長い方が Z、握りは下端
    before = set(bpy.context.scene.objects)
    bpy.ops.import_scene.gltf(filepath=f'{folder}/wooden_handle_saber/wooden_handle_saber.gltf')
    saber = next(o for o in bpy.context.scene.objects if o not in before and o.type == 'MESH')
    points = c.coordinates(saber.data) @ np.array(saber.matrix_world)[:3, :3].T
    points -= [np.median(points[:, 0]), 0, points[:, 2].min()]
    grip, handle, f, palm = hands['Right']
    low = points[points[:, 2] < 0.12]
    points -= [0, np.median(low[:, 1]), 0.075]
    edge = h.unit(np.cross(handle, palm))
    edge *= np.sign(edge @ f) or 1
    # 刃は指の付け根の向きへ、切っ先は柄の先 (体の前) へ向ける
    out = np.cross(edge, handle)
    curve = np.sign(np.median(points[(points[:, 2] > 0.3) & (points[:, 2] < 0.6), 1])) or 1
    points = grip + points @ frame(out, edge * -curve, handle).T * 1.02
    attach(saber, 'RightHand', points)

    # 板を継いだ丸盾。左の前腕に留める
    grip, handle, f, palm = hands['Left']
    planks, iron = paint('shield_wood', (0.105, 0.07, 0.045), 0, 0.86), paint('shield_iron', (0.13, 0.125, 0.12), 0.9, 0.52)
    pieces = [*round_shield(planks, iron)]
    elbow, wrist = h.joint(rig, 'LeftForeArm'), h.joint(rig, 'LeftHand')
    arm = h.unit(wrist - elbow)
    outward = -palm
    outward = h.unit(outward - arm * outward.dot(arm))
    center = wrist - arm * 0.06 + outward * 0.1
    basis = frame(np.cross(arm, outward), arm, outward)
    for piece in pieces:
        attach(piece, 'LeftForeArm', center + c.coordinates(piece.data) @ basis.T)
    for texture in bpy.data.images:
        if texture.size[0] > 1024 and 'rig_' not in texture.name:
            texture.scale(1024, 1024)
            texture.pack()
    join([saber, *pieces])
    grip, handle, f, _ = hands['Right']
    return {'grip': grip - h.joint(rig, 'RightHand'), 'handle': handle, 'finger': f, 'left': hands['Left'][2], 'leftHandle': hands['Left'][1]}


def round_shield(planks, iron):
    """半径 0.34m の丸盾。x と y が板の面、z が外側"""
    radius, count = 0.34, 7
    width = radius * 2 / count
    for i in range(count):
        x = -radius + width * (i + 0.5)
        steps = 14
        vertices, faces = [], []
        for side in (0, 1):
            for j in range(steps + 1):
                for edge in (-1, 1):
                    px = x + edge * (width / 2 - 0.0025)
                    reach = np.sqrt(max(radius ** 2 - px ** 2, 0.0004)) * (1 + random.normal() * 0.004)
                    py = -reach + 2 * reach * j / steps
                    dome = 0.055 * (1 - (px ** 2 + py ** 2) / radius ** 2)
                    vertices.append((px, py, dome + (0.009 if side else -0.009) + random.normal() * 0.0008 + (i % 2) * 0.0018))
        row = (steps + 1) * 2
        for j in range(steps):
            a = j * 2
            faces += [(row + a, row + a + 1, row + a + 3, row + a + 2), (a + 1, a, a + 2, a + 3)]
            faces += [(a, row + a, row + a + 2, a + 2), (row + a + 1, a + 1, a + 3, row + a + 3)]
        faces += [(0, 1, row + 1, row), (row - 2, row * 2 - 2, row * 2 - 1, row - 1)]
        yield new_object(f'plank{i}', vertices, faces, [(v[0], v[1]) for v in vertices], planks)
    # 縁の鉄輪と、中央の半球
    for name, ring in (
        ('rim', [(radius - 0.012, 0.014), (radius + 0.009, 0.011), (radius + 0.009, -0.013), (radius - 0.012, -0.012)]),
        ('boss', [(0.112, 0.054), (0.1, 0.066), (0.078, 0.068), (0.066, 0.094), (0.04, 0.116), (0.002, 0.123)])
    ):
        segments = 36
        vertices = [(np.cos(t) * r, np.sin(t) * r, z) for r, z in ring for t in np.linspace(0, 2 * np.pi, segments, endpoint=False)]
        loops = len(ring) if name == 'rim' else len(ring) - 1
        faces = [
            (k * segments + i, k * segments + (i + 1) % segments, (k + 1) % len(ring) * segments + (i + 1) % segments, (k + 1) % len(ring) * segments + i)
            for k in range(loops) for i in range(segments)
        ]
        item = new_object(name, vertices, faces, [(v[0], v[1]) for v in vertices], iron)
        solid = bmesh.new()
        solid.from_mesh(item.data)
        bmesh.ops.recalc_face_normals(solid, faces=solid.faces)
        solid.to_mesh(item.data)
        solid.free()
        if name == 'boss' and item.data.polygons[-1].normal.z < 0:
            item.data.flip_normals()
        yield item


def wraith():
    """角の冠を戴く亡霊。色を失った体に、足元まで垂れる裂けた布を足す。透ける質感と揺れは描画側で付ける"""
    h.rebuild_torso(obj, rig, world, (1.0, 1.094, 1.211, 1.32), scale=1.0)
    pale = np.clip(gray, 0, 1)[..., None] * np.array([0.86, 0.92, 1.0])
    color[..., :3] = c.mix(rgb, pale, np.full(gray.shape, 0.86))
    # 顔は闇に沈め、目だけが光って見えるようにする
    front = world[:, 1] < 0.012
    away = np.hypot(world[:, 0] / 0.085, (world[:, 2] - 1.505) / 0.125)
    face = front * (1 - c.smoothstep(0.72, 1.0, away))
    shade = np.clip(c.paint_mask(mesh, face.astype(np.float32), size), 0, 1)
    color[..., :3] *= 1 - 0.95 * shade[..., None]
    c.write_image(base_image, color)
    c.set_coordinates(mesh, world @ np.linalg.inv(to_world)[:3, :3].T + np.linalg.inv(to_world)[:3, 3])
    c.decimate(obj, TRIANGLES)
    # 宙に浮く亡霊なので脚は無い。布の隙間から見えないように取り除く
    legs = {g.index for g in obj.vertex_groups if any(part in g.name for part in ('Leg', 'Foot', 'Toe'))}
    leg = {v.index for v in mesh.vertices if sum(g.weight for g in v.groups if g.group in legs) > 0.6}
    edit = bmesh.new()
    edit.from_mesh(mesh)
    bmesh.ops.delete(edit, geom=[f for f in edit.faces if all(v.index in leg for v in f.verts)], context='FACES')
    edit.to_mesh(mesh)
    edit.free()
    # 布を垂らす骨。体の傾きには従わず、描画側が揺らす
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='EDIT')
    inverse = rig.matrix_world.inverted()
    bone = rig.data.edit_bones.new('Shroud')
    bone.head, bone.tail = inverse @ Vector((0, 0.015, 1.0)), inverse @ Vector((0, 0.015, 0.4))
    bone.parent = next(b for b in rig.data.edit_bones if b.name.endswith('Hips')).parent
    bpy.ops.object.mode_set(mode='OBJECT')

    shroud = paint('shroud', (0.12, 0.13, 0.15), 0, 0.95)
    strips = []
    for layer, (count, waist, flare, top) in enumerate(((17, 0.15, 0.36, 1.0), (13, 0.17, 0.44, 0.94))):
        for i in range(count):
            angle = (i + random.uniform(-0.3, 0.3) + layer * 0.5) / count * 2 * np.pi
            length = random.uniform(0.82, 1.08) * (top - 0.02)
            wide = 2 * np.pi * waist / count * random.uniform(1.25, 1.7)
            rows, columns = 16, 4
            vertices, uvs, faces = [], [], []
            twist = random.uniform(-0.35, 0.35)
            for j in range(rows + 1):
                t = j / rows
                away = waist + (flare - waist) * t ** 0.8 + np.sin(t * 5 + i) * 0.018
                half = wide / 2 * (1 + t * 0.9) * (1 - 0.62 * t ** 5)
                for k in range(columns + 1):
                    s = k / columns * 2 - 1
                    a = angle + twist * t + s * half / away
                    ripple = np.sin(s * 5 + i * 1.7 + t * 3) * 0.02 * t
                    z = top - length * t - abs(s) ** 1.5 * 0.05 * t * random.uniform(0.2, 1.6)
                    vertices.append((np.sin(a) * (away + ripple), -np.cos(a) * (away + ripple) * 0.86 + 0.015, z))
                    uvs.append((k / columns, 1 - t))
            for j in range(rows):
                for k in range(columns):
                    a = j * (columns + 1) + k
                    faces.append((a, a + 1, a + columns + 2, a + columns + 1))
            item = new_object(f'strip{layer}_{i}', vertices, faces, uvs, shroud)
            hang = [min(1.0, j / rows / 0.3) for j in range(rows + 1) for _ in range(columns + 1)]
            attach(item, {'Hips': [1 - w for w in hang], 'Shroud': hang}, np.array(vertices))
            strips.append(item)
    join(strips)
    return {'grip': np.zeros(3), 'handle': np.array([0, -1.0, 0]), 'finger': h.unit((-0.223, -0.113, -0.968)), 'left': h.unit((0.267, -0.141, -0.953)), 'leftHandle': np.array([0, -1.0, 0])}


hand = {'marauder': marauder, 'wraith': wraith}[kind]()
for texture in bpy.data.images:
    limit = 2048 if kind == 'marauder' else 1024
    if texture.size[0] > limit:
        texture.scale(limit, limit)
        texture.pack()
root = rig
while root.parent:
    root = root.parent
root.matrix_world = Matrix.Scale(SCALE, 4) @ root.matrix_world
bpy.context.view_layer.update()
rig.data.pose_position = 'POSE'
for bone in rig.pose.bones:
    bone.matrix_basis = Matrix()
c.export(output)
# 手の寸法を、動きを作るスクリプトへ渡す。座標は glTF (Y が上、正面 +Z)
turned = {k: [round(float(x), 4), round(float(z), 4), round(float(-y), 4)] for k, (x, y, z) in hand.items()}
turned['grip'] = [round(v * SCALE, 4) for v in turned['grip']]
json.dump(turned, open(output.replace('.glb', '.json'), 'w'))
print(kind, len(mesh.polygons), os.path.getsize(output) // 1024, 'KB', turned)
