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
def armor(kind, color, cover, shade, metalness, roughness):
    """主人公の胴鎧を染め、基準姿勢の両上腕に肩当てを付ける"""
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
    left, = bring('pauldrons', [kind])
    right = left.copy()
    right.data = left.data.copy()
    bpy.context.collection.objects.link(right)
    # glTF の座標 (0.188, 1.427, -0.052) を Z 上へ変換
    left.data.transform(Matrix.Translation((0.188, 0.052, 1.427)))
    right.data.transform(Matrix.Translation((-0.188, 0.052, 1.427)) @ Matrix.Diagonal((-1, 1, 1, 1)))
    right.data.flip_normals()
    return Matrix.Rotation(math.radians(-24), 4, 'Z')


def leather_armor():
    return armor('leatherArmor', 0x7a4c2c, 1, 2.4, 0.02, 0.62)


def mail_armor():
    return armor('mailArmor', 0x7d8086, 0.75, 1.5, 0.82, 0.58)


def plate_armor():
    return armor('plateArmor', 0xe6e8ee, 0.85, 2.6, 1, 0.27)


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


def charcoal():
    """縄で束ねた堅い炭。皮の筋が残り、折れた口に年輪と割れ目が見える"""
    skin = material('charcoal', 0x3a3a40, 0.5, 0.15, texture='bark_color.webp', scale=1.6, grain=1.0)
    face = material('break', 0x4c4c52, 0.6, 0.1, grain=0.5, scale=9)
    crack = material('crack', 0x0b0b0d, 0.9)
    rng = np.random.default_rng(4)
    spots = [(0, -0.27), (0.29, -0.2), (-0.29, -0.2), (0.16, 0.06), (-0.15, 0.07), (0.42, 0.08), (-0.42, 0.07), (0.02, 0.33), (0.29, 0.33), (-0.27, 0.34)]
    for i, (across, up) in enumerate(spots):
        size, shift, reach = rng.uniform(0.135, 0.165), rng.uniform(-0.12, 0.12), rng.uniform(0.82, 1.0)
        turns = np.linspace(0, math.tau, 14, endpoint=False)
        knots = rng.uniform(0.88, 1.1, 14)
        rings = np.linspace(-reach, reach, 9)
        bend = rng.uniform(-0.03, 0.03, (9, 2))
        verts = [(shift + x + rng.uniform(-0.03, 0.03) * (k in (0, 8)), across + bend[k][0] + math.cos(a) * size * n, up + bend[k][1] + math.sin(a) * size * n)
                 for k, x in enumerate(rings) for a, n in zip(turns, knots)]
        sides = [(k * 14 + j, k * 14 + (j + 1) % 14, (k + 1) * 14 + (j + 1) % 14, (k + 1) * 14 + j) for k in range(8) for j in range(14)]
        add(f'stick{i}', verts, sides, skin)
        for end, ring in ((-1, 0), (1, 8)):
            add(f'end{i}', verts[ring * 14:ring * 14 + 14], [tuple(range(14))], face, smooth=False)
            x = shift + end * (reach + 0.012)
            for a in rng.uniform(0, math.tau, 4):
                tube('crack', [(x, across, up), (x, across + math.cos(a) * size * 0.8, up + math.sin(a) * size * 0.8)], [0.012, 0.004], crack, 5)
    rope = material('rope', 0xa88a5c, 0.95, texture='cloth_color.webp', scale=5, grain=0.6)
    turns = np.linspace(0, math.tau, 48)
    for x in (-0.42, -0.34, 0.4, 0.48):
        tube('rope', [(x + 0.02 * math.sin(a * 3), math.cos(a) * 0.62, 0.05 + math.sin(a) * 0.52) for a in turns], 0.042, rope)
    tube('knot', [(-0.36, -0.5, 0.42), (-0.28, -0.6, 0.32), (-0.2, -0.66, 0.12), (-0.22, -0.68, -0.06)], [0.05, 0.045, 0.04, 0.03], rope)
    tube('knot', [(-0.4, -0.5, 0.42), (-0.52, -0.6, 0.3), (-0.56, -0.66, 0.16)], [0.05, 0.045, 0.03], rope)
    return Matrix.Rotation(math.radians(-24), 4, 'Y') @ Matrix.Rotation(math.radians(24), 4, 'X') @ Matrix.Rotation(math.radians(38), 4, 'Z')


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


def fur(name, roots, flow, length, width, shades, spread=0.35, seed=3):
    """根元から flow の向きへ伸びる毛。1本ずつ細い三角形で作り、shades の濃さを混ぜる"""
    rng = np.random.default_rng(seed)
    roots, flow = np.asarray(roots, float), np.asarray(flow, float)
    count = len(roots)
    flow = flow / np.linalg.norm(flow, axis=1, keepdims=True) + rng.normal(0, spread, (count, 3)) * 0.5
    flow /= np.linalg.norm(flow, axis=1, keepdims=True)
    side = np.cross(flow, rng.normal(size=(count, 3)))
    side *= width / np.linalg.norm(side, axis=1, keepdims=True)
    reach = flow * (np.broadcast_to(length, count) * rng.uniform(0.65, 1.2, count))[:, None]
    # 途中から重みで垂れる
    droop = np.array([0, 0, -0.18]) * np.linalg.norm(reach, axis=1, keepdims=True)
    group = rng.integers(0, len(shades), count)
    for i, shade in enumerate(shades):
        r, s, d, w = (a[group == i] for a in (roots, side, reach, droop))
        verts = np.stack([r - s, r + s, r + d * 0.55 + s * 0.7 + w * 0.3, r + d * 0.55 - s * 0.7 + w * 0.3, r + d + w], 1).reshape(-1, 3)
        faces = [face for k in range(0, len(verts), 5) for face in ((k, k + 1, k + 2, k + 3), (k + 3, k + 2, k + 4))]
        add(f'{name}{i}', verts, faces, shade)


# 野犬の毛の色 (tools/assets/build_wolf.py で暗くした毛に近い灰と茶)
def hound_shades():
    return [material(f'fur{i}', color, 0.85) for i, color in enumerate((0x2c2723, 0x4a423a, 0x6b6054, 0x8d8070, 0x3a322b))]


def hound_pelt():
    # 張って乾かした皮。首、四つの脚、尾の付け根が残る
    half = [(0, 0.96), (0.17, 0.98), (0.22, 0.74), (0.36, 0.66), (0.72, 0.84), (0.86, 0.66), (0.6, 0.44), (0.47, 0.2), (0.46, -0.16), (0.56, -0.42), (0.84, -0.7), (0.74, -0.92), (0.44, -0.72), (0.2, -0.74), (0.1, -0.98), (0, -1.0)]
    outline = half + [(-x, z) for x, z in half[-2:0:-1]]
    skin = slab('skin', outline, 0.03, material('skin', 0x7b5c40, 0.8, grain=0.4, scale=5))
    modify(skin, 'TRIANGULATE')
    rng = np.random.default_rng(5)
    corners = np.array(outline)
    spots = rng.uniform((-0.9, -1), (0.9, 1), (90000, 2))
    x, z = spots.T
    inside = np.zeros(len(spots), bool)
    for (ax, az), (bx, bz) in zip(corners, np.roll(corners, -1, 0)):
        with np.errstate(divide='ignore', invalid='ignore'):
            inside ^= ((az > z) != (bz > z)) & (x < (bx - ax) * (z - az) / (bz - az) + ax)
    # 縁には皮の地を残す
    spots = spots[inside] * [0.965, 0.98]
    roots = np.stack([spots[:, 0], np.full(len(spots), -0.02), spots[:, 1]], 1)
    flow = np.stack([spots[:, 0] * 0.9, np.full(len(spots), -0.5), np.full(len(spots), -1.0)], 1)
    dark, mid, pale, light, brown = hound_shades()
    spine = np.abs(spots[:, 0]) + rng.normal(0, 0.05, len(spots))
    for part, (low, high, shades) in enumerate(((0, 0.13, [dark, dark, brown]), (0.13, 0.34, [mid, brown, pale]), (0.34, 2, [pale, light, mid]))):
        chosen = (spine >= low) & (spine < high)
        fur(f'fur{part}', roots[chosen], flow[chosen], 0.15, 0.0045, shades, seed=part)
    return Matrix.Rotation(math.radians(9), 4, 'Y') @ Matrix.Rotation(math.radians(-20), 4, 'Z')


def hound_tail():
    t = np.linspace(0, 1, 400)
    path = np.stack([-0.62 + 1.25 * t, 0 * t, 0.86 - 2.0 * t + 1.05 * t ** 2.6], 1)
    along = np.gradient(path, axis=0)
    along /= np.linalg.norm(along, axis=1, keepdims=True)
    thick = 0.045 + 0.075 * np.sin(np.clip(t, 0, 1) * math.pi) ** 0.8
    shades = hound_shades()
    tube('core', path[::12], thick[::12] * 0.8, shades[4], 12)
    rng = np.random.default_rng(8)
    pick = rng.integers(8, 392, 26000)
    angle = rng.uniform(0, math.tau, len(pick))
    side = np.cross(along[pick], [0, 1, 0])
    out = side * np.cos(angle)[:, None] + np.array([0, 1, 0]) * np.sin(angle)[:, None]
    roots = path[pick] + out * thick[pick, None] * 0.7
    length = 0.12 + 0.3 * np.sin(t[pick] * math.pi) ** 0.7
    tip = t[pick] + rng.normal(0, 0.05, len(pick)) > 0.76
    for part, chosen, colors in ((0, ~tip, [shades[1], shades[2], shades[4], shades[3]]), (1, tip, [shades[0], shades[4], shades[0]])):
        fur(f'fur{part}', roots[chosen], (along[pick] + out * 0.42)[chosen], length[chosen], 0.005, colors, 0.25, part)
    # 付け根を革紐で縛る
    cord = material('cord', 0x8a6238, 0.8)
    turn = Vector((0, 0, 1)).rotation_difference(Vector(along[14])).to_matrix().to_4x4()
    for k in range(4):
        ring = tube('cord', [(0.082 * math.cos(a), 0.082 * math.sin(a), k * 0.036) for a in np.linspace(0, math.tau, 40)], 0.02, cord, 8)
        ring.data.transform(Matrix.Translation(path[10]) @ turn)
    loop = [(-0.62 + 0.13 * math.sin(a), 0, 1.02 + 0.17 * math.cos(a)) for a in np.linspace(math.pi * 1.02, math.pi * 2.98, 40)]
    tube('loop', loop, 0.018, cord, 8)
    return Matrix.Rotation(math.radians(-6), 4, 'Y')


def silver_clasp():
    silver = material('silver', 0x868890, 0.36, 0.95, patina=0x2b2a2c, scale=2.2, grain=0.35)
    bright = material('bright', 0xa6a8ae, 0.28, 1, grain=0.1)
    dark = material('dark', 0x1c1b1e, 0.7, 0.4)
    # 切れ目のある輪に、長い針を通す
    ring = [(0.62 * math.cos(a), 0, 0.62 * math.sin(a)) for a in np.linspace(math.radians(-68), math.radians(248), 120)]
    twist = 0.088 + 0.012 * np.sin(np.linspace(0, 60 * math.pi, 120))
    tube('ring', ring, twist, silver, 20)
    for angle in (-68, 248):
        x, z = 0.62 * math.cos(math.radians(angle)), 0.62 * math.sin(math.radians(angle))
        ball('knob', (x, 0, z), (0.17, 0.13, 0.17), silver)
        eye = lathe('eye', [(0.1, 0), (0.1, 0.03), (0.055, 0.045), (0.05, 0.02)], bright, 24)
        eye.data.transform(Matrix.Translation((x, -0.115, z)) @ Matrix.Rotation(math.radians(90), 4, 'X'))
    t = np.linspace(0, 1, 40)
    pin = np.stack([-0.5 + 1.0 * t, -0.13 + 0.05 * np.sin(t * math.pi) * -1, 1.0 - 2.05 * t], 1)
    tube('pin', pin, 0.052 * (1 - t ** 5 * 0.9), bright, 14)
    head = tube('head', [(-0.27, -0.13 + 0.15 * math.cos(a), 0.55 + 0.13 * math.sin(a)) for a in np.linspace(0, math.tau, 30)], 0.05, silver, 10)
    head.data.transform(Matrix.Translation((-0.005, 0.11, -0.01)))
    # 名のあった所を、刃先で削った跡
    for k in range(7):
        a = math.radians(66 + k * 7)
        inner, outer = 0.57 + 0.015 * (k % 2), 0.67
        tube('scratch', [(r * math.cos(a + (r - 0.6) * 1.4), -0.088, r * math.sin(a + (r - 0.6) * 1.4)) for r in np.linspace(inner, outer, 5)], 0.009, dark, 5)
    return Matrix.Rotation(math.radians(8), 4, 'Y') @ Matrix.Rotation(math.radians(-22), 4, 'Z')


def iron_scrap():
    iron = material('iron', 0x6f7174, 0.46, 0.92, patina=0x3f2014, scale=2.0, grain=0.5)
    rusty = material('rusty', 0x5b4a40, 0.7, 0.7, patina=0x4c2614, scale=2.6, grain=0.8)
    dark = material('dark', 0x4a4a4c, 0.55, 0.9, patina=0x3a2116, scale=1.6, grain=0.7)

    def put(obj, at, tilt, lean=0):
        obj.data.transform(Matrix.Translation(at) @ Matrix.Rotation(math.radians(tilt), 4, 'Y') @ Matrix.Rotation(math.radians(lean), 4, 'X'))
        return obj

    # 折れた剣の切っ先。稜線を挟んだ2枚を、浅く折り合わせる
    for side in (-1, 1):
        half = [(0, -0.62), (side * 0.09, -0.5), (side * 0.15, -0.6), (side * 0.2, -0.46), (side * 0.17, 0.5), (0, 0.98)]
        blade = slab('blade', half if side > 0 else half[::-1], 0.05, iron, 0.012)
        blade.data.transform(Matrix.Rotation(math.radians(side * 16), 4, 'Z'))
        put(blade, (0.12, -0.16, 0.08), 38)
    # 釘穴のある、曲がった帯金
    strip = slab('strip', [(-0.8, -0.1), (-0.3, -0.12), (0.3, -0.1), (0.62, -0.13), (0.7, 0.03), (0.58, 0.12), (0.0, 0.11), (-0.76, 0.12)], 0.05, rusty, 0.012)
    modify(strip, 'SUBSURF', subdivision_type='SIMPLE', levels=3)
    at = c.coordinates(strip.data)
    at[:, 1] += 0.28 * at[:, 0] ** 2
    c.set_coordinates(strip.data, at)
    put(strip, (0.02, 0.04, -0.34), -24)
    for x in (-0.5, 0.3):
        put(ball('hole', (x, 0.28 * x * x - 0.02, 0), (0.042, 0.02, 0.042), material('hole', 0x120e0c, 0.9), detail=3), (0.02, 0.04, -0.34), -24)
    # 兜か胴から千切れた板
    put(slab('shard', [(-0.36, -0.24), (-0.05, -0.33), (0.12, -0.18), (0.38, -0.13), (0.27, 0.18), (0.05, 0.12), (-0.12, 0.33), (-0.33, 0.13)], 0.05, dark, 0.014), (-0.42, -0.08, 0.3), 12, 10)
    return Matrix.Rotation(math.radians(-14), 4, 'Z') @ Matrix.Rotation(math.radians(10), 4, 'X')


def wraith_ash():
    rng = np.random.default_rng(12)
    ash = material('ash', 0x3d4044, 0.95, grain=1.0, scale=7, patina=0x24262a)
    pale = material('pale', 0x6d7276, 0.95)
    cold = material('cold', 0x7d9aa6, 0.6, glow=(0x4f8ea8, 1.1))
    cloth = material('cloth', 0x2c2a2c, 0.95, grain=0.7, scale=6)
    # 焼け残った衣の切れ端の上に、灰が積もる
    ragged = [(1.0 * (1 + 0.12 * math.sin(k * 5.3) + 0.09 * math.sin(k * 2.1)) * math.cos(a), 1.0 * (1 + 0.12 * math.sin(k * 5.3) + 0.09 * math.sin(k * 2.1)) * math.sin(a)) for k, a in enumerate(np.linspace(0, math.tau, 30, endpoint=False))]
    rag = slab('rag', ragged, 0.03, cloth, 0.008)
    rag.data.transform(Matrix.Rotation(math.radians(-90), 4, 'X'))
    rings, sides = 26, 72
    verts = [(0, 0, 0.62)]
    for i in range(1, rings):
        r = 0.86 * i / (rings - 1)
        for a in np.linspace(0, math.tau, sides, endpoint=False):
            lump = 0.035 * math.sin(a * 5 + r * 9) + 0.03 * math.sin(a * 3 - r * 14) + rng.normal(0, 0.012)
            verts.append((r * math.cos(a) * (1 + 0.06 * math.sin(a * 4)), r * math.sin(a), max(0.02, 0.62 * math.exp(-(r * 1.75) ** 2) + lump * min(1, r * 4))))
    faces = [(0, 1 + k, 1 + (k + 1) % sides) for k in range(sides)]
    faces += [(1 + (i - 1) * sides + k, 1 + i * sides + k, 1 + i * sides + (k + 1) % sides, 1 + (i - 1) * sides + (k + 1) % sides) for i in range(1, rings - 1) for k in range(sides)]
    add('heap', verts, faces, ash)
    for k in range(150):
        r, a = 0.9 * math.sqrt(rng.uniform(0, 1)), rng.uniform(0, math.tau)
        z = 0.62 * math.exp(-(r * 1.75) ** 2) + 0.025
        size = rng.uniform(0.012, 0.035)
        ball('flake', (r * math.cos(a), r * math.sin(a), z), (size, size * 0.8, size * 0.5), cold if k % 9 == 0 else pale, (rng.uniform(0, 3), rng.uniform(0, 3), 0), 1)
    # ほどけ切らない揺らぎが、細く立ち昇る
    for start, height, sway in (((-0.12, -0.1), 0.75, 0.13), ((0.16, 0.05), 0.55, -0.1), ((0.02, 0.12), 0.95, 0.09)):
        s = np.linspace(0, 1, 40)
        wisp = np.stack([start[0] + sway * np.sin(s * 5.2) * (0.3 + s), np.full(40, start[1]), 0.5 + height * s], 1)
        tube('wisp', wisp, 0.011 * np.sin(np.clip(s * 1.05, 0.02, 1) * math.pi * 0.97) + 0.002, cold, 8)
    return Matrix.Rotation(math.radians(26), 4, 'X')


def shimmer_drop():
    glass = material('glass', 0x6f6694, 0.06)
    surface = glass.node_tree.nodes['Principled BSDF']
    surface.inputs['Transmission Weight'].default_value = 0.8
    surface.inputs['IOR'].default_value = 1.18
    t = np.linspace(0, 1, 46)
    profile = [(max(0.004, 0.62 * math.sin(math.pi * v ** 0.62) * (1 - v) ** 0.42 * 1.25), -0.72 + 1.75 * v) for v in t]
    drop = lathe('drop', profile, glass, 64)
    # 雫はわずかに傾いで固まっている
    at = c.coordinates(drop.data)
    at[:, 0] += 0.16 * np.clip(at[:, 2], 0, 2) ** 2
    c.set_coordinates(drop.data, at)
    for k, (color, glow, radius, turns, phase) in enumerate(((0x6a6286, 0x5a4a90, 0.36, 0.9, 0), (0x68808e, 0x40687e, 0.27, 1.3, 2.2), (0x9a94ac, 0x7a6ca8, 0.2, 0.7, 4.1), (0x57506e, 0x43386e, 0.42, 0.6, 5.2))):
        s = np.linspace(0, 1, 90)
        swell = radius * np.sin(s * math.pi) ** 0.8 * (1 - 0.55 * s) * (1 + 0.3 * np.sin(s * 11 + phase * 2))
        z = -0.55 + 1.2 * s
        smoke = np.stack([swell * np.cos(s * turns * math.tau + phase) + 0.16 * np.clip(z, 0, 2) ** 2, swell * np.sin(s * turns * math.tau + phase), z], 1)
        tube('smoke', smoke, (0.035 + 0.02 * np.sin(s * 17 + phase)) * np.sin(np.clip(s, 0.02, 0.98) * math.pi) + 0.004, material(f'smoke{k}', color, 0.9, glow=(glow, 0.8)), 10)
    ball('heart', (0, 0, -0.28), (0.09, 0.09, 0.12), material('heart', 0xb8b0d0, 0.6, glow=(0x8c78c8, 2.2)))
    return Matrix.Rotation(math.radians(8), 4, 'Y')


def beast_fang():
    ivory = material('ivory', 0xa8926c, 0.42, patina=0x6a5433, scale=2.4, grain=0.35)
    bronze = material('bronze', 0x7a5830, 0.42, 0.92, patina=0x2f5a4e, scale=2.2, grain=0.6)
    crack = material('crack', 0x1e150d, 0.9)

    def fang(size, at, tilt):
        t = np.linspace(0, 1, 60)
        path = np.stack([0.62 * t ** 1.7, 0 * t, 1.7 * t - 0.42 * t ** 3], 1)
        radii = 0.235 * (1 - t ** 1.9 * 0.97) * (1 + 0.02 * np.sin(t * 46) * (1 - t))
        parts = [tube('fang', path, radii, ivory, 32)]
        # 根元に、噛み砕いた青銅が食い込んでいる
        parts.append(tube('root', [(0.02 * k, 0, -0.16 + 0.06 * k) for k in range(7)], [0.2, 0.27, 0.255, 0.27, 0.25, 0.262, 0.235], bronze, 28))
        for angle, start, end in ((-1.7, 0.14, 0.52), (-1.2, 0.3, 0.72), (-2.1, 0.34, 0.6)):
            line = [(path[i][0] + radii[i] * 0.99 * math.cos(angle + 0.05 * math.sin(i * 0.45)), radii[i] * 0.99 * math.sin(angle + 0.05 * math.sin(i * 0.45)), path[i][2]) for i in range(int(start * 60), int(end * 60))]
            parts.append(tube('crack', line, 0.0045, crack, 5))
        for part in parts:
            part.data.transform(Matrix.Translation(at) @ Matrix.Rotation(math.radians(tilt), 4, 'Y') @ Matrix.Scale(size, 4))

    fang(1, (-0.42, 0, -0.5), 12)
    fang(0.78, (0.36, -0.35, -0.72), 30)
    return Matrix.Rotation(math.radians(-14), 4, 'Z')


def beast_horn():
    horn = material('horn', 0x5c4c3c, 0.55, grain=0.9, scale=3, texture='bark_color.webp')
    bronze = material('bronze', 0x7a5830, 0.42, 0.92, patina=0x2f5a4e, scale=1.8, grain=0.7)
    core = material('core', 0x2a1c12, 0.9)
    # tools/assets/build_beast.py の角と同じ曲がり方
    points = np.array([(0.115, -0.83, 1.2), (0.235, -0.8, 1.315), (0.375, -0.86, 1.36), (0.445, -1.02, 1.33), (0.415, -1.19, 1.3), (0.33, -1.31, 1.34)]) - [0.3, -1.05, 1.31]
    knots, fine = np.linspace(0, 1, 6), np.linspace(0, 1, 140)
    fit = [np.polynomial.Polynomial.fit(knots, points[:, k], 5)(fine) for k in range(3)]
    path = np.stack(fit, 1) * 3.4
    ridge = 1 + 0.075 * np.sin(fine * 88) * (1 - fine)
    radii = 0.078 * 3.4 * (1 - fine ** 1.6 * 0.95) * ridge
    tube('horn', path, radii, horn, 40)
    # 根元に染みた青銅と、折れ口
    tube('soak', path[:30] , radii[:30] * np.linspace(1.05, 0.97, 30), bronze, 40)
    for start, end, wide in ((26, 44, 0.05), (20, 58, 0.035), (24, 50, 0.04)):
        angle = {26: 0.4, 20: 2.2, 24: 4.0}[start]
        along = np.gradient(path, axis=0)
        vein = []
        for i in range(start, end):
            a = Vector(along[i]).normalized()
            u = a.cross(Vector((0, 0, 1))).normalized()
            v = a.cross(u)
            turn = angle + 0.25 * math.sin(i * 0.5)
            vein.append(Vector(path[i]) + (u * math.cos(turn) + v * math.sin(turn)) * radii[i] * 0.97)
        tube('vein', vein, wide * np.linspace(1, 0.1, len(vein)), bronze, 8)
    a = Vector(path[1] - path[0]).normalized()
    stump = lathe('stump', [(0.225, 0), (0.2, 0.05), (0.09, 0.02)], core, 32)
    stump.data.transform(Matrix.Translation(Vector(path[0]) - a * 0.01) @ Vector((0, 0, 1)).rotation_difference(-a).to_matrix().to_4x4())
    return Matrix.Rotation(math.radians(58), 4, 'X') @ Matrix.Rotation(math.radians(24), 4, 'Z')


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
    'potion': potion, 'woodenBird': wooden_bird, 'charcoal': charcoal,
    'bronzeShard': bronze_shard, 'plumbBob': plumb_bob, 'starPlate': star_plate, 'bronzeFinger': bronze_finger,
    'houndPelt': hound_pelt, 'houndTail': hound_tail, 'silverClasp': silver_clasp, 'ironScrap': iron_scrap, 'wraithAsh': wraith_ash, 'shimmerDrop': shimmer_drop,
    'beastFang': beast_fang, 'beastHorn': beast_horn,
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
