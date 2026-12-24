"""主人公のモデルを作る。使い方: blender -b -P build_hero.py -- 元のglb 出力glb"""
import os
import sys

sys.path.append(os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
from mathutils import Matrix
import common as c
import humanoid as h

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

groups = {g.name: g.index for g in obj.vertex_groups}
weights = {name: np.zeros(len(co), np.float32) for name in ('LeftHand', 'RightHand', 'Head', 'neck')}
for v in mesh.vertices:
    for g in v.groups:
        for name in weights:
            if g.group == groups[name]:
                weights[name][v.index] = g.weight

# 細すぎる腰を鎧として自然な太さに広げる。高さは床からの距離 (m)
SPINE_HEIGHTS = (1.02, 1.10, 1.19, 1.28)
WAIST = (
    np.array([0.56, 0.58, 0.60, 0.62, 0.64, 0.66, 0.68, 0.70, 0.72, 0.74, 0.77]) * 1.74,
    (1, 1, 1.05, 1.11, 1.17, 1.16, 1.11, 1.08, 1.05, 1.02, 1),
    (1, 1, 1.01, 1.04, 1.07, 1.05, 1.02, 1, 1, 1, 1)
)

to_world = np.array(obj.matrix_world)
world = co @ to_world[:3, :3].T + to_world[:3, 3]
h.rebuild_torso(obj, rig, world, SPINE_HEIGHTS, waist=WAIST)
for side, sign in (('Left', -1), ('Right', 1)):
    grip, _ = h.close_hand(rig, world, weights[side + 'Hand'], side, [-0.24 * sign, -0.12, -0.96])
    print(side, 'grip', [round(float(x), 4) for x in (grip - h.joint(rig, side + 'Hand')) * SCALE])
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
