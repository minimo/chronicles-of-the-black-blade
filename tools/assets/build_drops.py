"""敵が落とし、地面に転がる品物を作る。色と形は、品物のアイコン (build_item_icons.py) に合わせる。
使い方: blender -b -P build_drops.py -- 出力glb
座標は Z が上で、z = 0 が地面、原点が品物の中心。単位は m。小さな金具だけは、草の中でも見えるよう実物より少し大きい。
剣と盾は、主人公が持つモデルをゲームの側で寝かせて使うため、ここでは作らない"""
import math
import os
import sys

sys.path.append(os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
import common as c
import shapes as s

output, = sys.argv[sys.argv.index('--') + 1:]


def linear(value):
    """0xrrggbb を、線形の色に直す"""
    channels = np.array([(value >> shift & 255) / 255 for shift in (16, 8, 0)])
    return np.where(channels <= 0.04045, channels / 12.92, ((channels + 0.055) / 1.055) ** 2.4)


# 色は頂点に付け、材質は艶と光だけを持つ
SURFACES = {
    'fur': {'rough': 0.95}, 'dull': {'rough': 0.88}, 'worn': {'rough': 0.5}, 'metal': {'rough': 0.36, 'metal': 1.0},
    'glass': {'rough': 0.12, 'glow': (0x4c0306, 0.5)}, 'cold': {'rough': 0.6, 'glow': (0x4f8ea8, 1.4)}, 'shimmer': {'rough': 0.08, 'glow': (0x4a3c80, 0.6)}
}
materials = {}


def material(name):
    if name in materials:
        return materials[name]
    look = SURFACES[name]
    mat = materials[name] = bpy.data.materials.new(name)
    mat.use_nodes = True
    surface = mat.node_tree.nodes['Principled BSDF']
    surface.inputs['Base Color'].default_value = (1, 1, 1, 1)
    surface.inputs['Roughness'].default_value = look['rough']
    surface.inputs['Metallic'].default_value = look.get('metal', 0.0)
    # 毛の束と布は裏からも見える
    mat.use_backface_culling = name not in ('fur', 'dull')
    if 'glow' in look:
        color, strength = look['glow']
        surface.inputs['Emission Color'].default_value = (*linear(color), 1)
        surface.inputs['Emission Strength'].default_value = strength
    return mat


class Item:
    """1つの品物。部品を材質ごとに貯める"""

    def __init__(self, name, seed):
        self.name, self.rng, self.parts = name, np.random.default_rng(seed), []

    def add(self, surface, vertices, faces, color, uneven=0.18, spots=18.0):
        """color は1色か、頂点ごとの色。uneven の割合だけ、位置に応じて明暗を付ける"""
        vertices = np.asarray(vertices, float)
        color = np.broadcast_to(linear(color) if isinstance(color, int) else np.asarray(color, float), (len(vertices), 3))
        p = vertices * spots + 31.7
        shade = s.fractal(p[:, 0] + p[:, 2] * 0.7, p[:, 1] - p[:, 2] * 0.6, len(self.parts), 3)
        self.parts.append((surface, vertices, [tuple(int(i) for i in f) for f in faces], color * (1 + (shade[:, None] - 0.5) * 2 * uneven)))

    def tube(self, surface, path, radii, color, segments=10, capped=True, **looks):
        vertices, faces, _ = s.tube(path, radii, segments)
        if capped:
            columns = segments + 1
            last = len(vertices) - columns
            faces = [*faces, tuple(range(segments)), tuple(last + k for k in reversed(range(segments)))]
        self.add(surface, vertices, faces, color, **looks)

    def lathe(self, surface, profile, color, place=np.eye(3), at=(0, 0, 0), sides=16, **looks):
        """profile は (半径, 高さ) を下から並べた物"""
        angles = np.linspace(0, math.tau, sides, endpoint=False)
        vertices = np.array([(r * math.cos(a), r * math.sin(a), z) for r, z in profile for a in angles])
        faces = [*s.grid_faces(len(profile), sides, closed=True), tuple(reversed(range(sides))), tuple((len(profile) - 1) * sides + k for k in range(sides))]
        self.add(surface, vertices @ np.asarray(place).T + at, faces, color, **looks)

    def tufts(self, roots, flow, length, width, colors):
        """根元から flow の向きへ伸びる毛の束。1束を1枚の三角形にする"""
        roots, count = np.asarray(roots, float), len(roots)
        flow = s.unit(s.unit(flow) + self.rng.normal(0, 0.22, (count, 3)))
        side = s.unit(np.cross(flow, self.rng.normal(size=(count, 3)))) * width
        tips = roots + flow * (np.broadcast_to(length, count) * self.rng.uniform(0.6, 1.2, count))[:, None]
        tips[:, 2] = np.maximum(tips[:, 2], 0.004)
        vertices = np.stack([roots - side, roots + side, tips], 1).reshape(-1, 3)
        shade = np.repeat(np.array([linear(value) for value in colors])[self.rng.integers(0, len(colors), count)], 3, 0)
        # 毛先ほど明るくする
        shade = shade * np.tile([0.75, 0.75, 1.35], count)[:, None]
        self.add('fur', vertices, [(k, k + 1, k + 2) for k in range(0, len(vertices), 3)], shade, uneven=0)

    def build(self):
        mesh = bpy.data.meshes.new(self.name)
        slots = list(dict.fromkeys(surface for surface, *_ in self.parts))
        vertices, faces, colors, indices = [], [], [], []
        for surface, points, polygons, color in self.parts:
            start = sum(len(v) for v in vertices)
            vertices.append(points)
            colors.append(color)
            faces += [tuple(start + i for i in polygon) for polygon in polygons]
            indices += [slots.index(surface)] * len(polygons)
        vertices = np.concatenate(vertices)
        # 地面に置き、中心を原点に合わせる
        low, high = vertices.min(0), vertices.max(0)
        vertices = vertices - [(low[0] + high[0]) / 2, (low[1] + high[1]) / 2, low[2]]
        mesh.from_pydata(vertices.tolist(), [], faces)
        for surface in slots:
            mesh.materials.append(material(surface))
        mesh.polygons.foreach_set('material_index', indices)
        mesh.polygons.foreach_set('use_smooth', [True] * len(mesh.polygons))
        layer = mesh.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT')
        layer.data.foreach_set('color', np.hstack([np.clip(np.concatenate(colors), 0, 1), np.ones((len(vertices), 1))]).astype(np.float32).ravel())
        mesh.update()
        obj = bpy.data.objects.new(self.name, mesh)
        bpy.context.collection.objects.link(obj)
        print('drop', self.name, sum(len(f) - 2 for f in faces), 'tris', [round(float(v), 3) for v in high - low])
        return obj


def turn(axis, degrees):
    a = math.radians(degrees)
    cos, sin = math.cos(a), math.sin(a)
    return np.array({'X': [[1, 0, 0], [0, cos, -sin], [0, sin, cos]], 'Y': [[cos, 0, sin], [0, 1, 0], [-sin, 0, cos]], 'Z': [[cos, -sin, 0], [sin, cos, 0], [0, 0, 1]]}[axis])


FUR = (0x2c2723, 0x4a423a, 0x6b6054, 0x8d8070, 0x3a322b)
CORD = 0x8a6238


def ring(center, normal, radius, count=14):
    """normal の周りを一周する輪"""
    normal = s.unit(np.asarray(normal, float))
    side = s.unit(np.cross(normal, [0.3, 0.2, 1.0]))
    lift = np.cross(normal, side)
    a = np.linspace(0, math.tau, count)[:, None]
    return np.asarray(center) + (side * np.cos(a) + lift * np.sin(a)) * radius


def hound_pelt():
    """巻いて紐で縛った毛皮"""
    item = Item('houndPelt', 5)
    half, thick = 0.18, 0.074
    x = np.linspace(-half, half, 15)
    path = np.stack([x, 0.01 * np.sin(x * 14), np.full(15, thick)], 1)
    # 紐の掛かる所でくびれる
    waist = 1 - 0.2 * (np.exp(-((x - 0.09) / 0.022) ** 2) + np.exp(-((x + 0.09) / 0.022) ** 2))
    item.tube('fur', path, thick * waist, FUR[1], 14, capped=False)
    # 巻いた端には、皮の裏地が渦になって見える
    for side in (-1, 1):
        a = np.linspace(0.3, math.tau * 2.4, 42)
        r = 0.07 * a / a[-1]
        item.tube('dull', np.stack([np.full(42, side * (half - 0.004)), r * np.cos(a), thick + r * np.sin(a)], 1), 0.0065, 0x8a6a4c, 5)
        item.lathe('dull', [(0.069, 0), (0.066, 0.004)], 0x3b2a1e, turn('Y', side * 90), (side * (half - 0.012), 0, thick))
    count = 620
    angle = item.rng.uniform(0, math.tau, count)
    along = item.rng.uniform(-half, half, count)
    out = np.stack([np.zeros(count), np.cos(angle), np.sin(angle)], 1)
    roots = np.stack([along, np.zeros(count), np.full(count, thick)], 1) + out * (thick * np.interp(along, x, waist) * 0.96)[:, None]
    # 毛は巻いた向きに寝る
    flow = np.stack([item.rng.normal(0, 0.25, count), -np.sin(angle), np.cos(angle)], 1) + out * 0.45
    item.tufts(roots, flow, 0.05, 0.0075, FUR)
    for at in (-0.09, 0.09):
        for shift in (-0.006, 0.006):
            item.tube('dull', ring((at + shift, 0, thick), (1, 0, 0), thick * 0.87), 0.005, CORD, 5, capped=False)
    item.build()


def hound_tail():
    item = Item('houndTail', 8)
    path = s.curve([(-0.17, -0.05, 0.024), (-0.09, 0.0, 0.034), (0.0, 0.025, 0.038), (0.09, 0.01, 0.036), (0.17, -0.05, 0.022)], 18)
    t = np.linspace(0, 1, 18)
    thick = 0.013 + 0.022 * np.sin(t * math.pi) ** 0.8
    item.tube('fur', path, thick, FUR[1], 9)
    along = s.unit(np.gradient(path, axis=0))
    pick = item.rng.integers(1, 17, 420)
    angle = item.rng.uniform(0, math.tau, 420)
    side = s.unit(np.cross(along[pick], [0, 0, 1]))
    out = side * np.cos(angle)[:, None] + np.cross(side, along[pick]) * np.sin(angle)[:, None]
    roots = path[pick] + out * thick[pick, None] * 0.85
    for tip, colors in ((False, FUR[1:4]), (True, (FUR[0], FUR[4]))):
        chosen = (t[pick] > 0.72) == tip
        item.tufts(roots[chosen], (along[pick] + out * 0.4)[chosen], 0.06, 0.006, colors)
    for k in range(3):
        item.tube('dull', ring(path[1] + along[1] * k * 0.008, along[1], 0.019), 0.0045, CORD, 5, capped=False)
    item.build()


def silver_clasp():
    """切れ目のある輪に、長い針を通した留め金"""
    item = Item('silverClasp', 3)
    a = np.radians(np.linspace(-68, 248, 34))
    twist = 0.0085 + 0.0014 * np.sin(np.linspace(0, 34 * math.pi * 0.9, 34))
    item.tube('metal', np.stack([0.056 * np.cos(a), 0.056 * np.sin(a), np.full(34, 0.012)], 1), twist, 0x8c8e96, 8, uneven=0.4, spots=60)
    ball = [(0.0145 * math.sin(v), -0.0145 * math.cos(v)) for v in np.linspace(0.15, math.pi - 0.15, 7)]
    for angle in (-68, 248):
        item.lathe('metal', ball, 0x9a9ca4, at=(0.056 * math.cos(math.radians(angle)), 0.056 * math.sin(math.radians(angle)), 0.0145), sides=10, uneven=0.4)
    t = np.linspace(0, 1, 12)
    pin = np.stack([-0.045 + 0.09 * t, 0.088 - 0.18 * t, 0.024 - 0.018 * t], 1)
    item.tube('metal', pin, 0.0052 * (1 - t ** 4 * 0.85), 0xb2b4bb, 7)
    item.build()


def iron_scrap():
    """折れた剣の切っ先、曲がった帯金、千切れた板"""
    item = Item('ironScrap', 14)
    iron, rust = 0x5d5a58, 0x6b3a20

    def plate(outline, thickness, place, at, color, bend=0.0):
        """輪郭に厚みを付けた板。角が丸く見えないよう、面ごとに頂点を分ける"""
        flat = [(x, y, bend * x * x) for x, y in outline]
        low, high = [(x, y, z - thickness / 2) for x, y, z in flat], [(x, y, z + thickness / 2) for x, y, z in flat]
        count = len(outline)
        sides = [[low[k], low[(k + 1) % count], high[(k + 1) % count], high[k]] for k in range(count)]
        vertices, faces = [], []
        for polygon in (high, low[::-1], *sides):
            faces.append(tuple(range(len(vertices), len(vertices) + len(polygon))))
            vertices += polygon
        item.add('metal', np.array(vertices) @ np.asarray(place).T + at, faces, color, uneven=0.55, spots=70)

    # 切っ先は、中央の稜線を挟んだ2枚で厚みを見せる
    for side in (-1, 1):
        half = [(-0.085, 0.0), (-0.07, side * 0.012), (-0.082, side * 0.021), (0.05, side * 0.019), (0.105, 0.0)]
        plate(half if side < 0 else half[::-1], 0.006, turn('Z', 18) @ turn('X', side * -9), (0.0, 0.018, 0.013), iron)
    strip = [(-0.07, -0.011), (-0.03, -0.012), (0.03, -0.01), (0.062, -0.014), (0.07, 0.004), (0.058, 0.012), (0.0, 0.011), (-0.066, 0.012)]
    plate(strip, 0.005, turn('Z', -38), (0.012, -0.03, 0.006), rust, bend=5.0)
    shard = [(-0.036, -0.022), (-0.004, -0.031), (0.012, -0.018), (0.036, -0.012), (0.026, 0.016), (0.004, 0.012), (-0.012, 0.03), (-0.032, 0.012)]
    plate(shard, 0.005, turn('Z', 70) @ turn('X', 12), (-0.062, -0.036, 0.011), 0x4b4643)
    item.build()


def potion():
    """横に倒れた小瓶"""
    item = Item('potion', 4)
    lie = turn('Z', 24) @ turn('Y', 82)
    size = 0.125
    scale = lambda profile: [(r * size, z * size) for r, z in profile]
    looks = {'uneven': 0.05, 'sides': 18}
    item.lathe('glass', scale([(0.02, 0), (0.3, 0.01), (0.42, 0.12), (0.47, 0.32), (0.42, 0.52), (0.28, 0.67), (0.15, 0.76), (0.125, 0.8), (0.12, 1.0)]), 0x5c060b, lie, **looks)
    item.lathe('worn', scale([(0.12, 0.98), (0.17, 1.0), (0.17, 1.06), (0.1, 1.08)]), 0x6c7771, lie, **looks)
    item.lathe('dull', scale([(0.1, 1.05), (0.115, 1.2), (0.09, 1.24)]), 0x8a6a48, lie, **looks)
    for z in (0.84, 0.9):
        a = np.linspace(0, math.tau, 14)
        item.tube('dull', np.stack([0.142 * np.cos(a), 0.142 * np.sin(a), np.full(14, z)], 1) * size @ lie.T, 0.0032, CORD, 5, capped=False)
    item.build()


def wraith_ash():
    """焼け残った衣の切れ端に、灰が積もる"""
    item = Item('wraithAsh', 12)
    rings, sides = 8, 30
    a = np.linspace(0, math.tau, sides, endpoint=False)
    ragged = 0.14 * (1 + 0.13 * np.sin(np.arange(sides) * 5.3) + 0.1 * np.sin(np.arange(sides) * 2.1))
    cloth = [(r * k * math.cos(v), r * k * math.sin(v), 0.004 + 0.012 * k * abs(math.sin(v * 3.5 + k))) for k in np.linspace(0.05, 1, rings) for r, v in zip(ragged, a)]
    item.add('dull', cloth, s.grid_faces(rings, sides, closed=True), 0x2c2a2c, 0.3)
    heap, tint = [], []
    for k in np.linspace(0.02, 1, 12):
        for v in a:
            lump = 0.006 * math.sin(v * 5 + k * 9) + 0.005 * math.sin(v * 3 - k * 14)
            heap.append((0.108 * k * math.cos(v) * (1 + 0.06 * math.sin(v * 4)), 0.108 * k * math.sin(v), max(0.006, 0.075 * math.exp(-(k * 1.75) ** 2) + 0.008 + lump * min(1, k * 4))))
            tint.append(linear(0x565a5f))
    item.add('dull', heap, s.grid_faces(12, sides, closed=True), tint, 0.45, 60)
    for k in range(26):
        r, v = 0.115 * math.sqrt(item.rng.uniform()), item.rng.uniform(0, math.tau)
        z = 0.075 * math.exp(-(r / 0.108 * 1.75) ** 2) + 0.012
        size = item.rng.uniform(0.003, 0.0065)
        flake = [(size * math.cos(u), size * 0.8 * math.sin(u), h) for h in (0, size * 0.6) for u in np.linspace(0, math.tau, 5, endpoint=False)]
        spin = turn('Y', item.rng.uniform(-40, 40))
        faces = [*s.grid_faces(2, 5, closed=True), (4, 3, 2, 1, 0), (5, 6, 7, 8, 9)]
        item.add('cold' if k % 4 == 0 else 'dull', np.array(flake) @ spin.T + (r * math.cos(v), r * math.sin(v), z), faces, 0x7d9aa6 if k % 4 == 0 else 0x7c8186)
    item.build()


def shimmer_drop():
    """揺らぎが固まった、傾いた雫"""
    item = Item('shimmerDrop', 6)
    rows, sides = 20, 20
    t = np.linspace(0.01, 0.99, rows)
    radius = 0.05 * np.sin(math.pi * t ** 0.62) * (1 - t) ** 0.42 * 1.25 + 0.0006
    height = 0.115 * t
    a = np.linspace(0, math.tau, sides, endpoint=False)
    points = np.array([(r * math.cos(v) + 6 * h * h * 0.35, r * math.sin(v), h) for r, h in zip(radius, height) for v in a])
    # 中で動く煙を、らせんの濃淡で表す
    swirl = np.array([0.5 + 0.5 * math.sin(v * 2 + k * 9 + 2 * math.sin(k * 7)) for k in t for v in a])[:, None]
    color = linear(0x241f38) * (1 - swirl) + linear(0x7d76a2) * swirl
    faces = [*s.grid_faces(rows, sides, closed=True), tuple(reversed(range(sides))), tuple((rows - 1) * sides + k for k in range(sides))]
    item.add('shimmer', points @ turn('Y', 64).T, faces, color, 0.1)
    item.build()


def beast_fang():
    item = Item('beastFang', 9)
    t = np.linspace(0, 1, 20)
    size = 0.165
    path = np.stack([1.7 * t - 0.42 * t ** 3, 0.62 * t ** 1.7, np.full(20, 0.24) - 0.17 * t], 1) * size
    radii = 0.235 * size * (1 - t ** 1.9 * 0.97)
    # 根元ほど黄ばみ、先ほど白い
    shade = np.repeat(np.linspace(0, 1, 20), 15)[:, None]
    item.tube('worn', path, radii, np.array(linear(0x7d6641) * (1 - shade) + linear(0xc4b28e) * shade), 14, uneven=0.25, spots=40)
    root = np.stack([np.linspace(-0.17, 0.2, 7), np.zeros(7), np.full(7, 0.24)], 1) * size
    item.tube('metal', root, np.array([0.19, 0.265, 0.25, 0.268, 0.246, 0.262, 0.238]) * size, 0x7a5830, 14, uneven=0.5, spots=50)
    item.build()


def beast_horn():
    item = Item('beastHorn', 10)
    # build_beast.py の角と同じ曲がり方
    points = np.array([(0.115, -0.83, 1.2), (0.235, -0.8, 1.315), (0.375, -0.86, 1.36), (0.445, -1.02, 1.33), (0.415, -1.19, 1.3), (0.33, -1.31, 1.34)])
    knots, fine = np.linspace(0, 1, 6), np.linspace(0, 1, 44)
    path = np.stack([np.polynomial.Polynomial.fit(knots, points[:, k], 5)(fine) for k in range(3)], 1) - points.mean(0)
    # 弧の描く面を水平に寝かせる
    _, _, axes = np.linalg.svd(path - path.mean(0))
    path = path @ axes.T * 1.35
    radii = 0.078 * 1.35 * (1 - fine ** 1.6 * 0.95) * (1 + 0.07 * np.sin(fine * 88) * (1 - fine))
    # 太い根元も細い先も、地面に着ける
    path[:, 2] = radii + path[:, 2] * 0.25
    path[:, 2] -= (path[:, 2] - radii).min()
    shade = np.repeat(np.clip(fine * 1.3, 0, 1), 19)[:, None]
    item.tube('worn', path, radii, np.array(linear(0x5c4c3c) * (1 - shade) + linear(0x2b231c) * shade), 18, uneven=0.4, spots=26)
    item.tube('metal', path[:11], radii[:11] * np.linspace(1.05, 0.98, 11), 0x7a5830, 18, uneven=0.6, spots=22)
    item.build()


def gold():
    """口の緩んだ小さな革袋と、こぼれた金貨"""
    item = Item('gold', 2)
    bag = [(0.02, 0.0), (0.05, 0.004), (0.062, 0.026), (0.056, 0.052), (0.034, 0.074), (0.021, 0.083), (0.032, 0.098), (0.036, 0.104), (0.02, 0.09)]
    item.lathe('dull', bag, 0x6a4526, turn('X', 16), (-0.045, 0.02, 0.006), 14, uneven=0.35, spots=40)
    item.tube('dull', ring((-0.045, -0.002, 0.086), (0, -0.28, 0.96), 0.023), 0.0035, CORD, 5, capped=False)
    coin = [(0.02, 0), (0.0225, 0.001), (0.0225, 0.0035), (0.02, 0.0045), (0.0165, 0.0036), (0.016, 0.0036)]
    for x, y, z, tilt, spin in ((0.03, -0.02, 0, 0, 0), (0.038, -0.012, 0.0045, 7, 40), (0.068, 0.024, 0, 0, 0), (0.004, -0.066, 0, 0, 0), (0.05, -0.062, 0.004, 16, 200), (0.09, -0.03, 0, 0, 0), (0.024, 0.035, 0.006, 24, 100)):
        item.lathe('metal', coin, 0xc98f2c, turn('Z', spin) @ turn('X', tilt), (x, y, z), 14, uneven=0.25, spots=80)
    item.build()


bpy.ops.wm.read_factory_settings(use_empty=True)
for make in (hound_pelt, hound_tail, silver_clasp, potion, wraith_ash, shimmer_drop, beast_fang, beast_horn, gold, iron_scrap):
    make()
bpy.ops.export_scene.gltf(filepath=output, export_format='GLB', export_animations=False, export_vertex_color='ACTIVE', export_yup=True, export_texcoords=False)
print('built all', os.path.getsize(output) // 1024, 'KB')
