"""家畜のモデルを作る。横を向いた首をまっすぐに直し、骨を入れ、毛色を土地に合わせる。
使い方: blender -b -P build_livestock.py -- 種類 元のglb 出力glb
種類は cow、sheep、goat、chicken"""
import os
import sys

sys.path.append(os.path.dirname(os.path.abspath(__file__)))
import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
import common as c
from shapes import curve

kind, source, output = sys.argv[sys.argv.index('--') + 1:]
# spine: 真上から見た背骨の点 (x, y)。尾から鼻先へ並べ、この線がまっすぐになるよう体を曲げ直す
# joints: 骨の名前、親、位置 (y, z)。寸法は直した後のモデルから測ったもの (m)
# legs: 脚ごとの、付け根から足先までの (y, z) と、足首を測る前後の範囲
SPECIES = {
    'cow': {
        'triangles': 12000, 'scale': 0.92,
        'spine': [(-0.08, 1.2), (-0.085, 0.5), (-0.085, 0.0), (-0.1, -0.4), (0.0, -0.66), (0.16, -0.86), (0.32, -1.16)],
        'joints': [('body', None, (0.1, 1.02)), ('chest', 'body', (-0.22, 1.02)), ('neck', 'chest', (-0.5, 1.12)), ('neck1', 'neck', (-0.72, 1.24)), ('head', 'neck1', (-0.9, 1.3)), ('pelvis', 'body', (0.45, 1.06)), ('tail', 'pelvis', (1.0, 1.16)), ('tail1', 'tail', (1.1, 0.72))],
        'tips': {'head': (-1.26, 1.0), 'tail1': (1.2, 0.36), 'pelvis': (0.8, 1.06)},
        'legs': {'front': ([(-0.3, 0.86), (-0.27, 0.68), (-0.3, 0.4), (-0.3, 0.13)], (-0.5, 0.0)), 'hind': ([(0.7, 0.9), (0.6, 0.66), (0.84, 0.42), (0.8, 0.13)], (0.55, 1.05))}
    },
    'sheep': {
        'triangles': 9000, 'scale': 0.92,
        'spine': [(0.0, 0.65), (0.0, 0.2), (0.0, 0.0), (0.0, -0.2), (0.02, -0.33), (0.075, -0.43), (0.18, -0.63)],
        'joints': [('body', None, (0.06, 0.58)), ('chest', 'body', (-0.12, 0.58)), ('neck', 'chest', (-0.27, 0.62)), ('neck1', 'neck', (-0.37, 0.72)), ('head', 'neck1', (-0.44, 0.82)), ('pelvis', 'body', (0.28, 0.6)), ('tail', 'pelvis', (0.56, 0.62)), ('tail1', 'tail', (0.62, 0.55))],
        'tips': {'head': (-0.68, 0.72), 'tail1': (0.66, 0.48), 'pelvis': (0.46, 0.6)},
        'legs': {'front': ([(-0.2, 0.46), (-0.18, 0.33), (-0.19, 0.2), (-0.2, 0.06)], (-0.34, -0.05)), 'hind': ([(0.4, 0.48), (0.36, 0.34), (0.48, 0.22), (0.46, 0.06)], (0.3, 0.62))}
    },
    'goat': {
        'triangles': 10000, 'scale': 0.82,
        'spine': [(0.0, 0.65), (0.0, 0.2), (0.0, 0.0), (-0.02, -0.2), (0.02, -0.33), (0.08, -0.42), (0.23, -0.62)],
        'joints': [('body', None, (0.06, 0.6)), ('chest', 'body', (-0.1, 0.6)), ('neck', 'chest', (-0.24, 0.68)), ('neck1', 'neck', (-0.33, 0.8)), ('head', 'neck1', (-0.4, 0.93)), ('pelvis', 'body', (0.26, 0.62)), ('tail', 'pelvis', (0.5, 0.68)), ('tail1', 'tail', (0.57, 0.7))],
        'tips': {'head': (-0.68, 0.78), 'tail1': (0.65, 0.76), 'pelvis': (0.42, 0.62)},
        'legs': {'front': ([(-0.2, 0.46), (-0.18, 0.34), (-0.2, 0.2), (-0.21, 0.07)], (-0.36, -0.05)), 'hind': ([(0.38, 0.48), (0.34, 0.34), (0.43, 0.22), (0.4, 0.07)], (0.24, 0.56))}
    },
    'chicken': {
        'triangles': 5000, 'scale': 0.95, 'spine': None,
        'joints': [('body', None, (0.0, 0.21)), ('neck', 'body', (-0.09, 0.27)), ('neck1', 'neck', (-0.12, 0.34)), ('head', 'neck1', (-0.135, 0.4)), ('tail', 'body', (0.09, 0.26)), ('tail1', 'tail', (0.15, 0.32))],
        'tips': {'head': (-0.2, 0.395), 'tail1': (0.2, 0.36)},
        'legs': {'leg': ([(0.0, 0.155), (0.02, 0.1), (0.0, 0.028)], (-0.08, 0.08))}
    }
}
SETTINGS = SPECIES[kind]
LINING = 1400

c.reset(source)
obj = c.main_mesh()
world = np.array(obj.matrix_world)
co = c.coordinates(obj.data) @ world[:3, :3].T + world[:3, 3]


def straighten(points, spine):
    """背骨の線に沿った長さと、線からの左右のずれに分け、まっすぐな線の上へ並べ直す"""
    line = np.asarray(curve([(*p, 0.0) for p in spine], 240))[:, :2]
    length = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(line, axis=0), axis=1))])
    origin = length[np.argmin(abs(line[:, 1]))]
    out = points.copy()
    for start in range(0, len(points), 20000):
        part = points[start:start + 20000, :2]
        near = np.argmin(((part[:, None] - line[None]) ** 2).sum(-1), 1)
        along = np.gradient(line, axis=0)[near]
        along /= np.linalg.norm(along, axis=1, keepdims=True)
        offset = part - line[near]
        # 線の端より先は、端の向きのまま伸ばす
        ahead = (offset * along).sum(1)
        out[start:start + 20000, 1] = origin - length[near] - ahead
        out[start:start + 20000, 0] = -(offset[:, 0] * along[:, 1] - offset[:, 1] * along[:, 0])
    return out


if SETTINGS['spine']:
    co = straighten(co, SETTINGS['spine'])
SCALE = SETTINGS['scale']
obj.parent = None
obj.matrix_world = Matrix()
c.set_coordinates(obj.data, co)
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
# 骨の重みを計算するための、隙間のない代理の形の元
dense = mesh.copy()
# 細かな面の島が多く、一度では目標まで減らない
for i in range(6):
    if len(mesh.polygons) > SETTINGS['triangles'] * 1.05:
        c.decimate(obj, SETTINGS['triangles'])
        edit = bmesh.new()
        edit.from_mesh(mesh)
        bmesh.ops.remove_doubles(edit, verts=edit.verts, dist=(co[:, 1].max() - co[:, 1].min()) * 0.002 * (i + 1))
        edit.to_mesh(mesh)
        edit.free()
co = c.coordinates(mesh)
print(kind, '直した後', co.min(0).round(3), co.max(0).round(3))

joints = [(name, parent, (0.0, *at)) for name, parent, at in SETTINGS['joints']]
tips = {name: (0.0, *at) for name, at in SETTINGS['tips'].items()}
for end, (points, (back, front)) in SETTINGS['legs'].items():
    low = co[(co[:, 2] < points[-2][1]) & (co[:, 2] > points[-1][1]) & (co[:, 1] > back) & (co[:, 1] < front)]
    for side, sign in (('L', 1), ('R', -1)):
        part = low[low[:, 0] * sign > 0.01]
        x = float(np.median(part[:, 0]))
        parent = {'front': 'chest', 'hind': 'pelvis', 'leg': 'body'}[end]
        names = [f'{end}{side}_{part}' for part in (('upper', 'lower', 'foot') if end == 'leg' else ('upper', 'lower', 'cannon', 'hoof'))]
        for i, (name, (y, z)) in enumerate(zip(names, points)):
            joints.append((name, parent, (x * (0.82 if i == 0 else 1.0), y, z)))
            parent = name
        tips[names[-1]] = (x, points[-1][0] - (0.06 if end == 'leg' else points[-1][1] * 0.7), 0.012)
        print(kind, end, side, 'x', round(x, 3), 'n', len(part), 'y', part[:, 1].mean().round(3))

c.set_coordinates(mesh, co * SCALE)
armature = bpy.data.objects.new(kind, bpy.data.armatures.new(kind))
bpy.context.scene.collection.objects.link(armature)
bpy.context.view_layer.objects.active = armature
bpy.ops.object.mode_set(mode='EDIT')
position = {name: np.array(p) * SCALE for name, _, p in joints}
for name, parent, _ in joints:
    bone = armature.data.edit_bones.new(name)
    bone.head = position[name]
    children = [n for n, p, _ in joints if p == name]
    bone.tail = np.array(tips[name]) * SCALE if name in tips else position[children[0]]
    if parent:
        bone.parent = armature.data.edit_bones[parent]
bpy.ops.object.mode_set(mode='OBJECT')
# 元の形には隙間があり、骨の重みを直に計算できない。隙間のない代理の形で計算して写す
dense.transform(Matrix.Scale(SCALE, 4))
proxy = bpy.data.objects.new('proxy', dense)
bpy.context.scene.collection.objects.link(proxy)
bpy.context.view_layer.objects.active = proxy
remesh = proxy.modifiers.new('remesh', 'REMESH')
remesh.mode = 'VOXEL'
remesh.adaptivity = 0
remesh.voxel_size = float((co[:, 1].max() - co[:, 1].min()) * SCALE / (140 if kind == 'cow' else 64))
bpy.ops.object.modifier_apply(modifier=remesh.name)
# 体の中にできた空洞の面を捨て、外側の皮だけを残す
edit = bmesh.new()
edit.from_mesh(proxy.data)
edit.verts.ensure_lookup_table()
seen, islands = set(), []
for start in edit.verts:
    if start in seen:
        continue
    island, stack = [], [start]
    seen.add(start)
    while stack:
        v = stack.pop()
        island.append(v)
        for e in v.link_edges:
            other = e.other_vert(v)
            if other not in seen:
                seen.add(other)
                stack.append(other)
    islands.append(island)
islands.sort(key=len)
bmesh.ops.delete(edit, geom=[v for island in islands[:-1] for v in island], context='VERTS')
edit.to_mesh(proxy.data)
edit.free()
# 小さな体では計算が解けないため、大きくしてから重みを求める
ENLARGE = 12
proxy.data.transform(Matrix.Scale(ENLARGE, 4))
armature.data.transform(Matrix.Scale(ENLARGE, 4))
bpy.ops.object.select_all(action='DESELECT')
proxy.select_set(True)
armature.select_set(True)
bpy.context.view_layer.objects.active = armature
bpy.ops.object.parent_set(type='ARMATURE_AUTO')
proxy.data.transform(Matrix.Scale(1 / ENLARGE, 4))
armature.data.transform(Matrix.Scale(1 / ENLARGE, 4))
print(kind, '島', len(islands), '代理の形', len(proxy.data.vertices), '重みのない点', sum(not v.groups for v in proxy.data.vertices))
for group in proxy.vertex_groups:
    obj.vertex_groups.new(name=group.name)
transfer = obj.modifiers.new('transfer', 'DATA_TRANSFER')
transfer.object = proxy
transfer.use_vert_data = True
transfer.data_types_verts = {'VGROUP_WEIGHTS'}
transfer.vert_mapping = 'POLYINTERP_NEAREST'
bpy.context.view_layer.objects.active = obj
bpy.ops.object.modifier_apply(modifier=transfer.name)
if kind != 'cow':
    # 毛や羽の面は細かく折れていて、面を減らすと陰が砕ける。代理の形の丸い法線を写す
    proxy.data.shade_smooth()
    smooth = proxy.modifiers.new('smooth', 'SMOOTH')
    smooth.iterations = 4
    # 面を減らしたときに裏返った面を、代理の形の外側へ向け直す
    outside = BVHTree.FromObject(proxy, bpy.context.evaluated_depsgraph_get())
    edit = bmesh.new()
    edit.from_mesh(mesh)
    for face in edit.faces:
        normal = outside.find_nearest(face.calc_center_median())[1]
        if normal is not None and normal.dot(face.normal) < -0.1:
            face.normal_flip()
    edit.to_mesh(mesh)
    edit.free()
    normals = obj.modifiers.new('normals', 'DATA_TRANSFER')
    normals.object = proxy
    normals.use_loop_data = True
    normals.data_types_loops = {'CUSTOM_NORMAL'}
    normals.loop_mapping = 'POLYINTERP_NEAREST'
    normals.mix_factor = 0.85
    bpy.ops.object.modifier_apply(modifier=normals.name)
    # 面を減らした毛の隙間から向こうが見えないよう、代理の形を少し縮めて内側に敷く。色は面ごとに、最も近い毛から取る
    lining = proxy.copy()
    lining.data = proxy.data.copy()
    bpy.context.scene.collection.objects.link(lining)
    lining.modifiers.clear()
    lining.parent = None
    c.decimate(lining, LINING)
    fur = bmesh.new()
    fur.from_mesh(mesh)
    fur.faces.ensure_lookup_table()
    layer = fur.loops.layers.uv.active
    tree = BVHTree.FromBMesh(fur)
    edit = bmesh.new()
    edit.from_mesh(lining.data)
    target = edit.loops.layers.uv.active or edit.loops.layers.uv.new(mesh.uv_layers.active.name)
    normals = [v.normal.copy() for v in edit.verts]
    for face in edit.faces:
        near = fur.faces[tree.find_nearest(face.calc_center_median())[2]]
        middle = sum((loop[layer].uv for loop in near.loops), Vector((0, 0))) / len(near.loops)
        for loop in face.loops:
            loop[target].uv = middle
        face.smooth = True
        face.material_index = 0
    length = float(co[:, 1].max() - co[:, 1].min()) * SCALE
    for v, normal in zip(edit.verts, normals):
        v.co -= normal * length * 0.007
    edit.to_mesh(lining.data)
    edit.free()
    fur.free()
    lining.data.materials.clear()
    lining.data.materials.append(mesh.materials[0])
    bpy.ops.object.select_all(action='DESELECT')
    lining.select_set(True)
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.join()
    mesh = obj.data
bpy.data.objects.remove(proxy)
obj.parent = armature
obj.modifiers.new('armature', 'ARMATURE').object = armature

# 骨の重みを点ごとに4つまでに絞り、重みの付かなかった点は最も近い骨に付ける
groups = {g.index: g.name for g in obj.vertex_groups}
heads = np.array([position[n] for n, _, _ in joints])
ends = np.array([np.array(armature.data.bones[n].tail_local) for n, _, _ in joints])
missing = 0
for v in mesh.vertices:
    if v.groups and sum(g.weight for g in v.groups) > 0.01:
        continue
    missing += 1
    p = np.array(v.co)
    t = np.clip(((p - heads) * (ends - heads)).sum(1) / ((ends - heads) ** 2).sum(1), 0, 1)
    nearest = np.argmin(np.linalg.norm(p - heads - (ends - heads) * t[:, None], axis=1))
    obj.vertex_groups[joints[nearest][0]].add([v.index], 1.0, 'REPLACE')
bpy.context.view_layer.objects.active = obj
bpy.ops.object.vertex_group_limit_total(group_select_mode='ALL', limit=4)
bpy.ops.object.vertex_group_normalize_all(group_select_mode='ALL', lock_active=False)
print(kind, '重みのなかった点', missing, '/', len(mesh.vertices))

image = next(n.image for m in mesh.materials for n in m.node_tree.nodes if n.type == 'TEX_IMAGE' and n.outputs[0].links and n.outputs[0].links[0].to_socket.name == 'Base Color')
pixels = c.read_image(image)
rgb = pixels[..., :3]
hue, saturation, value = c.hsv(rgb)
gray = rgb.mean(-1)
if kind == 'cow':
    # 白黒の斑を、山地の牛らしい赤茶と淡い褐色へ
    pink = c.smoothstep(0.18, 0.4, saturation) * (value > 0.4)
    tone = c.smoothstep(0.08, 0.7, gray)
    coat = c.mix(np.broadcast_to([0.27, 0.15, 0.085], rgb.shape), np.broadcast_to([0.44, 0.29, 0.18], rgb.shape), tone) * (0.72 + 0.5 * gray[..., None])
    pixels[..., :3] = c.mix(coat, rgb * 0.55, pink * 0.75)
elif kind == 'sheep':
    # 洗っていない羊毛の色
    wool = c.smoothstep(0.25, 0.5, gray)
    pixels[..., :3] = c.mix(rgb * 0.9, rgb * np.array([0.8, 0.73, 0.62]), wool)
elif kind == 'goat':
    white = c.smoothstep(0.3, 0.6, gray)
    pixels[..., :3] = c.mix(rgb, rgb * np.array([0.74, 0.66, 0.55]), white)
else:
    pixels[..., :3] = rgb * np.array([0.86, 0.84, 0.82])
c.write_image(image, pixels)
for texture in bpy.data.images:
    if texture.size[0] > 1024 or (kind == 'chicken' and texture.size[0] > 512):
        size = 512 if kind == 'chicken' else 1024
        texture.scale(size, size)
        texture.pack()
for material in mesh.materials:
    material.name = kind
c.export(output)
print(kind, len(mesh.polygons), os.path.getsize(output) // 1024, 'KB')
