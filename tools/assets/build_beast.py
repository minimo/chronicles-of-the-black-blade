"""大型の獣「天秤喰い」のモデルを作る。

使い方: blender -b -P build_beast.py -- 熊のglb 素材フォルダ 出力glb
熊の体と骨を下地に、耳と尾を落とし、肩を盛り上げ、角、天秤の破片、先が分銅のように固まった尾を足す。
"""
import os
import sys

sys.path.append(os.path.dirname(os.path.abspath(__file__)))
import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector, bvhtree, kdtree
import common as c
import shapes as s

source, folder, output = sys.argv[sys.argv.index('--') + 1:]
SCALE = 2.05
TRIANGLES = 40000
rng = np.random.default_rng(5)
# 元の名前にある点は、描画側の読み込みで消える。前脚の上の骨は、名前が鎖骨でも働きは上腕
RENAME = {'clavicle.L': 'frontUprL', 'clavicle.R': 'frontUprR', 'rearLeg.R_03': 'rearHorselinkR'}
TAIL = 9

c.reset(source)
obj = c.main_mesh()
rig = next(o for o in bpy.context.scene.objects if o.type == 'ARMATURE')
rig.animation_data_clear()
rig.data.pose_position = 'REST'
for action in list(bpy.data.actions):
    bpy.data.actions.remove(action)
bpy.context.view_layer.update()
mesh = obj.data
to_world = np.array(obj.matrix_world)
to_local = np.linalg.inv(to_world)
world = c.coordinates(mesh) @ to_world[:3, :3].T + to_world[:3, 3]
for bone in rig.data.bones:
    bone.name = RENAME.get(bone.name, bone.name.replace('.', ''))
names = [g.name for g in obj.vertex_groups]
# 根元の骨は動かさないので、そこに付いた頂点は腰に従わせる
hips = obj.vertex_groups['hips']
for v in mesh.vertices:
    for g in list(v.groups):
        if names[g.group] == 'root':
            hips.add([v.index], g.weight, 'ADD')
            obj.vertex_groups['root'].remove([v.index])
table = np.zeros((len(world), len(names)), np.float32)
for v in mesh.vertices:
    for g in v.groups:
        table[v.index, g.group] = g.weight
group = lambda *wanted: table[:, [names.index(n) for n in wanted]].sum(1)
bone_at = lambda name: np.array(rig.matrix_world @ rig.data.bones[name].head_local)

# ---- 体形 ----
x, y, z = world.T.copy()
# 耳は頭へ埋め、短い尾は新しい尾の付け根へ畳む
for names_, center, keep in (
    (('ear.L', 'ear.L_01'), bone_at('earL_01') - [0.02, 0, 0.05], 0.12), (('ear.R', 'ear.R_01'), bone_at('earR_01') - [-0.02, 0, 0.05], 0.12),
    (('tail1', 'tail4'), np.array([0.005, 0.9, 1.0]), 0.2)
):
    present = [n.replace('.', '') if n.replace('.', '') in names else n for n in names_]
    w = c.smoothstep(0.15, 0.6, group(*present))
    world += (center + (world - center) * keep - world) * w[:, None]
x, y, z = world.T
# 肩と首を盛り上げ、腰を絞り、前脚を太くする
hump = np.exp(-((y + 0.22) / 0.34) ** 2) * c.smoothstep(0.7, 1.25, z)
world[:, 2] += hump * 0.17
world[:, 0] *= 1 + 0.17 * np.exp(-((y + 0.25) / 0.36) ** 2) * c.smoothstep(0.35, 0.8, z) - 0.1 * np.exp(-((y - 0.45) / 0.3) ** 2) * c.smoothstep(0.55, 0.8, z)
for side in ('L', 'R'):
    a, b = bone_at(f'frontLwr{side}'), bone_at(f'frontToe{side}')
    w = c.smoothstep(0.3, 0.8, group(*(n for n in names if n.startswith('front') and n.replace('.', '').endswith(side))))
    axis = np.array([a[0], a[1]]) + (world[:, 2:3] - a[2]) / (b[2] - a[2]) * (b[:2] - a[:2])
    world[:, :2] += (world[:, :2] - axis) * (0.2 * w)[:, None]
# 頭を低く長くし、額を平たくする
snout = c.smoothstep(-0.86, -1.2, world[:, 1])
world[:, 1] -= snout * 0.07
world[:, 0] *= 1 + 0.12 * snout
brow = c.smoothstep(1.16, 1.3, world[:, 2]) * c.smoothstep(-0.72, -0.86, world[:, 1])
world[:, 2] -= brow * 0.05

# ---- 毛色 ----
image = next(i for i in bpy.data.images if 'basecolor' in i.name.lower())
orm = next((i for i in bpy.data.images if 'rough' in i.name.lower()), None)
size = image.size[0]
pixels = c.read_image(image)
rgb = pixels[..., :3]
hue, saturation, value = c.hsv(rgb)
gray = rgb.mean(-1)
ash = np.clip(gray, 0, 1)[..., None] ** 1.25 * np.array([0.62, 0.575, 0.55])
height_mask = c.paint_mask(mesh, np.clip(world[:, 2] / 1.5, 0, 1).astype(np.float32), size)
muzzle = c.paint_mask(mesh, c.smoothstep(-0.95, -1.12, world[:, 1]).astype(np.float32), size)
# 背は煤けて黒く、腹と脚は灰、鼻先は革のように暗い
ash *= (0.55 + 0.7 * c.smoothstep(0.85, 0.2, height_mask))[..., None]
ash = c.mix(ash, ash * np.array([0.5, 0.42, 0.4]), np.clip(muzzle, 0, 1))
claws = c.smoothstep(0.62, 0.8, value) * c.smoothstep(0.1, 0.04, height_mask)
painted = c.mix(ash * 2.6, np.full(3, 0.07) * np.ones_like(ash), claws)
# 面を減らすと、画像の隙間の色を拾って白い点が出る。使われていない所を周りの毛色で埋める
# 縁はぼけて隙間の色が混ざっているので、完全に内側の画素だけを正しい色とみなす
used = (c.paint_mask(mesh, np.ones(len(world), np.float32), size) > 0.98).astype(np.float32)
pixels[..., :3] = c.bleed(np.dstack([painted, used]), 14)[..., :3]
c.write_image(image, pixels)
for other in bpy.data.images:
    if other is image or other.size[0] == 0:
        continue
    kind = c.read_image(other)
    side = other.size[0]
    if 'normal' in other.name.lower():
        kind[..., :3] = c.bleed(np.dstack([kind[..., :3], used[::size // side, ::size // side]]), 14)[..., :3]
    else:
        # 毛は一様に粗く、金属ではない
        kind[..., :3] = [1, 0.86, 0]
    c.write_image(other, kind)
c.set_coordinates(mesh, world @ to_local[:3, :3].T + to_local[:3, 3])
# 元の法線は、面を減らすと向きが壊れて白く光る。重なった点をつなぎ、形から計算し直す
edit = bmesh.new()
edit.from_mesh(mesh)
bmesh.ops.remove_doubles(edit, verts=edit.verts, dist=1e-5)
edit.to_mesh(mesh)
edit.free()
if mesh.has_custom_normals:
    bpy.context.view_layer.objects.active = obj
    bpy.ops.mesh.customdata_custom_splitnormals_clear()
mesh.shade_smooth()
c.decimate(obj, TRIANGLES)
world = c.coordinates(mesh) @ to_world[:3, :3].T + to_world[:3, 3]
body = bvhtree.BVHTree.FromPolygons([Vector(v) for v in world], [tuple(p.vertices) for p in mesh.polygons])
near = kdtree.KDTree(len(world))
for i, v in enumerate(world):
    near.insert(v, i)
near.balance()
weights_of = [[(g.group, g.weight) for g in v.groups] for v in mesh.vertices]


# ---- 材質 ----
def add_image(name, pixels, data=False):
    height, width = pixels.shape[:2]
    out = bpy.data.images.new(name, width, height, alpha=False)
    if data:
        out.colorspace_settings.name = 'Non-Color'
    c.write_image(out, np.dstack([pixels, np.ones((height, width))]))
    return out


def textured(name, color, rough_metal, normal):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    tree = material.node_tree
    shader = next(n for n in tree.nodes if n.type == 'BSDF_PRINCIPLED')
    node = tree.nodes.new('ShaderNodeTexImage')
    node.image = color
    tree.links.new(node.outputs[0], shader.inputs['Base Color'])
    packed = tree.nodes.new('ShaderNodeTexImage')
    packed.image = rough_metal
    split = tree.nodes.new('ShaderNodeSeparateColor')
    tree.links.new(packed.outputs[0], split.inputs[0])
    tree.links.new(split.outputs[1], shader.inputs['Roughness'])
    tree.links.new(split.outputs[2], shader.inputs['Metallic'])
    bump = tree.nodes.new('ShaderNodeTexImage')
    bump.image = normal
    convert = tree.nodes.new('ShaderNodeNormalMap')
    tree.links.new(bump.outputs[0], convert.inputs['Color'])
    tree.links.new(convert.outputs[0], shader.inputs['Normal'])
    return material


color, rough, metal, relief = s.patina(1024)
bronze = textured('bronze', add_image('bronze_color', color), add_image('bronze_orm', np.dstack([np.ones_like(rough), rough, metal]), True),
                  add_image('bronze_normal', s.height_to_normal(relief, 26), True))
v, u = np.mgrid[0:512, 0:512] / 512
grain = s.fractal(u * 22, v * 3, 4) * 0.6 + s.fractal(u * 40, v * 40, 8) * 0.4
rings = 0.5 + 0.5 * np.sin(v * np.pi * 2 * 9 + s.fractal(u * 4, v * 6, 2) * 5)
horn_color = np.array([0.33, 0.28, 0.23]) * (0.45 + 0.75 * grain[..., None]) * (0.75 + 0.25 * rings[..., None])
horn = textured('horn', add_image('horn_color', horn_color), add_image('horn_orm', np.dstack([np.ones_like(grain), 0.55 + grain * 0.3, grain * 0]), True),
                add_image('horn_normal', s.height_to_normal(rings * 0.5 + grain * 0.5, 14), True))
leather = lambda kind: c.read_image(bpy.data.images.load(f'{folder}/brown_leather/{kind}.jpg'))[..., :3][::2, ::2]
skin = leather('Diffuse')
wrinkle = s.fractal(u.repeat(2, 0).repeat(2, 1) * 14, v.repeat(2, 0).repeat(2, 1) * 26, 31)
skin = skin.mean(-1)[..., None] * np.array([0.62, 0.55, 0.52]) * (0.4 + 0.9 * wrinkle[..., None]) * 1.1
hide = textured('hide', add_image('hide_color', skin), add_image('hide_orm', np.dstack([np.ones_like(wrinkle), 0.62 + wrinkle * 0.25, wrinkle * 0]), True),
                add_image('hide_normal', s.height_to_normal(wrinkle, 22), True))
parts = []


def add(name, vertices, faces, uvs, material, weights):
    """weights は頂点ごとの [(骨の名前, 重み), ...]"""
    data = bpy.data.meshes.new(name)
    data.from_pydata([tuple(map(float, p @ to_local[:3, :3].T + to_local[:3, 3])) for p in vertices], [], faces)
    layer = data.uv_layers.new(name=mesh.uv_layers.active.name)
    for loop in data.loops:
        layer.data[loop.index].uv = uvs[loop.vertex_index]
    data.materials.append(material)
    data.shade_smooth()
    item = bpy.data.objects.new(name, data)
    bpy.context.scene.collection.objects.link(item)
    item.matrix_world = obj.matrix_world
    groups = {}
    for i, list_ in enumerate(weights):
        for bone, weight in list_:
            if bone not in groups:
                groups[bone] = item.vertex_groups.new(name=bone)
            groups[bone].add([i], weight, 'REPLACE')
    parts.append(item)


def rigid(point, count):
    """体の最も近い点と同じ骨に従わせる"""
    index = near.find(point)[1]
    return [[(names[g], w) for g, w in weights_of[index]]] * count


def plant(name, origin, out, lean, width, size, height=0.62, low=0.0, sink=0.12, turn=0.0):
    """天秤の破片を体に突き立てる。out は面の外向き、lean は伸びる向き"""
    up = s.unit(lean)
    front = s.unit(np.asarray(out) - up * np.dot(out, up))
    side = np.cross(front, up)
    front, side = front * np.cos(turn) + side * np.sin(turn), side * np.cos(turn) - front * np.sin(turn)
    vertices, faces, uvs = s.bronze_shard(rng, width, height, size=size, low=low)
    placed = np.asarray(origin) + (vertices - [0, 0, sink]) @ np.stack([side, front, up], 1).T
    add(name, placed, faces, uvs + rng.uniform(0, 1, 2), bronze, rigid(Vector(origin), len(placed)))


def surface(px, py, direction=(0, 0, -1), start=2.2):
    d = Vector(direction)
    hit = body.ray_cast(Vector((px, py, 0.95)) - d * start, d)
    return (np.array(hit[0]), np.array(hit[1])) if hit[0] else (None, None)


# ---- 天秤の破片。背骨に沿って大きく、脇に小さく、首の周りは襟のように並ぶ ----
for i, along in enumerate(np.linspace(-0.52, 0.72, 8)):
    point, normal = surface(0.012 * (-1) ** i, along)
    big = 0.42 * np.exp(-((along + 0.1) / 0.5) ** 2) + 0.17
    plant(f'spine{i}', point, normal * 0.3 + np.array([0, 1.0, 0.2]), np.array([rng.uniform(-0.24, 0.24), 0.62, 1.0]), 1.5, big, turn=rng.uniform(-0.35, 0.35))
for side in (-1, 1):
    for i, along in enumerate(np.linspace(-0.44, 0.5, 6)):
        across = side * (0.2 + 0.05 * (i % 2))
        point, normal = surface(across, along)
        if point is None or point[2] < 0.9:
            continue
        plant(f'flank{side}_{i}', point, normal, normal * 0.5 + np.array([side * 0.3, 0.7, 0.5]), 1.3, rng.uniform(0.18, 0.3), turn=rng.uniform(-0.5, 0.5))
    for i, angle in enumerate(np.radians([22, 52, 82, 112])):
        direction = np.array([np.sin(angle) * side, 0, np.cos(angle)])
        hit = body.ray_cast(Vector((0.0, -0.6, 1.08)) + Vector(direction) * 1.2, -Vector(direction))
        if hit[0] and hit[0][2] > 0.78:
            plant(f'collar{side}_{i}', np.array(hit[0]), np.array(hit[1]), direction * 0.85 + np.array([0, 0.62, 0.1]), 1.3, 0.34 - i * 0.045, turn=rng.uniform(-0.2, 0.2))

# ---- 角と牙 ----
for side in (-1, 1):
    points = np.array([(0.115, -0.83, 1.2), (0.235, -0.8, 1.315), (0.375, -0.86, 1.36), (0.445, -1.02, 1.33), (0.415, -1.19, 1.3), (0.33, -1.31, 1.34)])
    path = s.curve(points * [side, 1, 1], 34)
    t = np.linspace(0, 1, 34)
    radii = 0.078 * (1 - t ** 1.6 * 0.94)
    vertices, faces, uvs = s.tube(path, radii, 16, bump=lambda f, a: 1 + 0.07 * np.sin(f * 62) * (1 - f) + 0.05 * np.cos(a * 3), tile=0.42)
    add(f'horn{side}', vertices, faces if side > 0 else [tuple(reversed(f)) for f in faces], uvs, horn, [[('head', 1.0)]] * len(vertices))
    tusk = s.curve(np.array([(0.078, -1.13, 0.955), (0.112, -1.19, 0.985), (0.13, -1.225, 1.055), (0.118, -1.235, 1.13)]) * [side, 1, 1], 14)
    vertices, faces, uvs = s.tube(tusk, 0.019 * (1 - np.linspace(0, 1, 14) ** 2 * 0.93), 9, tile=0.3)
    add(f'tusk{side}', vertices, faces if side > 0 else [tuple(reversed(f)) for f in faces], uvs, horn, [[('jaw', 1.0)]] * len(vertices))

# ---- 尾。先は分銅のように固まった青銅の塊 ----
tail_points = np.array([(0.005, 0.78, 1.02), (0.005, 1.0, 1.04), (0.005, 1.26, 0.95), (0.005, 1.55, 0.8), (0.005, 1.86, 0.66), (0.005, 2.18, 0.58), (0.005, 2.46, 0.57)])
count = 64
path = s.curve(tail_points, count)
length = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))])
along = length / length[-1]
radii = np.interp(along, [0, 0.1, 0.3, 0.6, 0.85, 1], [0.2, 0.165, 0.115, 0.078, 0.06, 0.055])
bones = [f'tail_{i}' for i in range(TAIL)]
knots = np.linspace(0.06, 0.985, TAIL + 1)


def tail_weights(f):
    """隣り合う2つの骨の間をなめらかに受け渡す"""
    place = np.clip(np.interp(f, knots, np.arange(TAIL + 1)) - 0.5, -0.5, TAIL - 1)
    if place < 0:
        ratio = float(np.clip(place * 2 + 1, 0, 1))
        return [('hips', 1 - ratio), (bones[0], ratio)] if ratio < 1 else [(bones[0], 1.0)]
    low = int(place)
    ratio = place - low
    return [(bones[low], 1 - ratio), (bones[low + 1], ratio)] if low + 1 < TAIL and ratio > 0 else [(bones[low], 1.0)]


vertices, faces, uvs = s.tube(path, radii, 18, bump=lambda f, a: 1 + 0.07 * np.sin(f * 118) + 0.1 * max(0, np.sin(a)) ** 6, tile=0.5)
add('tail', vertices, faces, uvs, hide, [tail_weights(along[i // 19]) for i in range(len(vertices))])
# 尾の背に沿って並ぶ小さな破片
for i, f in enumerate(np.linspace(0.1, 0.84, 12)):
    k = int(f * (count - 1))
    tangent = s.unit(path[k + 1] - path[k])
    up = s.unit(np.array([0, 0, 1.0]) - tangent * tangent[2])
    vertices, shard_faces, shard_uvs = s.bronze_shard(rng, 0.8, 0.6, size=0.2 * (1 - f * 0.55))
    lean = s.unit(up * 0.62 + tangent * 0.78)
    front = s.unit(tangent - lean * tangent.dot(lean))
    placed = path[k] + up * radii[k] * 0.8 + (vertices - [0, 0, 0.03]) @ np.stack([np.cross(front, lean), front, lean], 1).T
    add(f'tailshard{i}', placed, shard_faces, shard_uvs, bronze, [tail_weights(f)] * len(placed))
profile = [(0.0, 0.05), (0.05, 0.075), (0.1, 0.07), (0.17, 0.12), (0.25, 0.172), (0.33, 0.178), (0.4, 0.14), (0.45, 0.075), (0.47, 0.004)]
end, direction = path[-6], s.unit(path[-1] - path[-6])
vertices, faces, uvs = s.tube(np.array([end + direction * d for d, _ in profile]), [r for _, r in profile], 24, bump=lambda f, a: 1 + 0.025 * np.sin(a * 5 + f * 9), tile=0.6)
add('weight', vertices, faces, uvs, bronze, [[(bones[-1], 1.0)]] * len(vertices))

# 尾の骨
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode='EDIT')
inverse = rig.matrix_world.inverted()
joints = np.stack([np.interp(knots, along, path[:, k]) for k in range(3)], 1)
for i, name in enumerate(bones):
    bone = rig.data.edit_bones.new(name)
    bone.head = inverse @ Vector(joints[i])
    bone.tail = inverse @ Vector(joints[i + 1])
    bone.parent = rig.data.edit_bones[bones[i - 1] if i else 'hips']
bpy.ops.object.mode_set(mode='OBJECT')

for item in parts:
    # 面の表裏をそろえる
    bpy.context.view_layer.objects.active = item
    if item.name.startswith(('tail', 'weight', 'horn', 'tusk')) and 'shard' not in item.name:
        center = Vector(np.mean([v.co for v in item.data.vertices][:19], 0))
        face = item.data.polygons[4]
        if face.normal.dot(face.center - center) < 0:
            item.data.flip_normals()
bpy.ops.object.select_all(action='DESELECT')
for item in (*parts, obj):
    item.select_set(True)
bpy.context.view_layer.objects.active = obj
bpy.ops.object.join()
for texture in bpy.data.images:
    if texture.size[0] > 2048:
        texture.scale(2048, 2048)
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
print('beast', len(mesh.polygons), os.path.getsize(output) // 1024, 'KB')
