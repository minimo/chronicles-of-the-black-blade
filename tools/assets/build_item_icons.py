"""手帳、店、受け取りの画面に出す、品物ごとのアイコンを描く。
使い方: blender -b -P build_item_icons.py -- public/assets 出力フォルダ [品物の名前 ...]
武具はゲームで使うモデルを、手に持つときと同じ倍率と近い色で描く。剣だけは、小さくしても見えるよう身幅を広げる。
モデルのない物は、ここで形から作る。座標は Z が上、正面は -Y"""
import math
import os
import sys

sys.path.append(os.path.dirname(os.path.abspath(__file__)))
import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
import common as c

assets, output, *wanted = sys.argv[sys.argv.index('--') + 1:]
SIZE = 256
# 枠の縁から空ける割合
MARGIN = 0.05
# 剣の身幅を広げる倍率
BROAD = 1.45


# ---- 材質 ----

def linear(value):
    """0xrrggbb を、線形の色に直す"""
    channels = [(value >> shift & 255) / 255 for shift in (16, 8, 0)]
    return (*(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in channels), 1)


def material(name, color, roughness=0.6, metalness=0.0, glow=None, texture=None, scale=4.0, patina=None, grain=0.0):
    """texture は色に重ねる画像、patina は窪みに浮いた錆の色、grain は表面の凹凸の深さ"""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    surface = nodes['Principled BSDF']
    surface.inputs['Roughness'].default_value = roughness
    surface.inputs['Metallic'].default_value = metalness
    base = nodes.new('ShaderNodeRGB')
    base.outputs[0].default_value = linear(color)
    current = base.outputs[0]
    place = nodes.new('ShaderNodeTexCoord').outputs['Object']

    def blend(kind, factor, a, b):
        node = nodes.new('ShaderNodeMix')
        node.data_type, node.blend_type = 'RGBA', kind
        for socket, value in ((node.inputs[0], factor), (node.inputs[6], a), (node.inputs[7], b)):
            if hasattr(value, 'links'):
                links.new(value, socket)
            else:
                socket.default_value = value
        return node.outputs[2]

    if texture:
        image = nodes.new('ShaderNodeTexImage')
        image.image = bpy.data.images.load(f'{os.path.abspath(assets)}/textures/{texture}')
        image.projection, image.projection_blend = 'BOX', 0.3
        size = nodes.new('ShaderNodeMapping')
        size.inputs['Scale'].default_value = (scale,) * 3
        links.new(place, size.inputs[0])
        links.new(size.outputs[0], image.inputs[0])
        current = blend('MULTIPLY', 1.0, current, image.outputs[0])
    noise = nodes.new('ShaderNodeTexNoise')
    noise.inputs['Scale'].default_value = scale * 2.2
    noise.inputs['Detail'].default_value = 8
    links.new(place, noise.inputs['Vector'])
    if patina:
        ramp = nodes.new('ShaderNodeValToRGB')
        ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[1].position = 0.47, 0.62
        links.new(noise.outputs[0], ramp.inputs[0])
        current = blend('MIX', ramp.outputs[0], current, linear(patina))
    if grain:
        bump = nodes.new('ShaderNodeBump')
        bump.inputs['Strength'].default_value = grain
        bump.inputs['Distance'].default_value = 0.02
        links.new(noise.outputs[0], bump.inputs['Height'])
        links.new(bump.outputs[0], surface.inputs['Normal'])
    links.new(current, surface.inputs['Base Color'])
    if glow:
        surface.inputs['Emission Color'].default_value = linear(glow[0])
        surface.inputs['Emission Strength'].default_value = glow[1]
    return mat


# ---- 形 ----

def add(name, verts, faces, mat, smooth=True):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([tuple(v) for v in verts], [], faces)
    mesh.update()
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    mesh.materials.append(mat)
    mesh.polygons.foreach_set('use_smooth', [smooth] * len(mesh.polygons))
    return obj


def lathe(name, profile, mat, sides=48):
    """profile は (半径, 高さ) を下から並べた物"""
    verts = [(r * math.cos(a), r * math.sin(a), z) for r, z in profile for a in np.linspace(0, math.tau, sides, endpoint=False)]
    faces = [(i * sides + k, i * sides + (k + 1) % sides, (i + 1) * sides + (k + 1) % sides, (i + 1) * sides + k)
             for i in range(len(profile) - 1) for k in range(sides)]
    faces += [tuple(range(sides)), tuple((len(profile) - 1) * sides + k for k in range(sides))]
    return add(name, verts, faces, mat)


def tube(name, points, radius, mat, sides=10):
    """点を結ぶ管。radius は1つの値か、点ごとの値"""
    points = [Vector(p) for p in points]
    radii = np.broadcast_to(radius, len(points))
    verts, side = [], None
    for i, point in enumerate(points):
        along = (points[min(i + 1, len(points) - 1)] - points[max(i - 1, 0)]).normalized()
        side = (side or Vector((0.3, 1, 0.2))).cross(along).cross(along).normalized() * -1
        up = along.cross(side)
        verts += [point + (side * math.cos(a) + up * math.sin(a)) * radii[i] for a in np.linspace(0, math.tau, sides, endpoint=False)]
    faces = [(i * sides + k, i * sides + (k + 1) % sides, (i + 1) * sides + (k + 1) % sides, (i + 1) * sides + k)
             for i in range(len(points) - 1) for k in range(sides)]
    faces += [tuple(range(sides)), tuple((len(points) - 1) * sides + k for k in range(sides))]
    return add(name, verts, faces, mat)


def ball(name, center, size, mat, turn=(0, 0, 0), detail=4):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=detail, radius=1)
    obj = bpy.context.object
    obj.name = name
    obj.data.transform(Matrix.LocRotScale(Vector(center), Matrix.Rotation(turn[2], 3, 'Z') @ Matrix.Rotation(turn[1], 3, 'Y') @ Matrix.Rotation(turn[0], 3, 'X'), Vector(size)))
    obj.data.materials.append(mat)
    obj.data.polygons.foreach_set('use_smooth', [True] * len(obj.data.polygons))
    return obj


def modify(obj, kind, **options):
    bpy.context.view_layer.objects.active = obj
    modifier = obj.modifiers.new(kind.lower(), kind)
    for key, value in options.items():
        setattr(modifier, key, value)
    bpy.ops.object.modifier_apply(modifier=modifier.name)


def fuse(objects, voxel):
    """重なった形を1つの表面にまとめる"""
    bpy.ops.object.select_all(action='DESELECT')
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.join()
    modify(objects[0], 'REMESH', mode='VOXEL', voxel_size=voxel, use_smooth_shade=True)
    return objects[0]


def slab(name, outline, thickness, mat, bevel=0.0):
    """XZ 平面の輪郭に厚みを付けた板。表は -Y"""
    count = len(outline)
    verts = [(x, y, z) for y in (-thickness / 2, thickness / 2) for x, z in outline]
    faces = [tuple(range(count)), tuple(range(count, count * 2))]
    faces += [(k, (k + 1) % count, count + (k + 1) % count, count + k) for k in range(count)]
    obj = add(name, verts, faces, mat, smooth=False)
    if bevel:
        modify(obj, 'BEVEL', width=bevel, segments=2, limit_method='ANGLE')
    return obj


# ---- ゲームのモデル ----

def bring(file, names):
    before = set(bpy.context.scene.objects)
    bpy.ops.import_scene.gltf(filepath=f'{assets}/models/{file}.glb')
    added = [o for o in bpy.context.scene.objects if o not in before]
    kept = []
    for obj in added:
        if obj.type == 'MESH' and obj.name.split('.')[0] in names:
            world = obj.matrix_world.copy()
            obj.parent = None
            obj.data = obj.data.copy()
            obj.data.transform(world)
            obj.matrix_world = Matrix()
            kept.append(obj)
    for obj in added:
        if obj not in kept:
            bpy.data.objects.remove(obj)
    return kept


def tinted(obj, slot, color, roughness=None, metalness=None):
    """素材の画像を残したまま、色を掛ける"""
    mat = obj.data.materials[slot] = obj.data.materials[slot].copy()
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    surface = next(n for n in nodes if n.type == 'BSDF_PRINCIPLED')
    source = surface.inputs['Base Color']
    mix = nodes.new('ShaderNodeMix')
    mix.data_type, mix.blend_type = 'RGBA', 'MULTIPLY'
    mix.inputs[0].default_value = 1
    if source.links:
        links.new(source.links[0].from_socket, mix.inputs[6])
    else:
        mix.inputs[6].default_value = source.default_value
    mix.inputs[7].default_value = linear(color)
    links.new(mix.outputs[2], source)
    for name, factor in (('Roughness', roughness), ('Metallic', metalness)):
        if factor is None:
            continue
        socket = surface.inputs[name]
        for link in list(socket.links):
            links.remove(link)
        socket.default_value = factor
    return mat


# data/heroLooks.ts の BLADE_LOOKS と、game/entities/heroRig.ts の BLADE に合わせる
def steel_sword(width, thickness, color, roughness, wrap):
    sword, = bring('arms', ['sword'])
    at = c.coordinates(sword.data)
    blade = (at[:, 2] > 0.07) & (np.abs(at[:, 0]) < 0.03)
    at[:, 0] *= np.where(blade, width, 0.72)
    at[:, 1] *= np.where(blade, thickness, 0.72)
    at[:, 2] *= np.where(at[:, 2] > 0, 0.655, 0.92)
    c.set_coordinates(sword.data, at)
    tinted(sword, 0, color, roughness, 1)
    # 小さくしても見分けられるよう、握りにだけ別の革を巻く
    grip = [(0.0165 * math.cos(a * 9), 0.0165 * math.sin(a * 9), -0.018 - a * 0.0185) for a in np.linspace(0, math.tau, 220)]
    tube('wrap', grip, 0.0052, material('wrap', wrap, 0.75), 6)
    return Matrix.Rotation(math.radians(43), 4, 'Y') @ Matrix.Diagonal((BROAD, 1, 1, 1)) @ Matrix.Rotation(math.radians(24), 4, 'Z')


def iron_sword():
    return steel_sword(1.15, 1.1, 0x8f979e, 0.6, 0x6b4a30)


def soldier_sword():
    return steel_sword(1.42, 1.2, 0xc4b594, 0.42, 0x6a1c1a)


def steel_long_sword():
    return steel_sword(1.75, 1.25, 0xf4f8ff, 0.24, 0x27405f)


def black_sword():
    sword, = bring('relics', ['black_sword'])
    looks = {
        'blade': material('blade', 0x3a3237, 0.34, 0.9, grain=0.2, scale=9),
        'curse': material('curse', 0x120204, 1, glow=(0xff0a18, 2.6)), 'wrap': material('hide', 0x3a2a22, 0.7)
    }
    for i, mat in enumerate(sword.data.materials):
        sword.data.materials[i] = looks[mat.name.split('.')[0]]
    # 素材は刃が下を向く
    return Matrix.Rotation(math.radians(43), 4, 'Y') @ Matrix.Diagonal((BROAD, 1, 1, 1)) @ Matrix.Rotation(math.pi, 4, 'Y') @ Matrix.Rotation(math.radians(64), 4, 'Z')


def kite_shield():
    for part in bring('arms', ['shield_body', 'shield_trim', 'shield_clamps']):
        tinted(part, 0, 0xb4ada6 if part.name.startswith('shield_body') else 0xffffff)
    return Matrix.Rotation(math.radians(9), 4, 'Y') @ Matrix.Rotation(math.radians(-26), 4, 'Z')


def warden_shield():
    shield, = bring('relics', ['warden_shield'])
    looks = {
        'planks': material('planks', 0xb58f66, 0.8, texture='planks_color.webp', scale=2.4), 'iron': material('iron', 0x6d6e73, 0.42, 0.9),
        'bronze': material('bronze', 0xe6c98c, 0.32, 0.9), 'wrap': material('hide', 0x3a2a22, 0.7)
    }
    for i, mat in enumerate(shield.data.materials):
        shield.data.materials[i] = looks[mat.name.split('.')[0]]
    return Matrix.Rotation(math.radians(-24), 4, 'Z')


# data/heroLooks.ts の ARMOR_LOOKS と、heroRig.ts の染め方に合わせる
def armor(color, cover, shade, metalness, roughness):
    """主人公のモデルから胴鎧だけを残し、着ている鎧の色に染める"""
    body, = bring('hero', ['char1'])
    groups = {g.index: g.name for g in body.vertex_groups}
    kept = np.zeros(len(body.data.vertices))
    for vertex in body.data.vertices:
        kept[vertex.index] = sum(g.weight for g in vertex.groups if groups[g.group] in (
            'Hips', 'Spine', 'Spine01', 'Spine02', 'LeftShoulder', 'RightShoulder', 'LeftArm', 'RightArm'))
    bm = bmesh.new()
    bm.from_mesh(body.data)
    bm.verts.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if kept[v.index] < 0.5], context='VERTS')
    bm.to_mesh(body.data)
    bm.free()
    body.modifiers.clear()

    mat = body.data.materials[0]
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    surface = next(n for n in nodes if n.type == 'BSDF_PRINCIPLED')
    paint, metal, rough = (surface.inputs[name].links[0].from_socket for name in ('Base Color', 'Metallic', 'Roughness'))

    def math_node(kind, *values):
        node = nodes.new('ShaderNodeMath')
        node.operation = kind
        for socket, value in zip(node.inputs, values):
            if hasattr(value, 'links'):
                links.new(value, socket)
            else:
                socket.default_value = value
        return node.outputs[0]

    def smooth(low, high, value):
        node = nodes.new('ShaderNodeMapRange')
        node.interpolation_type = 'SMOOTHSTEP'
        node.inputs['From Min'].default_value, node.inputs['From Max'].default_value = low, high
        links.new(value, node.inputs['Value'])
        return node.outputs['Result']

    def lerp(a, b, t):
        return math_node('ADD', math_node('MULTIPLY', a, math_node('SUBTRACT', 1.0, t)), math_node('MULTIPLY', b, t))

    split = nodes.new('ShaderNodeSeparateColor')
    links.new(paint, split.inputs[0])
    red, green, blue = split.outputs
    trim = smooth(0.015, 0.06, math_node('SUBTRACT', red, blue))
    plate = math_node('MULTIPLY', math_node('MULTIPLY', smooth(0.25, 0.6, metal), math_node('SUBTRACT', 1.0, trim)), cover)
    light = math_node('ADD', math_node('ADD', math_node('MULTIPLY', red, 0.3), math_node('MULTIPLY', green, 0.6)), math_node('MULTIPLY', blue, 0.1))
    bright = math_node('MINIMUM', math_node('ADD', math_node('MULTIPLY', light, shade), 0.08), 1.3)
    join = nodes.new('ShaderNodeCombineColor')
    for i, value in enumerate(linear(color)[:3]):
        links.new(lerp((red, green, blue)[i], math_node('MULTIPLY', bright, value), plate), join.inputs[i])
    links.new(join.outputs[0], surface.inputs['Base Color'])
    links.new(lerp(metal, metalness, plate), surface.inputs['Metallic'])
    links.new(lerp(rough, roughness, plate), surface.inputs['Roughness'])
    return Matrix.Rotation(math.radians(-24), 4, 'Z')


def leather_armor():
    return armor(0x7a4c2c, 1, 2.4, 0.02, 0.62)


def mail_armor():
    return armor(0x7d8086, 0.75, 1.5, 0.82, 0.58)


def plate_armor():
    return armor(0xe6e8ee, 0.85, 2.6, 1, 0.27)


# ---- ここで作る物 ----

def potion():
    red = material('potion', 0x4c0306, 0.14)
    glass = material('glass', 0x6c7771, 0.1)
    lathe('body', [(0.02, 0), (0.3, 0.01), (0.42, 0.12), (0.47, 0.32), (0.42, 0.52), (0.28, 0.67), (0.15, 0.76), (0.125, 0.8)], red)
    lathe('neck', [(0.125, 0.8), (0.12, 0.98), (0.12, 1.0), (0.17, 1.02), (0.17, 1.07), (0.1, 1.08)], glass)
    lathe('cork', [(0.1, 1.04), (0.115, 1.2), (0.1, 1.23), (0.01, 1.235)], material('cork', 0x7d5d3c, 0.9, grain=0.5, scale=9))
    twine = material('twine', 0x8a7350, 0.9)
    for z in (0.84, 0.875, 0.91):
        tube('twine', [(0.14 * math.cos(a), 0.14 * math.sin(a), z) for a in np.linspace(0, math.tau, 40)], 0.02, twine, 8)
    return Matrix.Rotation(math.radians(12), 4, 'Y')


def wooden_bird():
    wood = material('wood', 0xd9a468, 0.72, texture='planks_color.webp', scale=0.9)
    pale = material('broken', 0xf0cf98, 0.85)
    parts = [
        ball('body', (0, 0, 0), (0.62, 0.36, 0.37), wood, (0, 0.22, 0)), ball('head', (-0.56, 0, 0.36), (0.27, 0.24, 0.25), wood),
        ball('neck', (-0.4, 0, 0.2), (0.27, 0.24, 0.27), wood), ball('tail', (0.78, 0, -0.1), (0.46, 0.19, 0.075), wood, (0, 0.12, 0))
    ]
    bird = fuse(parts, 0.028)
    # 小刀で削った面を残す
    modify(bird, 'DECIMATE', ratio=0.045)
    bird.data.polygons.foreach_set('use_smooth', [False] * len(bird.data.polygons))
    beak = lathe('beak', [(0.085, 0), (0.05, 0.12), (0.004, 0.24)], material('beak', 0x8a5a30, 0.7), 6)
    beak.data.transform(Matrix.Translation((-0.79, 0, 0.36)) @ Matrix.Rotation(math.radians(-98), 4, 'Y'))
    for side in (-1, 1):
        ball('eye', (-0.67, side * 0.19, 0.42), (0.036,) * 3, material('eye', 0x1c120a, 0.4), detail=2)
    # 手前の翼は、羽の筋を刻んで広げる。奥の翼は途中で折れている
    wing = slab('wing', [(-0.28, 0.08), (-0.1, 0.26), (0.2, 0.62), (0.62, 0.98), (0.72, 0.94), (0.68, 0.72), (0.74, 0.62), (0.62, 0.46), (0.62, 0.34), (0.44, 0.22), (0.34, 0.05), (0.02, -0.08)], 0.09, wood, 0.02)
    wing.data.transform(Matrix.Translation((0, -0.3, 0.06)) @ Matrix.Rotation(math.radians(24), 4, 'X'))
    dark = material('groove', 0x5a3718, 0.9)
    for start, end in (((0.0, 0.1), (0.6, 0.74)), ((0.12, 0.05), (0.62, 0.52)), ((-0.12, 0.16), (0.52, 0.88))):
        line = tube('groove', [(start[0], -0.046, start[1]), (end[0], -0.046, end[1])], 0.013, dark, 6)
        line.data.transform(Matrix.Translation((0, -0.3, 0.06)) @ Matrix.Rotation(math.radians(24), 4, 'X'))
    stump = slab('stump', [(-0.24, 0.05), (-0.06, 0.24), (0.04, 0.42), (0.1, 0.33), (0.17, 0.4), (0.24, 0.26), (0.32, 0.27), (0.3, 0.02)], 0.09, pale, 0.012)
    stump.data.transform(Matrix.Translation((0.02, 0.28, 0.08)) @ Matrix.Rotation(math.radians(-24), 4, 'X'))
    return Matrix.Rotation(math.radians(18), 4, 'X') @ Matrix.Rotation(math.radians(18), 4, 'Z')


def bronze_shard():
    bronze = material('bronze', 0x674828, 0.48, 0.92, patina=0x27463d, scale=1.5, grain=0.8)
    hot = material('hot', 0xff9a3c, 0.6, 0.2, glow=(0xff6a12, 2.4))
    outline = [(-0.7, -0.34), (-0.6, -0.62), (-0.34, -0.7), (-0.2, -0.6), (0.06, -0.86), (0.24, -0.8), (0.3, -0.5), (0.52, -0.4), (0.6, -0.1), (0.5, 0.1), (0.56, 0.42), (0.34, 0.62), (0.3, 0.96), (0.08, 0.8), (-0.1, 0.84), (-0.3, 0.52), (-0.52, 0.46), (-0.54, 0.16), (-0.74, 0.02)]
    # 割れ口は、内に熱を持つ
    slab('core', [(x * 1.02, z * 1.02) for x, z in outline], 0.1, hot)
    for side in (-1, 1):
        plate = slab('plate', outline, 0.075, bronze, 0.03)
        plate.data.transform(Matrix.Translation((0, side * 0.085, 0)))
    # 武具の縁飾りだった、二重の弧と鋲
    trim = material('trim', 0x94703c, 0.42, 0.95)
    for radius in (0.92, 1.12):
        arc = [(-0.85 + radius * math.cos(a), -0.14, -0.75 + radius * math.sin(a)) for a in np.linspace(0.38 / radius, 1.3, 40)]
        tube('arc', [p for p in arc if p[0] < 0.46 and p[2] < 0.4], 0.035, trim)
    for a in (0.42, 0.72, 1.02):
        ball('rivet', (-0.85 + 0.62 * math.cos(a), -0.13, -0.75 + 0.62 * math.sin(a)), (0.07, 0.045, 0.07), trim, detail=3)
    return Matrix.Rotation(math.radians(14), 4, 'Y') @ Matrix.Rotation(math.radians(-22), 4, 'Z')


def plumb_bob():
    iron = material('iron', 0x8d9299, 0.34, 0.95, grain=0.2, scale=5)
    brass = material('brass', 0xd9a54a, 0.28, 0.95)
    lathe('bob', [(0.004, -0.95), (0.07, -0.78), (0.3, -0.12), (0.34, 0.02), (0.34, 0.22), (0.28, 0.3), (0.12, 0.36), (0.1, 0.44)], iron)
    for z, r in ((0.04, 0.35), (0.2, 0.35)):
        tube('ring', [(r * math.cos(a), r * math.sin(a), z) for a in np.linspace(0, math.tau, 60)], 0.028, brass)
    # 王国の刻印
    seal = lathe('seal', [(0.09, 0), (0.09, 0.03), (0.055, 0.04), (0.05, 0.015)], brass, 24)
    seal.data.transform(Matrix.Translation((0, -0.33, 0.12)) @ Matrix.Rotation(math.radians(90), 4, 'X'))
    lathe('cap', [(0.1, 0.42), (0.13, 0.46), (0.13, 0.54), (0.06, 0.58)], brass)
    for obj in list(bpy.context.scene.objects):
        # 錘は真下を指そうとしない
        if obj.type == 'MESH':
            obj.data.transform(Matrix.Translation((0.28, 0, -0.1)) @ Matrix.Rotation(math.radians(-24), 4, 'Y'))
    cord = material('cord', 0xe0cda0, 0.95)
    top = Matrix.Translation((0.28, 0, -0.1)) @ Matrix.Rotation(math.radians(-24), 4, 'Y') @ Vector((0, 0, 0.56))
    t = np.linspace(0, 1, 30)[:, None]
    ends = [np.array(top), np.array([-0.18, 0, 0.72]), np.array([-0.12, 0, 0.98])]
    tube('cord', (1 - t) ** 2 * ends[0] + 2 * t * (1 - t) * ends[1] + t ** 2 * ends[2], 0.028, cord, 8)
    wood = material('spool', 0xa06a3c, 0.7, texture='planks_color.webp', scale=1.2)
    spool = [slab('spool', [(-0.46, z - 0.07), (0.46, z - 0.07), (0.5, z), (0.46, z + 0.07), (-0.46, z + 0.07), (-0.5, z)], 0.16, wood, 0.02) for z in (0.94, 1.38)]
    spool.append(slab('bar', [(-0.24, 0.94), (0.24, 0.94), (0.24, 1.38), (-0.24, 1.38)], 0.1, wood))
    wound = [(0.29 * math.cos(a), 0.12 * math.sin(a), 1.03 + 0.26 * a / (math.tau * 6)) for a in np.linspace(0, math.tau * 6, 260)]
    tube('wound', wound, 0.026, cord, 8)
    return Matrix.Rotation(math.radians(8), 4, 'Y') @ Matrix.Rotation(math.radians(-20), 4, 'Z')


def star_plate():
    copper = material('copper', 0x5c3c2a, 0.48, 0.92, patina=0x2b443c, scale=1.2, grain=0.6)
    outline = [(-0.72, -0.86), (0.6, -0.9), (0.74, -0.78), (0.72, 0.5), (0.5, 0.62), (0.46, 0.88), (-0.66, 0.9), (-0.78, 0.76)]
    slab('plate', outline, 0.1, copper, 0.035)
    line = material('line', 0x1c0c08, 0.8)
    star = material('star', 0xcdb98c, 0.4, 0.4, glow=(0xd8b878, 0.7))
    tube('orbit', [(0.56 * math.cos(a) - 0.04, -0.052, 0.56 * math.sin(a) - 0.06) for a in np.linspace(0, math.tau, 80)], 0.016, line, 6)
    sky = {'a': (-0.46, 0.5, 0.075), 'b': (-0.1, 0.28, 0.055), 'c': (0.3, 0.42, 0.07), 'd': (0.16, -0.1, 0.1), 'e': (0.46, -0.42, 0.055), 'f': (-0.34, -0.3, 0.065), 'g': (-0.06, -0.66, 0.055)}
    for pair in ('ab', 'bc', 'bd', 'de', 'df', 'fg'):
        ends = [sky[key] for key in pair]
        tube('link', [(x, -0.054, z) for x, z, _ in ends], 0.017, line, 6)
    for x, z, size in sky.values():
        points = [((size * 1.5 if k % 2 == 0 else size * 0.5) * math.sin(k * math.pi / 4), (size * 1.5 if k % 2 == 0 else size * 0.5) * math.cos(k * math.pi / 4)) for k in range(8)]
        mark = slab('star', points, 0.05, star)
        mark.data.transform(Matrix.Translation((x, -0.055, z)))
    return Matrix.Rotation(math.radians(-10), 4, 'Y') @ Matrix.Rotation(math.radians(-24), 4, 'Z')


def bronze_finger():
    bronze = material('bronze', 0x644729, 0.48, 0.9, patina=0x29473e, scale=1.4, grain=0.6)
    # 人の指なら関節は二つ。これは三つある
    spots = [Vector((-0.62, 0, -0.86)), Vector((-0.46, 0, -0.16)), Vector((-0.14, 0, 0.42)), Vector((0.4, 0, 0.66)), Vector((0.94, 0, 0.36))]
    radii = [0.29, 0.275, 0.26, 0.24, 0.215]
    parts = []
    for i in range(4):
        t = np.linspace(0, 1, 13)
        waist = 1 - 0.1 * np.sin(t * math.pi)
        parts.append(tube('bone', [spots[i].lerp(spots[i + 1], v) for v in t], (radii[i] + (radii[i + 1] - radii[i]) * t) * waist, bronze, 28))
    for i in range(1, 5):
        parts.append(ball('joint', spots[i], (radii[i] * (1.05 if i < 4 else 1),) * 3, bronze))
    finger = fuse(parts, 0.022)
    modify(finger, 'SMOOTH', factor=0.5, iterations=8)
    dark = material('crease', 0x1d120a, 0.8, 0.3)
    side = Vector((0, 1, 0))
    # 関節の甲に寄る皺
    for i in range(1, 4):
        along = (spots[i + 1] - spots[i - 1]).normalized()
        back = along.cross(side)
        for shift, reach in ((-0.075, 0.75), (0, 1.05), (0.075, 0.75)):
            arc = [spots[i] + along * shift + (side * math.sin(a) + back * math.cos(a)) * radii[i] * 1.0 for a in np.linspace(-reach, reach, 24)]
            tube('crease', arc, 0.02 * np.sin(np.linspace(0.15, math.pi - 0.15, 24)), dark, 6)
    # 根元は折れていて、中の空洞が見える
    along = (spots[1] - spots[0]).normalized()
    hollow = lathe('hollow', [(0.2, 0), (0.2, 0.02), (0.05, 0.03)], dark, 32)
    hollow.data.transform(Matrix.Translation(spots[0] - along * 0.02) @ Vector((0, 0, 1)).rotation_difference(along).to_matrix().to_4x4())
    tip = (spots[4] - spots[3]).normalized()
    back = tip.cross(side)
    nail = ball('nail', (0, 0, 0), (0.125, 0.05, 0.17), material('nail', 0xa88a58, 0.32, 0.95))
    turn = Matrix((side, back, tip)).transposed().to_4x4()
    nail.data.transform(Matrix.Translation(spots[4] + back * 0.175 + tip * 0.04) @ turn)
    return Matrix.Rotation(math.radians(20), 4, 'X') @ Matrix.Rotation(math.radians(-40), 4, 'Z')


def gold():
    coin = material('gold', 0xf2b63c, 0.26, 1, grain=0.12, scale=6)
    rim = material('rim', 0xc98a22, 0.35, 1)

    def drop(at, turn):
        made = [lathe('coin', [(0.42, 0), (0.45, 0.02), (0.45, 0.08), (0.42, 0.1)], rim), lathe('face', [(0.37, 0.095), (0.37, 0.106), (0.36, 0.108)], coin)]
        crown = [((0.2 if k % 2 == 0 else 0.09) * math.sin(k * math.pi / 5), (0.2 if k % 2 == 0 else 0.09) * math.cos(k * math.pi / 5)) for k in range(10)]
        mark = slab('mark', crown, 0.04, rim)
        mark.data.transform(Matrix.Translation((0, 0, 0.11)) @ Matrix.Rotation(math.radians(-90), 4, 'X'))
        for obj in (*made, mark):
            obj.data.transform(Matrix.Translation(at) @ Matrix.Rotation(turn[2], 4, 'Z') @ Matrix.Rotation(turn[0], 4, 'X') @ Matrix.Rotation(turn[1], 4, 'Y'))

    for i in range(4):
        drop((-0.3 + 0.03 * math.sin(i * 2.4), 0.1 + 0.03 * math.cos(i * 1.9), i * 0.105), (0, 0, i))
    for i in range(2):
        drop((0.45 + 0.03 * i, 0.12, i * 0.105), (0, 0, i * 2))
    drop((0.12, -0.5, 0.3), (math.radians(62), 0, math.radians(8)))
    return Matrix.Rotation(math.radians(30), 4, 'X')


ICONS = {
    'ironSword': iron_sword, 'soldierSword': soldier_sword, 'steelSword': steel_long_sword, 'blackSword': black_sword,
    'kiteShield': kite_shield, 'wardenShield': warden_shield,
    'leatherArmor': leather_armor, 'mailArmor': mail_armor, 'plateArmor': plate_armor,
    'potion': potion, 'woodenBird': wooden_bird,
    'bronzeShard': bronze_shard, 'plumbBob': plumb_bob, 'starPlate': star_plate, 'bronzeFinger': bronze_finger,
    'gold': gold
}


# ---- 撮影 ----

def light(at, power, size, color):
    lamp = bpy.data.lights.new('lamp', 'AREA')
    lamp.energy, lamp.size, lamp.color = power, size, color
    obj = bpy.data.objects.new('lamp', lamp)
    obj.location = at
    obj.rotation_euler = (-Vector(at)).to_track_quat('-Z', 'Y').to_euler()
    bpy.context.collection.objects.link(obj)


def shoot(name, turn):
    """薄暗い所で、左上の弱い光に照らされた姿にする。輪郭が沈まないよう、後ろの右から松明、左から月の光を当てる"""
    scene = bpy.context.scene
    subjects = [o for o in scene.objects if o.type == 'MESH']
    points = np.concatenate([c.coordinates(o.data) for o in subjects])
    points = points @ np.array(turn.to_3x3()).T
    low, high = points.min(0), points.max(0)
    scale = 2 / max(high[0] - low[0], high[2] - low[2])
    fit = Matrix.Scale(scale, 4) @ Matrix.Translation(-Vector((low + high) / 2)) @ turn
    for obj in subjects:
        obj.data.transform(fit)
        obj.data.update()

    camera = bpy.data.cameras.new('camera')
    camera.type = 'ORTHO'
    camera.ortho_scale = 2 / (1 - MARGIN * 2)
    view = bpy.data.objects.new('camera', camera)
    view.location, view.rotation_euler = (0, -8, 0), (math.radians(90), 0, 0)
    bpy.context.collection.objects.link(view)
    scene.camera = view
    light((-3, -4.5, 4), 300, 2.0, (1, 0.95, 0.88))
    light((3.6, 2.4, 2.6), 400, 1.6, (1, 0.82, 0.64))
    light((-3.6, 2.6, -1), 240, 1.6, (0.6, 0.76, 1))
    world = scene.world = bpy.data.worlds.new('world')
    world.use_nodes = True
    sky = world.node_tree.nodes.new('ShaderNodeTexEnvironment')
    sky.image = bpy.data.images.load(f'{os.path.abspath(assets)}/textures/sky_light.hdr')
    world.node_tree.links.new(sky.outputs[0], world.node_tree.nodes['Background'].inputs[0])
    world.node_tree.nodes['Background'].inputs[1].default_value = 0.4

    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 96
    scene.cycles.use_denoising = True
    scene.cycles.seed = 1
    scene.render.film_transparent = True
    scene.render.resolution_x = scene.render.resolution_y = SIZE
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Medium High Contrast'
    scene.view_settings.exposure = 0.2
    settings = scene.render.image_settings
    settings.file_format, settings.color_mode, settings.quality = 'WEBP', 'RGBA', 88
    scene.render.filepath = f'{os.path.abspath(output)}/{name}.webp'
    bpy.ops.render.render(write_still=True)
    print('icon', name, os.path.getsize(scene.render.filepath))


for name in wanted or ICONS:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    shoot(name, ICONS[name]())
