"""村人のモデルを作る。骨組みは主人公と同じ名前なので、動きも同じ手順で移せる。

使い方: blender -b -P build_people.py -- 名前 元のglb 素材フォルダ 出力glb
名前は merchant (商人)、smith (鍛冶屋)、keeper (灯守)、herbalist (薬草摘み)。素材フォルダは Poly Haven から取得した物"""
import json
import os
import sys

sys.path.append(os.path.dirname(os.path.abspath(__file__)))
import bmesh
import bpy
import numpy as np
from mathutils import Matrix
import common as c
import humanoid as h

kind, source, folder, output = sys.argv[sys.argv.index('--') + 1:]
SCALE = {'merchant': 0.97, 'smith': 1.0, 'keeper': 1.02, 'herbalist': 1.08}[kind]
TRIANGLES = 24000
BASE_SIZE, DETAIL_SIZE = 2048, 1024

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


def between(low, high, soft=8):
    """色相が low から high の範囲にあるか。境目は soft 度でぼかす"""
    span = (high - low) % 360
    away = (hue - low) % 360
    return np.clip(np.minimum(away / soft, (span - away) / soft), 0, 1)


def mask(values):
    return np.clip(c.paint_mask(mesh, values.astype(np.float32), size) * 1.5 - 0.2, 0, 1)


def dye(target, amount, tint, brightness=1.0):
    """明暗を残して tint の色に染める"""
    return c.mix(target, np.clip(value[..., None] * brightness, 0, 1) * np.array(tint), amount)


def open_hand(side):
    """開いた手の、指の向きと、柄を握るとした場合の向き"""
    wrist = h.joint(rig, side + 'Hand')
    points = world[weight(side + 'Hand') > 0.6]
    away = np.linalg.norm(points - wrist, axis=1)
    finger = h.unit(points[away > np.percentile(away, 70)].mean(0) - wrist)
    handle = np.array([0, -1.0, 0])
    return finger, h.unit(handle - finger * finger.dot(handle))


def closed_hand(side, size):
    finger, _ = open_hand(side)
    grip, palm = h.close_hand(rig, world, weight(side + 'Hand'), side, finger, size)
    handle = h.unit(np.cross(finger, palm))
    return grip, handle * -np.sign(handle[1]), finger, palm


def crown(center, base, felt):
    """つばの布と同じ色の、丸い帽子の山"""
    layer = np.empty(len(mesh.loops) * 2, np.float32)
    mesh.uv_layers.active.data.foreach_get('uv', layer)
    corners = np.empty(len(mesh.loops), np.int32)
    mesh.loops.foreach_get('vertex_index', corners)
    chosen = layer.reshape(-1, 2)[felt[corners]]
    # 飾りの葉を避け、布の画像のうち、周りまで色のそろっている所を使う
    window = 14
    pixel = np.clip((chosen * size).astype(int), window, size - window - 1)

    def unevenness(x, y):
        area = color[y - window:y + window, x - window:x + window, :3]
        return area.std((0, 1)).sum() + max(0, 0.12 - area.mean()) * 3 + max(0, area.mean() - 0.3) * 3
    patch = chosen[int(np.argmin([unevenness(x, y) for x, y in pixel]))]
    rows, columns = 10, 28
    vertices, uvs, faces = [], [], []
    for i in range(rows + 1):
        # 1段目は、切り口を隠すためにつばの奥まで下ろす
        t = max(0, i - 1) / (rows - 1)
        skirt = 0.055 if i == 0 else 0
        radius = 0.107 * np.cos(t * np.pi / 2) ** 0.55
        for j in range(columns):
            angle = j / columns * 2 * np.pi
            dent = 1 + 0.03 * np.sin(angle * 2 + 1) * t
            vertices.append((center[0] + np.sin(angle) * radius * dent, center[1] + np.cos(angle) * radius * 1.12, base - 0.01 - skirt + 0.115 * np.sin(t * np.pi / 2) + 0.006 * np.sin(angle * 3) * t))
            uvs.append((patch[0] + np.sin(angle) * 0.004 * (1 - t), patch[1] + np.cos(angle) * 0.004 * (1 - t)))
    for i in range(rows):
        for j in range(columns):
            following = (j + 1) % columns
            faces.append((i * columns + following, i * columns + j, (i + 1) * columns + j, (i + 1) * columns + following))
    data = bpy.data.meshes.new('crown')
    data.from_pydata([tuple(map(float, v)) for v in vertices], [], faces)
    uv = data.uv_layers.new(name=mesh.uv_layers.active.name)
    for loop in data.loops:
        uv.data[loop.index].uv = uvs[loop.vertex_index]
    data.materials.append(mesh.materials[0])
    data.shade_smooth()
    item = bpy.data.objects.new('crown', data)
    bpy.context.scene.collection.objects.link(item)
    return item, 'Head', np.array(vertices)


heights = [h.joint(rig, name)[2] for name in h.SPINE]
big = h.joint(rig, 'Head')[2] / 1.5
print(kind, '背骨の高さ', [round(float(v), 3) for v in heights], '頭', round(float(h.joint(rig, 'Head')[2]), 3))
h.rebuild_torso(obj, rig, world, [v + 0.06 * big for v in heights], scale=big)

skin_area = mask(np.minimum(1, weight('Head') + weight('neck') + weight('LeftHand') + weight('RightHand') + weight('LeftForeArm') + weight('RightForeArm')))
skin = skin_area * c.smoothstep(0.2, 0.34, saturation) * between(8, 40) * c.smoothstep(0.42, 0.6, value)
hands = {}
# 体に加える部品。(物, 従う骨, 頂点の座標)
props = []
cut = None

if kind == 'merchant':
    out = c.mix(rgb, gray[..., None] + (rgb - gray[..., None]) * 0.7, np.ones_like(gray))
    out = dye(out, between(62, 150) * c.smoothstep(0.2, 0.4, saturation), (0.52, 0.42, 0.22), 1.0)
    out = np.clip(out, 0, 1) ** 1.08
elif kind == 'smith':
    out = np.clip((gray[..., None] + (rgb - gray[..., None]) * 0.6) * 1.35, 0, 1)
    leather = (1 - skin) * between(8, 45) * c.smoothstep(0.3, 0.5, saturation)
    out = dye(out, leather, (0.62, 0.45, 0.32), 1.35)
    # 白い鋲を、煤けた鉄にする。目と歯のある頭は変えない
    studs = mask(1 - np.minimum(1, weight('Head') + weight('neck'))) * c.smoothstep(0.5, 0.7, value) * (1 - c.smoothstep(0.12, 0.3, saturation))
    out = c.mix(out, np.clip(value[..., None], 0, 1) * np.array([0.36, 0.34, 0.32]), studs)
    hands['Right'] = closed_hand('Right', 1.12)
elif kind == 'keeper':
    # 黒い上着を、灰に染まった生成りの毛織物へ
    robe = (1 - skin) * (1 - c.smoothstep(0.32, 0.5, saturation))
    lifted = np.clip(gray * 3.4 + 0.07, 0, 1)
    out = c.mix(rgb, lifted[..., None] * np.array([0.6, 0.55, 0.48]), robe)
    out = dye(out, between(70, 160) * c.smoothstep(0.15, 0.3, saturation), (0.85, 0.6, 0.27), 1.5)
    hands['Left'] = closed_hand('Left', 1.0)
else:
    out = gray[..., None] + (rgb - gray[..., None]) * 0.72
    out = dye(out, between(235, 359) * c.smoothstep(0.08, 0.2, saturation) * (1 - skin_area * (value > 0.5)), (0.6, 0.47, 0.35), 1.15)
    out = dye(out, between(12, 42) * c.smoothstep(0.62, 0.8, saturation) * (1 - skin_area), (0.72, 0.5, 0.24), 0.8)
    # とがった帽子の山を取り除き、つばの広い日よけ帽の丸い山に替える
    head = weight('Head') > 0.5
    top = world[head, 2].max()
    brim = next(z for z in np.arange(top, 1.3, -0.01) if np.ptp(world[head & (np.abs(world[:, 2] - z) < 0.01), 0]) > 0.36)
    ring = world[head & (np.abs(world[:, 2] - brim) < 0.012), :2]
    center = (ring.min(0) + ring.max(0)) / 2
    felt = world[:, 2] - brim
    felt = head & (felt > 0) & (felt < 0.02) & (np.linalg.norm(world[:, :2] - center, axis=1) > 0.15)
    props.append(crown(center, brim, felt))
    # つばの布とつながっている所だけを切る。飾りの葉は別の部品なので残る
    away = world[:, :2] - center
    # 垂れた先端は、つばの低い後ろ側で、山の外へはみ出している
    drooping = (away[:, 1] > -0.02) & (np.linalg.norm(away, axis=1) > 0.1) & (world[:, 2] > brim - 0.035)
    cut = (weight('Head') > 0.3) & ((world[:, 2] > brim + 0.02) | drooping)
    print('帽子', round(float(brim), 3), round(float(top), 3), center)

# 肌の赤みを抑え、日焼けと汚れでくすませる
tan = np.clip(gray[..., None] + (rgb - gray[..., None]) * 0.74, 0, 1) ** 1.18 * np.array([0.9, 0.87, 0.84])
if kind == 'smith':
    soot = mask(np.minimum(1, weight('LeftHand') + weight('RightHand')))
    tan *= 1 - 0.45 * soot[..., None]
out = c.mix(out, tan, skin)
color[..., :3] = np.clip(out, 0, 1)
c.write_image(base_image, color)
orm[..., 1] = np.clip(orm[..., 1] * 0.6 + 0.42 - skin * 0.14, 0.4, 1)
c.write_image(orm_image, orm)
if kind == 'merchant':
    # 誇張された大きな鼻と耳を、人らしい大きさへ縮める
    face = weight('Head') > 0.5
    tip = world[face & (np.abs(world[:, 0]) < 0.012)]
    tip = tip[np.argmin(tip[:, 1])]
    away = np.linalg.norm((world - tip) / [0.034, 0.05, 0.036], axis=1)
    near = face * np.exp(-away ** 2 * 0.9)
    world[:, 1] += near * 0.021
    world[:, 0] -= near * world[:, 0] * 0.3
    world[:, 2] += near * (world[:, 2] - tip[2]) * -0.2
    print('鼻', tip.round(3))
inverse = np.linalg.inv(to_world)
c.set_coordinates(mesh, world @ inverse[:3, :3].T + inverse[:3, 3])
edit = bmesh.new()
edit.from_mesh(mesh)
edit.verts.ensure_lookup_table()
mark = edit.verts.layers.int.new('mark')
if cut is not None:
    for v in edit.verts:
        v[mark] = int(cut[v.index]) + 2 * int(felt[v.index])
# 画像の継ぎ目で分かれた頂点を溶接する。分かれたまま面を減らすと、隙間が開く
bmesh.ops.remove_doubles(edit, verts=edit.verts, dist=2e-5 / max(to_world[0, 0], 1e-6))
if cut is not None:
    linked, waiting = set(), [v for v in edit.verts if v[mark] & 2]
    while waiting:
        v = waiting.pop()
        if v in linked:
            continue
        linked.add(v)
        waiting += [e.other_vert(v) for e in v.link_edges]
    bmesh.ops.delete(edit, geom=[f for f in edit.faces if all(v in linked and v[mark] & 1 for v in f.verts)], context='FACES')
edit.verts.layers.int.remove(mark)
edit.to_mesh(mesh)
edit.free()
if mesh.has_custom_normals:
    bpy.context.view_layer.objects.active = obj
    bpy.ops.mesh.customdata_custom_splitnormals_clear()
mesh.shade_smooth()
c.decimate(obj, TRIANGLES)

if kind == 'smith':
    before = set(bpy.context.scene.objects)
    bpy.ops.import_scene.gltf(filepath=f'{folder}/cross_pein_hammer/cross_pein_hammer.gltf')
    hammer = next(o for o in bpy.context.scene.objects if o not in before and o.type == 'MESH')
    points = c.coordinates(hammer.data) @ np.array(hammer.matrix_world)[:3, :3].T
    grip, handle, finger, palm = hands['Right']
    # 素材は柄が Z、頭が上、打つ面が X
    points -= [np.median(points[points[:, 2] < 0, 0]), np.median(points[:, 1]), -0.05]
    edge = h.unit(np.cross(handle, palm))
    edge *= np.sign(edge @ finger) or 1
    points = grip + points * 1.25 @ np.stack([edge, np.cross(handle, edge), handle], 1).T
    props.append((hammer, 'RightHand', points))
if props:
    bpy.ops.object.select_all(action='DESELECT')
    for item, bone, points in props:
        c.set_coordinates(item.data, points @ inverse[:3, :3].T + inverse[:3, 3])
        item.parent = None
        item.matrix_world = obj.matrix_world
        item.vertex_groups.new(name=bone).add(range(len(points)), 1.0, 'REPLACE')
        item.select_set(True)
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.join()

for texture in bpy.data.images:
    limit = BASE_SIZE if texture == base_image else DETAIL_SIZE if 'rig_' in texture.name else 512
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
size_of = {}
for side in ('Left', 'Right'):
    if side in hands:
        grip, handle, finger, _ = hands[side]
    else:
        (finger, handle), grip = open_hand(side), h.joint(rig, side + 'Hand')
    size_of[side] = {
        'handle': handle, 'finger': finger, 'grip': (grip - h.joint(rig, side + 'Hand')) * SCALE
    }
turned = {side: {k: [round(float(x), 4), round(float(z), 4), round(float(-y), 4)] for k, (x, y, z) in parts.items()} for side, parts in size_of.items()}
json.dump(turned, open(output.replace('.glb', '.json'), 'w'))
print(kind, len(mesh.polygons), os.path.getsize(output) // 1024, 'KB', turned)
