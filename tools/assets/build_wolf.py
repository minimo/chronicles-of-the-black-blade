"""野犬のモデルを作る。体をまっすぐに直し、骨を入れ、暗い毛色にする。
使い方: blender -b -P build_wolf.py -- 元のglb 出力glb"""
import os
import sys

sys.path.append(os.path.dirname(os.path.abspath(__file__)))
import bmesh
import bpy
import numpy as np
from mathutils import Matrix
import common as c

source, output = sys.argv[sys.argv.index('--') + 1:]
SCALE = 0.7
TRIANGLES = 30000
TURN = np.radians(29.4)

c.reset(source)
obj = c.main_mesh()
to_world = np.array(obj.matrix_world)
co = c.coordinates(obj.data) @ to_world[:3, :3].T + to_world[:3, 3]

# 斜めに立ち、首を横へ向けた姿勢を、正面 (-Y) へそろえる
cos, sin = np.cos(TURN), np.sin(TURN)
co = co @ np.array([[cos, -sin, 0], [sin, cos, 0], [0, 0, 1]]).T
co[:, 0] -= np.median(co[(co[:, 1] > -0.1) & (co[:, 1] < 0.2), 0])
neck = np.array([np.median(co[(co[:, 1] > -0.45) & (co[:, 1] < -0.3) & (co[:, 2] > 0.8), 0]), -0.42])
angle = -TURN * c.smoothstep(-0.25, -0.62, co[:, 1])
offset = co[:, :2] - neck
co[:, 0] = neck[0] + offset[:, 0] * np.cos(angle) - offset[:, 1] * np.sin(angle)
co[:, 1] = neck[1] + offset[:, 0] * np.sin(angle) + offset[:, 1] * np.cos(angle)
head_x = float(np.median(co[co[:, 1] < -0.65, 0]))
print('head x', round(head_x, 3))
co[:, 0] -= head_x * c.smoothstep(-0.1, -0.6, co[:, 1])


def leg_x(y_from, y_to, side):
    part = co[(co[:, 2] < 0.32) & (co[:, 2] > 0.1) & (co[:, 1] > y_from) & (co[:, 1] < y_to)][:, 0]
    middle = (part.min() + part.max()) / 2
    return float(np.median(part[(part > middle) == (side > 0)]))


front = {s: leg_x(-0.5, -0.1, s) for s in (1, -1)}
hind = {s: leg_x(0.35, 0.85, s) for s in (1, -1)}
print('legs', front, hind)

obj.parent = None
obj.matrix_world = Matrix()
c.set_coordinates(obj.data, co * SCALE)
for other in [o for o in bpy.context.scene.objects if o != obj]:
    bpy.data.objects.remove(other)

mesh = obj.data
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

# 名前、親、関節の位置 (x, y, z)。寸法は補正後のモデルから測ったもの
JOINTS = [
    ('body', None, (0, 0.05, 0.86)),
    ('chest', 'body', (0, -0.08, 0.88)),
    ('pelvis', 'body', (0, 0.2, 0.9)),
    ('neck', 'chest', (0, -0.42, 0.9)),
    ('head', 'neck', (0, -0.62, 1.08)),
    ('tail0', 'pelvis', (0.02, 0.66, 0.87)),
    ('tail1', 'tail0', (0.03, 0.75, 0.64)),
    ('tail2', 'tail1', (0.05, 0.85, 0.42))
]
TIPS = {'head': (0, -0.9, 0.95), 'tail2': (0.06, 0.95, 0.2), 'pelvis': (0, 0.6, 0.88)}
for s, name in ((1, 'L'), (-1, 'R')):
    x = front[s]
    JOINTS += [
        (f'front{name}_upper', 'chest', (x * 0.9, -0.35, 0.8)), (f'front{name}_lower', f'front{name}_upper', (x, -0.27, 0.56)),
        (f'front{name}_cannon', f'front{name}_lower', (x, -0.285, 0.2)), (f'front{name}_paw', f'front{name}_cannon', (x, -0.31, 0.055))
    ]
    TIPS[f'front{name}_paw'] = (x, -0.4, 0.025)
    x = hind[s]
    JOINTS += [
        (f'hind{name}_upper', 'pelvis', (x * 0.8, 0.47, 0.82)), (f'hind{name}_lower', f'hind{name}_upper', (x, 0.39, 0.5)),
        (f'hind{name}_cannon', f'hind{name}_lower', (x, 0.625, 0.275)), (f'hind{name}_paw', f'hind{name}_cannon', (x, 0.6, 0.06))
    ]
    TIPS[f'hind{name}_paw'] = (x, 0.5, 0.025)

armature = bpy.data.objects.new('wolf', bpy.data.armatures.new('wolf'))
bpy.context.scene.collection.objects.link(armature)
bpy.context.view_layer.objects.active = armature
bpy.ops.object.mode_set(mode='EDIT')
position = {name: np.array(p) * SCALE for name, _, p in JOINTS}
for name, parent, _ in JOINTS:
    bone = armature.data.edit_bones.new(name)
    bone.head = position[name]
    children = [n for n, p, _ in JOINTS if p == name]
    tip = np.array(TIPS[name]) * SCALE if name in TIPS else position[children[0]]
    bone.tail = tip
    if parent:
        bone.parent = armature.data.edit_bones[parent]
bpy.ops.object.mode_set(mode='OBJECT')
bpy.ops.object.select_all(action='DESELECT')
obj.select_set(True)
armature.select_set(True)
bpy.ops.object.parent_set(type='ARMATURE_AUTO')
counts = {g.name: 0 for g in obj.vertex_groups}
unweighted = 0
for v in mesh.vertices:
    unweighted += not v.groups
    for g in v.groups:
        if g.weight > 0.5:
            counts[obj.vertex_groups[g.group].name] += 1
print('unweighted', unweighted, counts)

# 灰と黒を基調に、やつれた毛色へ
image = next(n.image for m in mesh.materials for n in m.node_tree.nodes if n.type == 'TEX_IMAGE' and n.outputs[0].links and n.outputs[0].links[0].to_socket.name == 'Base Color')
pixels = c.read_image(image)
rgb = pixels[..., :3]
hue, saturation, value = c.hsv(rgb)
gray = rgb.mean(-1)[..., None]
muted = gray + (rgb - gray) * 0.42
darkened = np.clip(muted, 0, 1) ** 1.35 * 0.72 * np.array([1.0, 0.96, 0.92])
eye = c.smoothstep(0.55, 0.75, saturation) * (value > 0.55) * ((hue > 25) & (hue < 55))
pixels[..., :3] = c.mix(darkened, rgb, eye)
c.write_image(image, pixels)
for texture in bpy.data.images:
    if texture.size[0] > 2048:
        texture.scale(2048, 2048)
        texture.pack()
c.export(output)
print('wolf', len(mesh.polygons), os.path.getsize(output) // 1024, 'KB')
