"""主人公のモデルを作る。使い方: blender -b -P build_hero.py -- 元のglb 出力glb"""
import os
import sys

sys.path.append(os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
from mathutils import Matrix
import common as c

source, output = sys.argv[sys.argv.index('--') + 1:]
SCALE = 1.045
TRIANGLES = 62000

c.reset(source)
obj = c.main_mesh()
rig = next(o for o in bpy.context.scene.objects if o.type == 'ARMATURE')
rig.animation_data_clear()
rig.data.pose_position = 'REST'
for action in list(bpy.data.actions):
    bpy.data.actions.remove(action)
mesh = obj.data
co = c.coordinates(mesh)
normal = lambda v: np.asarray(v, float) / np.linalg.norm(v)

groups = {g.name: g.index for g in obj.vertex_groups}
weights = {name: np.zeros(len(co), np.float32) for name in ('LeftHand', 'RightHand', 'Head', 'neck')}
for v in mesh.vertices:
    for g in v.groups:
        for name in weights:
            if g.group == groups[name]:
                weights[name][v.index] = g.weight

# 元のモデルは脇腹が上腕に、胸当てが肩に、腰の上側が太ももに結び付いていて、手足を動かすと腰が絞られる。
# 胴の点を背骨へ付け替え、細すぎる腰を鎧として自然な太さに広げる。高さは床からの距離 (m)
SPINE = ('Hips', 'Spine02', 'Spine01', 'Spine')
SPINE_HEIGHTS = (1.02, 1.10, 1.19, 1.28)
WAIST_HEIGHTS = np.array([0.56, 0.58, 0.60, 0.62, 0.64, 0.66, 0.68, 0.70, 0.72, 0.74, 0.77]) * 1.74
WAIST_WIDTH = (1, 1, 1.05, 1.11, 1.17, 1.16, 1.11, 1.08, 1.05, 1.02, 1)
WAIST_DEPTH = (1, 1, 1.01, 1.04, 1.07, 1.05, 1.02, 1, 1, 1, 1)


def segment_distance(points, a, b):
    t = np.clip((points - a) @ (b - a) / ((b - a) @ (b - a)), 0, 1)
    return np.linalg.norm(points - a - np.outer(t, b - a), axis=1)


def rebuild_torso(points):
    names = [g.name for g in obj.vertex_groups]
    table = np.zeros((len(points), len(names)), np.float32)
    for v in mesh.vertices:
        for g in v.groups:
            table[v.index, g.group] = g.weight
    table /= np.maximum(table.sum(1, keepdims=True), 1e-6)
    before = table.copy()
    height = points[:, 2]
    head = lambda name: np.array(rig.matrix_world @ rig.data.bones[name].head_local)
    moved = np.zeros(len(points))

    def release(name, keep):
        column = table[:, names.index(name)]
        moved[:] += column * (1 - keep)
        column *= keep

    for side in ('Left', 'Right'):
        arm = segment_distance(points, head(side + 'Arm'), head(side + 'ForeArm'))
        release(side + 'Arm', 1 - c.smoothstep(0.07, 0.1, arm))
        release(side + 'ForeArm', 1 - c.smoothstep(0.1, 0.14, segment_distance(points, head(side + 'ForeArm'), head(side + 'Hand'))))
        release(side + 'Shoulder', c.smoothstep(0.09, 0.16, np.abs(points[:, 0])) * c.smoothstep(1.24, 1.33, height))
        release(side + 'UpLeg', 1 - c.smoothstep(0.95, 1.08, height))
    # 首から下の胴は、高さに応じて背骨の4つの骨へなめらかに割り振る
    below = 1 - c.smoothstep(1.36, 1.42, height)
    for name in SPINE:
        column = table[:, names.index(name)]
        moved += column * below
        column *= 1 - below
    for i, name in enumerate(SPINE):
        table[:, names.index(name)] += moved * np.interp(height, SPINE_HEIGHTS, np.eye(len(SPINE))[i])

    torso = table[:, [names.index(n) for n in (*SPINE, 'LeftUpLeg', 'RightUpLeg', 'LeftShoulder', 'RightShoulder')]].sum(1)
    center = head('Spine02')
    for axis, factor in ((0, WAIST_WIDTH), (1, WAIST_DEPTH)):
        scale = 1 + (np.interp(height, WAIST_HEIGHTS, factor) - 1) * torso
        points[:, axis] = center[axis] + (points[:, axis] - center[axis]) * scale

    changed = np.where(np.abs(table - before).max(1) > 1e-4)[0]
    for i, group in enumerate(obj.vertex_groups):
        for v in changed[(table[changed, i] > 1e-3) | (before[changed, i] > 0)]:
            group.add([int(v)], float(table[v, i]), 'REPLACE')
    print('胴の結び付けを直した点', len(changed))


# 開いた手を、柄を握る形へ曲げる
KNUCKLE, RADIUS = 0.082, 0.031
to_world = np.array(obj.matrix_world)
world = co @ to_world[:3, :3].T + to_world[:3, 3]
rebuild_torso(world)
for side, sign in (('Left', -1), ('Right', 1)):
    wrist = np.array(rig.matrix_world @ rig.data.bones[side + 'Hand'].head_local)
    f = normal([-0.24 * sign, -0.12, -0.96])
    n = np.array([sign, 0, 0], float)
    n = normal(n - f * n.dot(f))
    chosen = np.where(weights[side + 'Hand'] > 0.35)[0]
    d = world[chosen] - wrist
    t, h = d @ f, d @ n
    side_axis = np.cross(f, n)
    s = d @ side_axis
    middle = (t > 0.06) & (t < 0.1)
    base = np.median(h[middle & (h < np.percentile(h[middle], 70))])
    h = h - base
    thumb = c.smoothstep(0.012, 0.02, h - 0.1 * np.maximum(0, t - 0.06)) * c.smoothstep(0.035, 0.06, t)
    angle = np.maximum(0, t - KNUCKLE) / RADIUS
    bent = t > KNUCKLE
    r = np.maximum(RADIUS - h, 0.004)
    nt = np.where(bent, KNUCKLE + r * np.sin(angle), t)
    nh = np.where(bent, RADIUS - r * np.cos(angle), h)
    tt = np.minimum(t, 0.05 + (t - 0.05) * 0.72)
    th = h + 0.024 * c.smoothstep(0.05, 0.1, t)
    nt, nh = nt * (1 - thumb) + tt * thumb, nh * (1 - thumb) + th * thumb
    world[chosen] = wrist + np.outer(nt, f) + np.outer(nh + base, n) + np.outer(s, side_axis)
    grip = wrist + f * KNUCKLE + n * (RADIUS + base)
    print(side, 'grip', [round(float(x), 4) for x in (grip - wrist) * SCALE])
inverse = np.linalg.inv(to_world)
c.set_coordinates(mesh, world @ inverse[:3, :3].T + inverse[:3, 3])

# 塗り替え。髪、金縁、鋼、布、手袋
images = {i.name: i for i in bpy.data.images}
base_image = images['rig_basecolor']
orm_image = images['rig_metallic-rig_roughness']
size = base_image.size[0]
color = c.read_image(base_image)
orm = c.read_image(orm_image)
rgb = color[..., :3]
hue, saturation, value = c.hsv(rgb)
gray = rgb.mean(-1)
hand = np.clip(c.paint_mask(mesh, np.maximum(weights['LeftHand'], weights['RightHand']), size) * 1.6 - 0.2, 0, 1)
head = np.clip(c.paint_mask(mesh, np.minimum(1, weights['Head'] + weights['neck'] * (world[:, 2] > 1.5)), size) * 1.6 - 0.2, 0, 1)
body = (1 - hand) * (1 - head)

# 頬の赤みを髪と取り違えて暗く塗らないよう、顔の範囲を除く
front = world[:, 1] < 0.0
face = c.paint_mask(mesh, (front & (world[:, 2] > 1.44) & (world[:, 2] < 1.615) & (np.abs(world[:, 0]) < 0.085)).astype(np.float32), size)
red = head * c.smoothstep(0.5, 0.66, saturation) * ((hue < 32) | (hue > 345)) * (1 - np.clip(face * 1.8, 0, 1))
hair = gray[..., None] * np.array([0.62, 0.5, 0.42]) * 0.75
rgb = c.mix(rgb, hair, red)
gold = body * c.smoothstep(0.3, 0.45, saturation) * ((hue > 18) & (hue < 62))
rgb = c.mix(rgb, value[..., None] * np.array([0.42, 0.33, 0.21]), gold)
cloth = body * c.smoothstep(0.25, 0.45, saturation) * ((hue > 180) & (hue < 270))
rgb = c.mix(rgb, gray[..., None] * np.array([0.62, 0.6, 0.6]), cloth)
steel = body * (1 - np.clip(gold + cloth, 0, 1))
rgb = c.mix(rgb, np.clip((gray[..., None] - 0.5) * 1.3 + 0.31, 0.03, 1) * np.array([0.93, 0.95, 1.0]), steel)
rgb = c.mix(rgb, np.clip(gray[..., None] * 0.55 - 0.08, 0.02, 1) * np.array([0.66, 0.46, 0.33]), hand)
color[..., :3] = rgb
c.write_image(base_image, color)
orm[..., 2] = np.where(steel > 0.5, np.maximum(orm[..., 2], 0.92), np.where(gold > 0.5, 0.85, orm[..., 2] * (1 - np.clip(hand + cloth + head, 0, 1))))
orm[..., 1] = np.clip(np.where(steel > 0.5, 0.4 + (0.62 - gray) * 0.75, orm[..., 1]), 0.28, 1)
orm[..., 1] = np.where(hand > 0.5, 0.68, orm[..., 1])
c.write_image(orm_image, orm)

c.decimate(obj, TRIANGLES)
root = rig
while root.parent:
    root = root.parent
root.matrix_world = Matrix.Scale(SCALE, 4) @ root.matrix_world
bpy.context.view_layer.update()
rig.data.pose_position = 'POSE'
for bone in rig.pose.bones:
    bone.matrix_basis = Matrix()
c.export(output)
print('hero', len(mesh.polygons), os.path.getsize(output) // 1024, 'KB')
