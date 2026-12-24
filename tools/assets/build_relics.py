"""宝箱、灯籠、呪われた剣、丸盾と、均衡の傾きで育つ結晶や異形の草を1つの glb にまとめる。
使い方: blender -b -P build_relics.py -- 素材フォルダ 出力glb
計算で作る物は材質の名前だけを付け、実際の材質は描画側で割り当てる。座標は Blender のまま (Z が上、正面は -Y)"""
import os
import sys

sys.path.append(os.path.dirname(os.path.abspath(__file__)))
import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
import common as c

folder, output = sys.argv[sys.argv.index('--') + 1:]
random = np.random.default_rng(23)
bpy.ops.wm.read_factory_settings(use_empty=True)
kept = []


def unit(v):
    return np.asarray(v, float) / max(np.linalg.norm(v), 1e-9)


# ---- 写真計測の素材 ----

def bring(asset, groups, limit, size):
    """groups は (元の物の名前の一部, 新しい名前, 原点)。原点は回転の軸にする位置"""
    images = set(bpy.data.images)
    before = set(bpy.context.scene.objects)
    bpy.ops.import_scene.gltf(filepath=f'{folder}/{asset}/{asset}.gltf')
    added = [o for o in bpy.context.scene.objects if o not in before and o.type == 'MESH']
    # 結合すると元の物は消えるため、先に名前で引けるようにしておく
    found = {o.name.split('.')[0]: o for o in added}
    for parts, name, origin in groups:
        own = [found[part] for part in parts]
        for o in own:
            world = o.matrix_world.copy()
            o.parent = None
            o.data = o.data.copy()
            o.data.transform(world)
            o.matrix_world = Matrix()
        bpy.ops.object.select_all(action='DESELECT')
        for o in own:
            o.select_set(True)
        obj = bpy.context.view_layer.objects.active = own[0]
        if len(own) > 1:
            bpy.ops.object.join()
        obj.name = obj.data.name = name
        c.decimate(obj, limit)
        c.set_coordinates(obj.data, c.coordinates(obj.data) - np.array(origin, np.float32))
        kept.append(obj)
        print('relic', name, len(obj.data.polygons), [m.name for m in obj.data.materials])
    for image in set(bpy.data.images) - images:
        if image.size[0] > size:
            image.scale(size, size)
            image.pack()


HINGE = (0, 0.2571, 0.4205)
bring('treasure_chest', [
    (['treasure_chest_bottom', 'treasure_chest_handle_left', 'treasure_chest_handle_right'], 'chest', (0, 0, 0)),
    (['treasure_chest_lid', 'treasure_chest_lock'], 'chest_lid', HINGE)
], 5200, 1024)
# 持ち手の輪が原点。手から吊り下げる
bring('wooden_lantern_01', [(['wooden_lantern_01', 'wooden_lantern_01_door', 'wooden_lantern_01_handle'], 'lantern', (0, 0, 0.5))], 3600, 512)


# ---- 計算で作る形 ----

def material(name):
    return bpy.data.materials.get(name) or bpy.data.materials.new(name)


class Shape:
    """材質の違う部品を1つの物へまとめる"""

    def __init__(self, name):
        self.name = name
        self.parts = []

    def add(self, kind, vertices, faces, uvs, smooth=True, shade=None):
        data = bpy.data.meshes.new(self.name)
        data.from_pydata([tuple(map(float, v)) for v in vertices], [], faces)
        layer = data.uv_layers.new(name='UVMap')
        tint = data.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT')
        for i in range(len(vertices)):
            tint.data[i].color = (*([shade[i]] * 3 if shade is not None else (1, 1, 1)), 1)
        for loop in data.loops:
            layer.data[loop.index].uv = uvs[loop.vertex_index]
        edit = bmesh.new()
        edit.from_mesh(data)
        bmesh.ops.remove_doubles(edit, verts=edit.verts, dist=1e-6)
        bmesh.ops.recalc_face_normals(edit, faces=edit.faces)
        edit.to_mesh(data)
        edit.free()
        data.materials.append(material(kind))
        if smooth:
            data.shade_smooth()
        item = bpy.data.objects.new(self.name, data)
        bpy.context.scene.collection.objects.link(item)
        self.parts.append(item)

    def finish(self):
        bpy.ops.object.select_all(action='DESELECT')
        for item in self.parts:
            item.select_set(True)
        obj = bpy.context.view_layer.objects.active = self.parts[0]
        if len(self.parts) > 1:
            bpy.ops.object.join()
        obj.name = obj.data.name = self.name
        kept.append(obj)
        print('relic', self.name, sum(len(p.vertices) - 2 for p in obj.data.polygons), [m.name for m in obj.data.materials])


def lathe(shape, kind, profile, segments=32, center=(0, 0, 0), axis='Z', scale=(1, 1)):
    """profile は (半径, 高さ) の列"""
    vertices, uvs, faces = [], [], []
    length = 0
    for i, (r, z) in enumerate(profile):
        if i:
            length += np.hypot(r - profile[i - 1][0], z - profile[i - 1][1])
        for j in range(segments + 1):
            a = j / segments * 2 * np.pi
            x, y = np.cos(a) * r * scale[0], np.sin(a) * r * scale[1]
            point = {'Z': (x, y, z), 'X': (z, x, y), 'Y': (x, z, y)}[axis]
            vertices.append(np.add(center, point))
            uvs.append((j / segments * max(r for r, _ in profile) * 6, length))
    for i in range(len(profile) - 1):
        for j in range(segments):
            a = i * (segments + 1) + j
            faces.append((a, a + 1, a + segments + 2, a + segments + 1))
    shape.add(kind, vertices, faces, uvs)


def tube(shape, kind, path, radii, sides=8, shade=None, grain=1.0):
    path = np.asarray(path, float)
    vertices, uvs, faces, tints = [], [], [], []
    normal = np.array([1.0, 0, 0])
    travelled = 0
    for i, point in enumerate(path):
        direction = unit(path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)])
        normal = unit(normal - direction * normal.dot(direction))
        other = np.cross(direction, normal)
        if i:
            travelled += np.linalg.norm(point - path[i - 1])
        for j in range(sides + 1):
            a = j / sides * 2 * np.pi
            bump = 1 + grain * 0.09 * np.sin(a * 3 + i * 1.3) if j < sides else 1 + grain * 0.09 * np.sin(i * 1.3)
            vertices.append(point + (normal * np.cos(a) + other * np.sin(a)) * radii[i] * bump)
            uvs.append((j / sides * 0.5, travelled))
            tints.append(1 if shade is None else shade[i])
    for i in range(len(path) - 1):
        for j in range(sides):
            a = i * (sides + 1) + j
            faces.append((a, a + 1, a + sides + 2, a + sides + 1))
    shape.add(kind, vertices, faces, uvs, shade=tints)


# ---- 哭き錆。握りの中心が原点で、刃は下 (-Z) へ伸びる。平たい面は X を向く ----

def weeping_rust():
    sword = Shape('weeping_rust')
    top, tip, rows = -0.115, -0.845, 46
    vertices, uvs, faces, tints = [], [], [], []
    notch = np.zeros((rows + 1, 2))
    for side in (0, 1):
        for _ in range(7):
            place, depth, wide = random.uniform(0.08, 0.9), random.uniform(0.003, 0.0085), random.uniform(0.012, 0.03)
            notch[:, side] += depth * np.exp(-((np.linspace(0, 1, rows + 1) - place) / wide) ** 2)
    for i in range(rows + 1):
        t = i / rows
        z = top + (tip - top) * t
        width = 0.0335 * (1 - 0.32 * t) * min(1, (1 - t) / 0.13) ** 0.75
        thick = 0.0062 * (1 - 0.45 * t) * min(1, (1 - t) / 0.08) ** 0.5
        lean = 0.004 * np.sin(t * 5.2)
        front, back = width - notch[i, 0], width - notch[i, 1]
        ring = [(0, -front), (thick * 0.75, -front * 0.55), (thick, -0.0055), (thick * 0.45, 0), (thick, 0.0055), (thick * 0.75, back * 0.55), (0, back),
                (-thick * 0.75, back * 0.55), (-thick, 0.0055), (-thick * 0.45, 0), (-thick, -0.0055), (-thick * 0.75, -front * 0.55)]
        rough = random.uniform(-1, 1, 12) * 0.0009 * (t < 0.97)
        for j, (x, y) in enumerate(ring):
            vertices.append((x * (1 + rough[j] * 60), y + lean, z))
            uvs.append((y * 4 + (0.5 if x < 0 else 0), z * 4))
            tints.append(0.55 + 0.45 * abs(y) / max(width, 1e-4))
    for i in range(rows):
        for j in range(12):
            a, b = i * 12 + j, i * 12 + (j + 1) % 12
            faces.append((a, b, b + 12, a + 12))
    sword.add('blade', vertices, faces, uvs, smooth=False, shade=tints)
    # 樋の底で赤く光る割れ目。両面に細く走らせる
    for sign in (1, -1):
        vertices, uvs, faces = [], [], []
        for i in range(37):
            t = i / 36 * 0.86 + 0.02
            z = top + (tip - top) * t
            thick = 0.0062 * (1 - 0.45 * t)
            wide = 0.0024 * (0.35 + 0.65 * abs(np.sin(i * 1.9) * np.cos(i * 0.7))) * (1 - t) ** 0.3
            y = 0.004 * np.sin(t * 5.2) + 0.0011 * np.sin(i * 2.3)
            for side in (-1, 1):
                vertices.append((sign * thick * 0.62, y + side * wide, z))
                uvs.append((side, t))
            if i:
                a = i * 2
                faces.append((a - 2, a - 1, a + 1, a))
        sword.add('curse', vertices, faces, uvs)
    # 割れた鐘の縁を曲げた鍔、革を巻いた握り、鐘の舌の形の柄頭
    for side in (-1, 1):
        steps = np.linspace(0, 1, 12)
        path = [(0.002 * np.sin(s * 9), side * (0.008 + 0.088 * s), -0.098 - 0.034 * s ** 2 + 0.012 * np.sin(s * 4)) for s in steps]
        tube(sword, 'blade', path, 0.0105 * (1 - steps * 0.55) + 0.0015, 8, shade=[0.8] * 12)
    lathe(sword, 'blade', [(0.0, -0.112), (0.017, -0.11), (0.0195, -0.1), (0.017, -0.088), (0.012, -0.082)], 14, scale=(0.75, 1.15))
    grip = [(0.0118 + 0.0016 * (i % 2) + 0.0015 * np.sin(i / 22 * np.pi), -0.084 + i * 0.0076) for i in range(23)]
    lathe(sword, 'wrap', grip, 14, scale=(0.86, 1.12))
    lathe(sword, 'blade', [(0.011, 0.082), (0.015, 0.087), (0.0145, 0.093), (0.0195, 0.104), (0.0205, 0.113), (0.015, 0.123), (0.0, 0.127)], 14)
    sword.finish()


# ---- 番人の丸盾。表は -Y、上が +Z ----

def warden_shield():
    shield = Shape('warden_shield')
    radius, count = 0.345, 8
    width = radius * 2 / count
    dome = lambda x, z: 0.062 * (1 - (x * x + z * z) / radius ** 2)
    for i in range(count):
        x0 = -radius + width * i
        columns, steps = 3, 16
        vertices, uvs, faces, tints = [], [], [], []
        for face in (0, 1):
            for j in range(steps + 1):
                for k in range(columns + 1):
                    x = x0 + 0.0016 + (width - 0.0032) * k / columns
                    reach = np.sqrt(max(radius ** 2 - x ** 2, 0.0008)) - 0.004
                    z = -reach + 2 * reach * j / steps
                    edge = 0.002 if k in (0, columns) else 0
                    vertices.append((x, -dome(x, z) + (0.0085 - edge if face else -0.0085 + edge), z))
                    uvs.append((x * 1.6 + i * 0.37, z * 1.6))
                    tints.append(0.55 if face else 0.8 - 0.25 * (k in (0, columns)))
        row, size = columns + 1, (columns + 1) * (steps + 1)
        for j in range(steps):
            for k in range(columns):
                a = j * row + k
                faces += [(a, a + 1, a + row + 1, a + row), (size + a + 1, size + a, size + a + row, size + a + row + 1)]
            for k in (0, columns):
                a = j * row + k
                faces.append((a, a + row, size + a + row, size + a))
        for j in (0, steps):
            for k in range(columns):
                a = j * row + k
                faces.append((a, a + 1, size + a + 1, size + a))
        shield.add('planks', vertices, faces, uvs, smooth=False, shade=tints)
    lathe(shield, 'iron', [(radius - 0.018, -0.015), (radius + 0.004, -0.017), (radius + 0.011, -0.004), (radius + 0.008, 0.011), (radius - 0.012, 0.013)], 52, axis='Y')
    # 中央の青銅の鐘と、それを囲む輪
    lathe(shield, 'bronze', [(0.118, -0.056), (0.112, -0.07), (0.094, -0.073), (0.082, -0.082), (0.07, -0.108), (0.046, -0.128), (0.02, -0.136), (0.0, -0.138)], 40, axis='Y')
    lathe(shield, 'bronze', [(0.204, -0.036), (0.2, -0.05), (0.186, -0.052), (0.182, -0.04)], 48, axis='Y')
    for i in range(8):
        a = (i + 0.5) / 8 * 2 * np.pi
        x, z = np.cos(a), np.sin(a)
        lathe(shield, 'iron', [(0.0105, -dome(x * 0.26, z * 0.26) - 0.006), (0.0095, -dome(x * 0.26, z * 0.26) - 0.0145), (0.0, -dome(x * 0.26, z * 0.26) - 0.018)], 10, (x * 0.262, 0, z * 0.262), 'Y')
        # 縁から中央へ走る鉄の帯
        if i % 2 == 0:
            vertices, uvs, faces = [], [], []
            b = a - np.pi / 8
            along, across = np.array([np.cos(b), 0, np.sin(b)]), np.array([-np.sin(b), 0, np.cos(b)])
            for j in range(9):
                r = 0.105 + (radius - 0.115) * j / 8
                for side, lift in ((-1, 0.006), (-0.8, 0.0125), (0.8, 0.0125), (1, 0.006)):
                    p = along * r + across * side * 0.016
                    vertices.append((p[0], -dome(p[0], p[2]) - lift, p[2]))
                    uvs.append((side * 0.05, r * 2))
            for j in range(8):
                for k in range(3):
                    n = j * 4 + k
                    faces.append((n, n + 1, n + 5, n + 4))
            shield.add('iron', vertices, faces, uvs, smooth=False)
    # 裏の持ち手
    path = [(0.0, -0.045, 0.085), (0.0, 0.005, 0.07), (0.0, 0.022, 0.0), (0.0, 0.005, -0.07), (0.0, -0.045, -0.085)]
    tube(shield, 'wrap', path, [0.009, 0.011, 0.013, 0.011, 0.009], 8)
    shield.finish()


# ---- 法に傾いたときに育つ結晶 ----

def crystal(shape, base, direction, length, radius):
    direction = unit(direction)
    side = unit(np.cross(direction, (0.3, 1, 0.1)))
    other = np.cross(direction, side)
    vertices, uvs, faces = [], [], []
    turn = random.uniform(0, 6)
    lean = random.uniform(-0.28, 0.28, 2)
    for ring, (along, wide) in enumerate(((0, 0.82), (0.7, 1.0), (1.0, 0.0))):
        for j in range(6):
            a = turn + j / 6 * 2 * np.pi
            spread = radius * wide * (1 + 0.22 * np.sin(j * 2.1 + turn))
            shift = side * lean[0] * radius * (ring == 2) + other * lean[1] * radius * (ring == 2)
            vertices.append(np.asarray(base) + direction * length * along * (1 + (0.05 * np.sin(j * 1.7 + turn) if ring == 1 else 0)) + (side * np.cos(a) + other * np.sin(a)) * spread + shift)
            uvs.append((j / 6, along))
    for ring in range(2):
        for j in range(6):
            a, b = ring * 6 + j, ring * 6 + (j + 1) % 6
            faces.append((a, b, b + 6, a + 6))
    shape.add('crystal', vertices, faces, uvs, smooth=False)


def crystals(name, count, reach):
    cluster = Shape(name)
    crystal(cluster, (0, 0, -0.08), (0.08, 0.05, 1), reach, reach * 0.12)
    for i in range(count - 1):
        a = i / (count - 1) * 2 * np.pi + random.uniform(-0.4, 0.4)
        away = random.uniform(0.07, 0.2) * reach
        length = reach * random.uniform(0.3, 0.72)
        crystal(cluster, (np.cos(a) * away, np.sin(a) * away, -0.06), (np.cos(a) * random.uniform(0.35, 0.95), np.sin(a) * random.uniform(0.35, 0.95), 1), length, length * random.uniform(0.12, 0.17))
    cluster.finish()


# ---- 混沌に傾いたときに伸びる、異形の草 ----

def tendrils(name, count, reach):
    """地面から巻き上がる黒い茎。先端の袋が光る"""
    plant = Shape(name)
    for i in range(count):
        a = i / count * 2 * np.pi + random.uniform(-0.4, 0.4)
        height = reach * random.uniform(0.55, 1.0)
        curl = random.uniform(1.6, 3.4) * random.choice((-1, 1))
        steps = np.linspace(0, 1, 20)
        path, x, z, bend = [], 0.05 * reach, -0.05, 0.25
        for s in steps:
            path.append((np.cos(a + s * 0.6) * x, np.sin(a + s * 0.6) * x, z))
            bend = 0.25 + s ** 2.2 * abs(curl)
            x += np.sin(bend) * height / 20 * 0.9
            z += np.cos(bend) * height / 20 * 1.15
        radii = height * (0.042 * (1 - steps) ** 0.8 + 0.007)
        tube(plant, 'tendril', path, radii, 7, shade=0.35 + 0.65 * steps, grain=1.6)
        size = height * random.uniform(0.034, 0.05)
        end = np.array(path[-1])
        bulb = [(np.sin(t) * size, -np.cos(t) * size * 1.35) for t in np.linspace(0.15, np.pi, 7)]
        lathe(plant, 'spore', bulb, 9, end)
    # 根元に広がる葉のような襞
    for i in range(6):
        a = i / 6 * 2 * np.pi + random.uniform(-0.3, 0.3)
        vertices, uvs, faces, tints = [], [], [], []
        length = reach * random.uniform(0.26, 0.42)
        for j in range(8):
            t = j / 7
            wide = 0.1 * reach * np.sin(np.pi * min(1, t * 0.9 + 0.12)) * (1 + 0.2 * np.sin(j * 2.7))
            for k in range(3):
                side = k - 1
                r = 0.03 * reach + length * t
                x = np.cos(a) * r - np.sin(a) * side * wide
                y = np.sin(a) * r + np.cos(a) * side * wide
                vertices.append((x, y, 0.01 + 0.17 * reach * np.sin(t * 2.5) + abs(side) * 0.05 * reach * (1 - t * 0.4)))
                uvs.append((side, t * 2))
                tints.append(0.5 + 0.5 * t)
        for j in range(7):
            for k in range(2):
                n = j * 3 + k
                faces.append((n, n + 1, n + 4, n + 3))
        plant.add('tendril', vertices, faces, uvs, shade=tints)
    plant.finish()


weeping_rust()
warden_shield()
crystals('crystals_a', 7, 1.0)
crystals('crystals_b', 5, 0.75)
tendrils('tendrils_a', 6, 1.25)
tendrils('tendrils_b', 4, 0.9)

for o in list(bpy.context.scene.objects):
    if o not in kept:
        bpy.data.objects.remove(o)
c.export(output, image='AUTO')
print('relic', os.path.getsize(output) // 1024, 'KB')
