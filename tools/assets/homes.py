"""中に入れる家。外側の殻、戸、部屋の家具を別々の部品として作る。
床、壁、屋根は別々の当たり判定にし、戸口と囲炉裏の位置は控えて描画と進行へ渡す"""
import math

import numpy as np

from carpentry import FOOTING, SUNK, door_frame, door_leaf, rotation, thatch, window
from kit import Kit, noise3

# 壁の芯から、部屋の側の面までの距離 (m)
INNER = 0.09
DOOR = (1.14, 2.0)
BARN_DOOR = (1.25, 2.6)
# 家の名前と寸法: 幅、奥行き、壁の高さ、棟までの高さ、乱数の種
SIZES = {
    'house_a': (7.4, 5.2, 2.55, 2.75, 3), 'house_b': (9.4, 6.0, 2.75, 3.2, 4), 'house_c': (5.4, 4.4, 2.5, 2.4, 6),
    'hut': (5.4, 4.4, 2.5, 2.4, 6), 'barn': (10.4, 6.8, 3.0, 3.3, 7)
}


def door_place(name):
    """戸口の中心の x と、柱の間の数"""
    width = SIZES[name][0]
    bays = max(2, round(width / 1.7))
    return (0.0 if name == 'barn' else -width / 2 + (math.floor(bays / 2) + 0.5) * width / bays), bays


def hearth_place(name):
    """炉の中心。奥の壁に寄せる"""
    width, depth = SIZES[name][:2]
    return -width * 0.26, depth / 2 - 0.5


def house(name, siding='plaster', lit=(True, False), loft=False):
    width, depth, wall, rise, seed = SIZES[name]
    barn = name == 'barn'
    k = Kit(name, seed)
    x, y, base = width / 2, depth / 2, FOOTING
    top = base + wall
    for a, b in (((-x, -y), (x, -y)), ((x, -y), (x, y)), ((x, y), (-x, y)), ((-x, y), (-x, -y))):
        along = np.array(b) - a
        length = np.linalg.norm(along)
        middle = (np.array(a) + b) / 2
        horizontal = abs(along[0]) > 0
        k.box('masonry', (*middle, (FOOTING - SUNK) / 2 - 0.004), (length + 0.34, 0.34, FOOTING + SUNK) if horizontal else (0.34, length + 0.34, FOOTING + SUNK), bevel=0.05, wobble=0.035, step=0.4, grain=2)
    door_x, bays = door_place(name)
    door_width, door_height = (BARN_DOOR[0] * 2, BARN_DOOR[1]) if barn else DOOR
    left, right = door_x - door_width / 2, door_x + door_width / 2
    gable = lambda t: wall + rise * (1 - abs(t - 0.5) * 2)

    # 外の面と、部屋の側の面。正面の壁は戸口を空ける
    for inset, order in ((0.0, 1), (INNER, -1)):
        px, py = x - inset, y - inset
        spans = [((-px, -py), (left, -py), wall, base), ((right, -py), (px, -py), wall, base), ((left, -py), (right, -py), wall - door_height, base + door_height), ((px, py), (-px, py), wall, base)]
        for a, b, height, low in spans:
            k.wall(siding, *((a, b) if order > 0 else (b, a)), height, low)
        for a, b in (((px, -py), (px, py)), ((-px, py), (-px, -py))):
            k.wall(siding, *((a, b) if order > 0 else (b, a)), wall, base, gable)
    k.box('masonry', (0, 0, base - 0.06), (width - 0.12, depth - 0.12, 0.12), bevel=0, wobble=0.008, step=0.45)

    # 骨組み。柱、梁、筋交いを壁の面から少し出す
    post = 0.2 if siding == 'plaster' else 0.17
    for sign in (-1, 1):
        sills = [(-x - 0.13, left - 0.1), (right + 0.1, x + 0.13)] if sign < 0 else [(-x - 0.13, x + 0.13)]
        for a, b in sills:
            k.box('timber', ((a + b) / 2, sign * y, base + 0.09), (b - a, post, 0.2))
        k.box('timber', (0, sign * y, top - 0.08), (width + 0.3, post + 0.02, 0.22))
        for i in range(bays + 1):
            px = -x + i * width / bays
            if sign < 0 and left - 0.12 < px < right + 0.12:
                continue
            k.box('timber', (px, sign * y, base + wall / 2), (post, post, wall))
        if siding == 'plaster':
            for i in range(bays):
                a, b = -x + i * width / bays, -x + (i + 1) * width / bays
                blocked = sign < 0 and a < door_x < b
                if not blocked:
                    k.box('timber', ((a + b) / 2, sign * y, base + wall * 0.52), (b - a, post * 0.8, 0.14))
                if i in (0, bays - 1) and not blocked:
                    inner, outer = (b, a) if i == 0 else (a, b)
                    k.beam((outer, sign * y, base + wall * 0.95), (inner, sign * y, base + wall * 0.55), post * 0.75, 0.13, roll=(0, 1, 0))
                    k.beam((outer, sign * y, base + wall * 0.08), (inner, sign * y, base + wall * 0.47), post * 0.75, 0.13, roll=(0, 1, 0))
        k.box('timber', (sign * x, 0, base + 0.09), (post, depth + 0.24, 0.2))
        k.box('timber', (sign * x, 0, top - 0.02), (post + 0.02, depth + 0.24, 0.22))
        rows = max(2, round(depth / 1.7))
        for i in range(1, rows):
            k.box('timber', (sign * x, -y + i * depth / rows, base + wall / 2), (post, post, wall))
        if siding == 'plaster':
            k.box('timber', (sign * x, 0, base + wall * 0.52), (post * 0.8, depth, 0.14))
        k.box('timber', (sign * x, 0, top + rise / 2), (post, post, rise))
        k.box('timber', (sign * x, 0, top + rise * 0.46), (post * 0.9, depth * 0.52, 0.16))
        for side in (-1, 1):
            k.beam((sign * x, side * y * 1.02, top - 0.05), (sign * x, 0, top + rise - 0.06), post, 0.2, roll=(1, 0, 0))
            k.beam((sign * x, side * y * 0.5, top + 0.02), (sign * x, side * 0.05, top + rise * 0.42), post * 0.7, 0.12, roll=(1, 0, 0))
    # 部屋を渡る梁と、棟を支える束
    for i in range(1, bays, 1 if bays < 4 else 2):
        px = -x + i * width / bays
        k.box('timber', (px, 0, top - 0.04), (0.17, depth, 0.2))
        k.box('timber', (px, 0, top + rise * 0.42), (0.13, 0.13, rise * 0.9))

    overhang, pitch = 0.62, rise / y
    eave, ridge = top - overhang * pitch + 0.06, top + rise + 0.06
    thatch(k, -x - 0.62, x + 0.62, -y - overhang, y + overhang, 0, eave, ridge)
    # 茅を受ける垂木。軒下と部屋の中の両方から見える
    for px in np.arange(-x + 0.3, x, 0.75):
        for sign in (-1, 1):
            k.beam((px, sign * 0.05, top + rise - 0.1), (px, sign * (y + overhang - 0.1), top - (overhang - 0.1) * pitch - 0.04), 0.09, 0.11, step=2)
    for sign in (-1, 1):
        for t in (0.3, 0.65):
            k.box('timber', (0, sign * y * (1 - t), top + rise * t - 0.06), (width, 0.07, 0.07), step=2)

    door_frame(k, door_x, -y, door_width, door_height, base)
    for i in range(bays):
        px = -x + (i + 0.5) * width / bays
        if siding != 'plaster' or abs(px - door_x) < 0.4:
            continue
        window(k, px, -y - 0.03, base + wall * 0.7, -1, lit[i % len(lit)], depth=INNER + 0.05)
        if i % 2 == 0:
            window(k, px, y + 0.03, base + wall * 0.7, 1, lit[(i + 1) % len(lit)], open_=False, depth=INNER + 0.05)
    window(k, x + 0.03, 0.0 if loft else -y * 0.42, (top + rise * 0.2) if loft else base + wall * 0.7, -1, lit[0], side=True, depth=INNER + 0.05)
    if not barn:
        cx, cy = hearth_place(name)
        height = top + rise * 0.55 + 0.9
        k.box('masonry', (cx, cy + 0.06, (height + 1.9) / 2), (0.86, 0.74, height - 1.9), bevel=0.05, wobble=0.03, step=0.35, grain=2)
        k.box('masonry', (cx, cy + 0.06, height + 0.04), (1.0, 0.88, 0.16), bevel=0.04, wobble=0.02, grain=2)
        k.box('dark', (cx, cy + 0.06, height + 0.13), (0.5, 0.4, 0.02), bevel=0, wobble=0)
        fireplace(k, cx, cy, base)
        k.mark('chimney', (cx, cy + 0.06, height + 0.1))
        k.mark('hearth', (cx, cy - 0.02, base + 0.17))
        k.solid_box((cx, cy + 0.06, height / 2 + 1), (0.9, 0.78, height - 2))

    # 当たり判定。床、壁、戸口の上、妻、屋根を分ける
    thick = 0.26
    k.solid_box((0, 0, (base - SUNK) / 2), (width + 0.3, depth + 0.3, base + SUNK))
    k.solid_box((0, y, base + wall / 2), (width + thick, thick, wall))
    for sign in (-1, 1):
        k.solid_box((sign * x, 0, base + wall / 2), (thick, depth + thick, wall))
        k.solid_hull([(sign * x + side * thick / 2, *p) for side in (-1, 1) for p in ((-y, top), (y, top), (0, top + rise))])
        ridge_point, eave_point = (0, top + rise), (sign * (y + overhang), top - overhang * pitch)
        k.solid_hull([(end * (x + 0.62), py, pz + lift) for end in (-1, 1) for py, pz in (ridge_point, eave_point) for lift in (0.02, 0.4)])
    for a, b in ((-x, left), (right, x)):
        k.solid_box(((a + b) / 2, -y, base + wall / 2), (b - a, thick, wall))
    k.solid_box((door_x, -y, base + door_height + (wall - door_height) / 2), (door_width, thick, wall - door_height))
    k.room = {'width': round(width - 0.3, 3), 'depth': round(depth - 0.3, 3), 'floor': base, 'height': round(top + rise, 3)}
    if barn:
        k.door('barn_door', (left, -y, base), 0.0, 1, *BARN_DOOR)
        k.door('barn_door', (right, -y, base), 180.0, -1, *BARN_DOOR)
    else:
        k.door('door', (left, -y, base), 0.0, 1, *DOOR)
    # 部屋の内側にあって、外の光が届きにくい面
    k.inside = lambda p: (abs(p[:, 0]) < x - INNER + 0.05) & (abs(p[:, 1]) < y - INNER + 0.05) & (p[:, 2] > base - 0.02) & (p[:, 2] < top + rise * (1 - abs(p[:, 1]) / y) + 0.09)
    return k


def fireplace(k, x, y, base):
    """煙突の下の炉。両脇の袖石、まぐさ、灰と薪"""
    for sign in (-1, 1):
        k.box('masonry', (x + sign * 0.68, y, base + 0.6), (0.36, 0.86, 1.2), bevel=0.05, wobble=0.03, step=0.3, grain=2)
    k.box('masonry', (x, y, base + 1.32), (1.86, 0.92, 0.3), bevel=0.05, wobble=0.03, step=0.35, grain=0)
    k.box('masonry', (x, y + 0.04, base + 1.72), (1.3, 0.8, 0.56), bevel=0.12, wobble=0.03, step=0.3)
    k.box('masonry', (x, y - 0.2, base + 0.06), (1.7, 1.24, 0.13), bevel=0.04, wobble=0.02, step=0.35)
    k.box('dark', (x, y + 0.36, base + 0.66), (1.04, 0.04, 1.1), bevel=0, wobble=0)
    k.box('dark', (x, y + 0.02, base + 1.165), (1.02, 0.8, 0.02), bevel=0, wobble=0)
    k.solid_box((x, y + 0.02, base + 0.9), (1.86, 0.92, 1.8))


def embers(k, x, y, base):
    k.box('ember', (x, y - 0.02, base + 0.14), (0.62, 0.4, 0.04), bevel=0.02, wobble=0.03, step=0.12)
    for a, b, z in (((-0.36, -0.12), (0.3, 0.12), 0.2), ((-0.3, 0.14), (0.34, -0.1), 0.24), ((-0.2, 0.0), (0.28, 0.04), 0.3)):
        k.log((x + a[0], y + a[1], base + z), (x + b[0], y + b[1], base + z + 0.03), 0.05, segments=8, rows=3)
    # 自在鉤と鍋
    k.log((x - 0.55, y - 0.1, base + 1.06), (x + 0.55, y - 0.1, base + 1.06), 0.016, 'iron', 6, rough=0)
    k.log((x + 0.06, y - 0.1, base + 1.06), (x + 0.06, y - 0.1, base + 0.86), 0.009, 'iron', 5, rough=0)
    k.lathe('iron', [(0.02, 0.5), (0.13, 0.52), (0.19, 0.6), (0.2, 0.7), (0.165, 0.79), (0.18, 0.81), (0.15, 0.8), (0.14, 0.72), (0.02, 0.7)], (x + 0.06, y - 0.1, base), 18)


# ---- 家具 ----

def table(k, x, y, width, depth, turn=0.0, height=0.76, base=FOOTING):
    r = rotation('Z', turn)
    at = lambda px, py, pz: r @ np.array([px, py, 0.0]) + [x, y, base + pz]
    count = max(2, round(depth / 0.22))
    for i in range(count):
        k.box('planks', at(0, (i + 0.5) * depth / count - depth / 2, height - 0.03), (width, depth / count - 0.008, 0.055), r, bevel=0.01, grain=0)
    for sx in (-1, 1):
        for sy in (-1, 1):
            k.box('timber', at(sx * (width / 2 - 0.12), sy * (depth / 2 - 0.1), height / 2 - 0.03), (0.08, 0.08, height - 0.06), r)
        k.box('timber', at(sx * (width / 2 - 0.12), 0, 0.2), (0.06, depth - 0.2, 0.07), r)
    k.solid_box((x, y, base + height / 2), (width, depth, height), math.radians(turn))
    return at


def bench(k, x, y, width, turn=0.0, base=FOOTING):
    r = rotation('Z', turn)
    at = lambda px, py, pz: r @ np.array([px, py, 0.0]) + [x, y, base + pz]
    k.box('planks', at(0, 0, 0.43), (width, 0.27, 0.05), r, bevel=0.012, grain=0)
    for sx in (-1, 1):
        k.box('timber', at(sx * (width / 2 - 0.16), 0, 0.2), (0.06, 0.22, 0.41), r)
    k.solid_box((x, y, base + 0.22), (width, 0.28, 0.44), math.radians(turn))


def stool(k, x, y, base=FOOTING):
    k.lathe('timber', [(0.01, 0.42), (0.17, 0.42), (0.175, 0.45), (0.165, 0.475), (0.01, 0.478)], (x, y, base), 14)
    for i in range(3):
        a = i * 2.094 + x
        k.log((x + math.sin(a) * 0.17, y + math.cos(a) * 0.17, base), (x + math.sin(a) * 0.1, y + math.cos(a) * 0.1, base + 0.43), 0.02, segments=6, rows=2)
    k.solid_cylinder((x, y, base), 0.17, 0.47)


def bed(k, x, y, turn=0.0, width=0.95, length=1.95, base=FOOTING, cover='linen'):
    """藁布団の寝台。枕は +Y の側"""
    r = rotation('Z', turn)
    at = lambda px, py, pz: r @ np.array([px, py, 0.0]) + [x, y, base + pz]
    for sx in (-1, 1):
        for sy, tall in ((-1, 0.52), (1, 0.82)):
            k.box('timber', at(sx * width / 2, sy * length / 2, tall / 2), (0.08, 0.08, tall), r)
        k.box('planks', at(sx * width / 2, 0, 0.3), (0.045, length, 0.17), r, grain=1)
    k.box('planks', at(0, length / 2, 0.56), (width, 0.04, 0.36), r, grain=0)
    k.box('planks', at(0, -length / 2, 0.34), (width, 0.04, 0.24), r, grain=0)
    k.box('thatch', at(0, 0, 0.36), (width - 0.05, length - 0.08, 0.16), r, bevel=0.05, wobble=0.03, step=0.16)
    k.box(cover, at(0, -0.24, 0.45), (width + 0.03, length * 0.72, 0.1), r, bevel=0.045, wobble=0.035, step=0.12)
    k.box('linen', at(0, length / 2 - 0.27, 0.5), (width * 0.68, 0.32, 0.13), r, bevel=0.05, wobble=0.025, step=0.1)
    k.solid_box((x, y, base + 0.28), (width + 0.08, length + 0.08, 0.56), math.radians(turn))
    k.spot(k.beds, (x, y, base + 0.47), turn, width)


def chest(k, x, y, turn=0.0, width=0.86, base=FOOTING):
    r = rotation('Z', turn)
    at = lambda px, py, pz: r @ np.array([px, py, 0.0]) + [x, y, base + pz]
    k.box('planks', at(0, 0, 0.24), (width, 0.44, 0.42), r, bevel=0.015, grain=0)
    k.box('planks', at(0, 0, 0.48), (width + 0.04, 0.48, 0.07), r, bevel=0.02, grain=0)
    for sx in (-1, 1):
        k.box('iron', at(sx * width * 0.32, -0.225, 0.26), (0.045, 0.014, 0.44), r, bevel=0.004, wobble=0)
    k.solid_box((x, y, base + 0.26), (width, 0.46, 0.52), math.radians(turn))


def pot(k, x, y, z, size=1.0, material='clay'):
    k.lathe(material, [(0.01, 0.0), (0.07, 0.0), (0.12, 0.08), (0.115, 0.16), (0.07, 0.22), (0.085, 0.245), (0.07, 0.24), (0.055, 0.2), (0.01, 0.17)], (x, y, z), 14, 0.02, np.eye(3) * size)


def bowl(k, x, y, z, size=1.0):
    k.lathe('timber', [(0.01, 0.0), (0.05, 0.0), (0.1, 0.05), (0.09, 0.05), (0.045, 0.012), (0.01, 0.01)], (x, y, z), 14, 0.0, np.eye(3) * size)


def loaf(k, x, y, z):
    k.lathe('bread', [(0.01, 0.0), (0.1, 0.0), (0.125, 0.03), (0.1, 0.075), (0.01, 0.095)], (x, y, z), 12, 0.05, squash=0.75)


def cask(k, x, y, base=FOOTING, height=0.82, radius=0.3, material='planks', open_=False):
    """箍で締めた桶。open_ なら水を張って蓋をしない"""
    profile = [(0.01, 0.0), (radius * 0.84, 0.0), (radius, height * 0.5), (radius * 0.86, height)]
    lid = height - (0.22 if open_ else 0.05)
    k.lathe(material, [*profile, (radius * 0.76, height), (radius * 0.76, lid), (0.01, lid)], (x, y, base), 18, 0.01)
    for t in (0.14, 0.34, 0.66, 0.86):
        r = np.interp(t, [0, 0.5, 1], [0.84, 1, 0.86]) * radius + 0.006
        k.lathe('iron', [(r, height * t - 0.022), (r + 0.006, height * t), (r, height * t + 0.022)], (x, y, base), 18)
    if open_:
        k.lathe('water', [(radius * 0.75, height - 0.09), (0.01, height - 0.09)], (x, y, base), 18)
    k.solid_cylinder((x, y, base), radius, height)


def sack(k, x, y, base=FOOTING, size=1.0, lean=0.0):
    k.lathe('linen', [(0.01, 0.0), (0.2, 0.0), (0.27, 0.12), (0.25, 0.34), (0.16, 0.5), (0.07, 0.56), (0.1, 0.63), (0.01, 0.62)], (x, y, base), 14, 0.09, rotation('X', lean) * size)
    k.solid_cylinder((x, y, base), 0.24 * size, 0.55 * size)


def shelf(k, x, y, turn, width=1.2, base=FOOTING, stocked=True):
    """壁に寄せた棚。正面は -Y"""
    r = rotation('Z', turn)
    at = lambda px, py, pz: r @ np.array([px, py, 0.0]) + [x, y, base + pz]
    for sx in (-1, 1):
        k.box('timber', at(sx * width / 2, 0, 0.8), (0.05, 0.32, 1.6), r)
    for z in (0.3, 0.8, 1.3):
        k.box('planks', at(0, 0, z), (width, 0.32, 0.035), r, grain=0)
    if stocked:
        for i, (px, z, kind) in enumerate(((-0.38, 0.32, 0), (0.05, 0.32, 1), (0.4, 0.32, 0), (-0.42, 0.82, 1), (-0.14, 0.82, 2), (0.14, 0.82, 0), (0.42, 0.82, 1), (-0.3, 1.32, 2), (0.0, 1.32, 2), (0.34, 1.32, 0))):
            place = at(px * width / 1.2, 0.0, z)
            (pot if kind == 0 else (lambda *a: pot(*a, 0.72, 'glaze')) if kind == 1 else bowl)(k, *place)
    k.solid_box((x, y, base + 0.8), (width + 0.06, 0.34, 1.6), math.radians(turn))


def bundles(k, x0, x1, y, z, count):
    """梁から吊るした薬草と穂の束。根元を結び、茎を下へ広げる"""
    for i in range(count):
        x = x0 + (x1 - x0) * (i + 0.5) / count + k.rng.uniform(-0.05, 0.05)
        length = k.rng.uniform(0.3, 0.46)
        material, tip = (('herb', 'flower'), ('herb', None), ('grain', 'grain'))[i % 3]
        k.log((x, y, z), (x, y, z - 0.12), 0.006, 'cloth', 4, rough=0, rows=2)
        k.lathe('cloth', [(0.016, -0.02), (0.026, 0.0), (0.016, 0.02)], (x, y, z - 0.13), 7)
        for j in range(13):
            turn, spread = j * 2.4, 0.1 * math.sqrt((j + 0.5) / 13)
            reach = length * k.rng.uniform(0.75, 1.05)
            low = np.array([x + math.cos(turn) * spread, y + math.sin(turn) * spread, z - 0.1 - reach])
            k.log((x + math.cos(turn) * 0.012, y + math.sin(turn) * 0.012, z - 0.07), low, 0.007, material, 4, taper=2.3, rough=0.3, rows=4)
            if tip:
                k.lathe(tip, [(0.003, -0.055), (0.016, -0.03), (0.018, 0.0), (0.003, 0.03)], low, 5, 0.2)


def broom(k, x, y, lean, base=FOOTING):
    tip = np.array([x + lean[0], y + lean[1], base + 1.35])
    foot = np.array([x, y, base + 0.32])
    k.log(foot, tip, 0.015, segments=6, rows=3)
    k.log(foot + (tip - foot) * 0.08, np.array([x, y, base]) - (tip - foot) * 0.02, 0.05, 'thatch', 8, taper=1.9, rough=0.2)


def rug(k, x, y, width, depth, turn=0.0, base=FOOTING):
    u, v = np.meshgrid(np.linspace(-0.5, 0.5, 14), np.linspace(-0.5, 0.5, 10))
    grid = np.stack([u * width, v * depth, u * 0 + 0.022], -1)
    grid[..., 2] += noise3(grid, 2.4, 5) * 0.012
    k.surface('cloth', grid @ rotation('Z', turn).T + [x, y, base], np.stack([u * width, v * depth], -1) / 1.6)


def candle(k, x, y, z):
    k.lathe('iron', [(0.01, 0.0), (0.06, 0.0), (0.065, 0.02), (0.02, 0.022), (0.02, 0.04)], (x, y, z), 12)
    k.lathe('bone', [(0.016, 0.02), (0.015, 0.13), (0.004, 0.135)], (x, y, z), 8)


# ---- 部屋 ----

def room(name, shell, seed):
    k = Kit(name, seed)
    k.shell = shell
    k.indoor = True
    return k


def family_room():
    """農家の一間。炉端の食卓と、二つの寝台"""
    k = room('house_a_room', 'house_a', 101)
    x, y = 3.6, 2.5
    hx, hy = hearth_place('house_a')
    embers(k, hx, hy, FOOTING)
    at = table(k, -1.95, -0.55, 1.6, 0.74)
    bench(k, -1.95, -1.18, 1.4)
    bench(k, -1.95, 0.08, 1.4)
    loaf(k, *at(-0.3, 0.05, 0.76))
    bowl(k, *at(0.2, -0.12, 0.76))
    bowl(k, *at(0.42, 0.16, 0.76))
    pot(k, *at(-0.62, -0.1, 0.76), 0.8)
    candle(k, *at(0.02, 0.12, 0.76))
    bed(k, x - 0.62, y - 1.06, width=1.15)
    bed(k, x - 1.95, y - 1.06, width=0.82, cover='cloth')
    k.spot(k.seats, (-1.6, 0.08, FOOTING), 0)
    k.spot(k.seats, (-2.3, -1.18, FOOTING), 180)
    chest(k, x - 0.42, -0.35, 90)
    shelf(k, x - 0.2, -1.55, 90, 1.25)
    cask(k, -x + 0.4, y - 0.42, open_=True, height=0.7)
    sack(k, -x + 0.36, -1.5)
    sack(k, -x + 0.42, -2.02, size=0.85)
    broom(k, -x + 0.22, -0.4, (-0.12, 0.1))
    bundles(k, -3.0, -0.6, -0.25, FOOTING + 2.4, 5)
    for i in range(7):
        k.log((-0.62 + (i % 4) * 0.13, y - 0.3, FOOTING + 0.07 + (i // 4) * 0.12), (-0.62 + (i % 4) * 0.13, y - 0.75, FOOTING + 0.07 + (i // 4) * 0.12), 0.06, segments=7, rows=2)
    return k


def small_room():
    """一人か二人で暮らす、小さな家"""
    k = room('house_c_room', 'house_c', 103)
    x, y = 2.6, 2.1
    embers(k, *hearth_place('house_c'), FOOTING)
    at = table(k, -1.8, -0.75, 1.0, 0.66, 90)
    stool(k, -1.12, -0.75)
    stool(k, -1.8, 0.05)
    k.spot(k.seats, (-1.12, -0.75, FOOTING), -90)
    k.spot(k.seats, (-1.8, 0.05, FOOTING), 0)
    loaf(k, *at(0.2, 0.05, 0.76))
    bowl(k, *at(-0.12, -0.08, 0.76))
    candle(k, *at(-0.34, 0.14, 0.76))
    bed(k, x - 0.55, y - 1.05, width=0.92, cover='cloth')
    chest(k, x - 0.36, -0.62, 90)
    shelf(k, x - 0.62, -y + 0.24, 180, 0.95)
    cask(k, -x + 0.36, y - 0.38, height=0.62, radius=0.26, open_=True)
    sack(k, 0.35, y - 0.3, size=0.9)
    bundles(k, -1.0, 0.6, 0.1, FOOTING + 2.15, 3)
    broom(k, x - 0.2, 0.0, (0.1, -0.08))
    rug(k, 0.35, -0.15, 1.3, 0.85, 4)
    return k


def great_room():
    """村で最も大きな家。機と、祭りの日に人の集まる長い食卓"""
    k = room('house_b_room', 'house_b', 107)
    x, y = 4.6, 2.9
    embers(k, *hearth_place('house_b'), FOOTING)
    at = table(k, -2.3, -0.55, 2.5, 0.84)
    bench(k, -2.3, -1.24, 2.3)
    bench(k, -2.3, 0.14, 2.3)
    for px, py, turn in ((-1.7, 0.14, 0), (-2.6, -1.24, 180), (-2.9, 0.14, 0)):
        k.spot(k.seats, (px, py, FOOTING), turn)
    for px in (-0.9, -0.3, 0.45, 0.95):
        bowl(k, *at(px, 0.2 * (-1) ** round(px * 10), 0.76))
    loaf(k, *at(0.1, 0.0, 0.76))
    loaf(k, *at(-0.62, 0.06, 0.76))
    pot(k, *at(0.72, -0.05, 0.76))
    candle(k, *at(-0.05, 0.22, 0.76))
    bed(k, x - 0.62, y - 1.06, width=1.15)
    bed(k, x - 2.05, y - 1.06, width=1.0, cover='cloth')
    chest(k, x - 0.62, 0.15)
    # 竪機。織りかけの布が下がる
    lx, ly = x - 0.45, -1.55
    for sign in (-1, 1):
        k.log((lx, ly + sign * 0.7, FOOTING), (lx + 0.12, ly + sign * 0.66, FOOTING + 1.75), 0.045, segments=7)
    k.log((lx + 0.1, ly - 0.8, FOOTING + 1.66), (lx + 0.1, ly + 0.8, FOOTING + 1.66), 0.05, segments=8)
    k.log((lx + 0.02, ly - 0.72, FOOTING + 0.62), (lx + 0.02, ly + 0.72, FOOTING + 0.62), 0.03, segments=7)
    k.box('linen', (lx + 0.07, ly, FOOTING + 1.33), (0.012, 1.1, 0.58), rotation('Y', 4), bevel=0, wobble=0.006, step=0.2)
    for i in range(23):
        py = ly - 0.55 + i * 0.05
        k.log((lx + 0.055, py, FOOTING + 1.05), (lx + 0.0, py, FOOTING + 0.3), 0.005, 'linen', 3, rough=0, rows=2)
        if i % 2 == 0:
            k.lathe('clay', [(0.012, -0.05), (0.04, -0.03), (0.04, 0.03), (0.012, 0.05)], (lx, py, FOOTING + 0.26), 8)
    k.solid_box((lx + 0.05, ly, FOOTING + 0.85), (0.3, 1.6, 1.7))
    stool(k, lx - 0.7, ly)
    shelf(k, -x + 0.2, -1.75, -90, 1.4)
    cask(k, -x + 0.42, y - 0.45)
    cask(k, -x + 0.42, y - 1.12, height=0.66, open_=True)
    sack(k, -0.5, y - 0.32)
    sack(k, 0.02, y - 0.36, size=0.86)
    bundles(k, -3.8, -1.0, -0.2, FOOTING + 2.6, 6)
    rug(k, 1.9, -0.3, 1.9, 1.2, -3)
    return k


def inn_room():
    """荷宿の広間。長い食卓、酒樽の並ぶ台、荷運びの寝台"""
    k = room('inn_room', 'house_b', 109)
    x, y = 4.6, 2.9
    embers(k, *hearth_place('house_b'), FOOTING)
    at = table(k, -2.3, -0.75, 2.6, 0.84)
    bench(k, -2.3, -1.44, 2.4)
    bench(k, -2.3, -0.06, 2.4)
    for px, py, turn in ((-1.5, -0.06, 0), (-2.3, -1.44, 180), (-3.0, -0.06, 0)):
        k.spot(k.seats, (px, py, FOOTING), turn)
    for px, py in ((-1.0, 0.2), (-0.5, -0.22), (0.1, 0.22), (0.62, -0.2), (1.05, 0.2)):
        bowl(k, *at(px, py, 0.76))
    for px in (-0.75, 0.4):
        loaf(k, *at(px, 0.02, 0.76))
    pot(k, *at(-0.15, -0.05, 0.76), 1.1)
    candle(k, *at(0.85, 0.02, 0.76))
    # 寝台を並べ、板で仕切る
    for i, px in enumerate((x - 0.55, x - 1.75, x - 2.95)):
        bed(k, px, y - 1.04, width=0.84, cover='cloth' if i % 2 else 'linen')
        if i:
            k.box('planks', (px + 0.6, y - 0.85, FOOTING + 0.75), (0.04, 1.7, 1.5), grain=2, bevel=0.01)
            k.solid_box((px + 0.6, y - 0.85, FOOTING + 0.75), (0.06, 1.7, 1.5))
    # 酒樽を載せた台
    k.box('planks', (x - 0.42, -1.35, FOOTING + 0.62), (0.62, 1.9, 0.06), grain=1)
    for py in (-2.15, -0.55):
        k.box('timber', (x - 0.42, py, FOOTING + 0.3), (0.56, 0.08, 0.6))
    for py in (-1.95, -1.35, -0.75):
        k.lathe('planks', [(0.01, -0.32), (0.21, -0.32), (0.25, 0), (0.21, 0.32), (0.01, 0.32)], (x - 0.4, py, FOOTING + 0.9), 16, 0.01, rotation('Y', 90))
        for t in (-0.2, 0.2):
            k.lathe('iron', [(0.24, t - 0.02), (0.246, t), (0.24, t + 0.02)], (x - 0.4, py, FOOTING + 0.9), 16, 0, rotation('Y', 90))
    k.solid_box((x - 0.42, -1.35, FOOTING + 0.6), (0.66, 2.0, 1.2))
    shelf(k, -x + 0.2, -1.6, -90, 1.6)
    cask(k, -x + 0.42, y - 0.45, open_=True)
    sack(k, -x + 0.36, 0.7)
    sack(k, -x + 0.4, 1.2, size=0.9)
    chest(k, 0.15, y - 0.32)
    bundles(k, -3.8, -1.0, -0.4, FOOTING + 2.6, 6)
    return k


def hut_room():
    """捨てられた狩人の小屋。火は絶え、寝台は崩れている"""
    k = room('hut_room', 'hut', 113)
    x, y = 2.6, 2.1
    hx, hy = hearth_place('hut')
    k.box('soil', (hx, hy - 0.05, FOOTING + 0.14), (0.7, 0.5, 0.05), bevel=0.02, wobble=0.03, step=0.12)
    table(k, -1.75, -0.8, 1.0, 0.66, 78)
    k.box('planks', (-0.7, -0.35, FOOTING + 0.04), (0.9, 0.2, 0.05), rotation('Z', 35), grain=0)
    k.box('planks', (x - 0.5, y - 1.1, FOOTING + 0.16), (0.9, 1.8, 0.05), rotation('Y', 13), grain=1)
    k.box('thatch', (x - 0.6, y - 1.2, FOOTING + 0.18), (0.85, 1.5, 0.14), rotation('Y', 11), bevel=0.05, wobble=0.06, step=0.14)
    k.box('timber', (x - 0.1, y - 1.1, FOOTING + 0.3), (0.07, 1.8, 0.2))
    k.solid_box((x - 0.5, y - 1.1, FOOTING + 0.2), (0.95, 1.85, 0.4))
    shelf(k, x - 0.62, -y + 0.24, 180, 0.95, stocked=False)
    pot(k, x - 0.8, -y + 0.24, FOOTING + 0.82)
    cask(k, -x + 0.36, y - 0.38, height=0.62, radius=0.26)
    # 壁に残された弓の材と、干からびた皮
    for i in range(3):
        k.log((x - 0.14, -0.55 + i * 0.12, FOOTING), (x - 0.05, -0.5 + i * 0.12, FOOTING + 1.5), 0.014, segments=5, rows=3)
    k.box('hide', (-x + 0.04, 0.3, FOOTING + 1.35), (0.02, 0.9, 0.75), bevel=0, wobble=0.04, step=0.15)
    return k


def barn_room():
    """納屋の中。家畜の仕切り、藁の山、麦袋、鋤や熊手"""
    k = room('barn_room', 'barn', 127)
    x, y = 5.1, 3.3
    for i, px in enumerate((-x + 1.9, -x + 3.8)):
        for z in (0.45, 0.85, 1.2):
            k.box('planks', (px, y - 1.15, FOOTING + z), (0.05, 2.2, 0.16), grain=1)
        k.box('timber', (px, y - 2.25, FOOTING + 0.75), (0.13, 0.13, 1.5))
        k.solid_box((px, y - 1.15, FOOTING + 0.7), (0.12, 2.3, 1.4))
    for i in range(2):
        cx = -x + 0.95 + i * 1.9
        for sign in (-1, 1):
            k.box('planks', (cx, y - 0.32 + sign * 0.2, FOOTING + 0.62), (1.6, 0.05, 0.3), rotation('X', sign * -14), grain=0)
        k.box('planks', (cx, y - 0.32, FOOTING + 0.48), (1.6, 0.36, 0.04), grain=0)
        k.box('thatch', (cx, y - 0.32, FOOTING + 0.68), (1.45, 0.34, 0.14), bevel=0.05, wobble=0.05, step=0.12)
        k.solid_box((cx, y - 0.32, FOOTING + 0.4), (1.65, 0.55, 0.8))
    k.lathe('thatch', [(1.7, 0.0), (1.62, 0.5), (1.25, 1.1), (0.7, 1.5), (0.02, 1.65)], (x - 1.75, y - 1.5, FOOTING), 24, 0.16)
    k.solid_cylinder((x - 1.75, y - 1.5, FOOTING), 1.5, 1.0)
    litter(k, 24, lambda a, r: (math.sin(a) * r * 4.4, math.cos(a) * r * 2.6 - 0.3), FOOTING)
    for px, py, size in ((x - 0.45, -2.2, 1.1), (x - 1.0, -2.45, 1.0), (x - 0.5, -1.65, 1.05), (x - 1.05, -1.9, 0.95)):
        sack(k, px, py, size=size)
    cask(k, -x + 0.5, -2.5)
    cask(k, -x + 0.5, -1.82, height=0.7, open_=True)
    # 壁に立てかけた道具
    for i, head in enumerate(('hoe', 'fork', 'rake', 'scythe')):
        tool(k, (-x + 1.0 + i * 0.32, -y + 0.34, FOOTING), (0.0, -0.22, 1.55), head)
    # 屋根裏へ掛けた梯子
    ladder(k, (1.0, y - 0.9, FOOTING), (1.0, y - 0.12, FOOTING + 2.9))
    return k


def litter(k, count, place, z=0.0):
    """床に敷いた藁。薄い山の上と周りに、茎を1本ずつ散らす。place(角度, 0 から 1 の距離) が置く位置を返す"""
    for _ in range(count):
        x, y = place(k.rng.uniform(0, 6.28), math.sqrt(k.rng.uniform(0, 1)))
        r = k.rng.uniform(0.35, 0.75)
        k.lathe('straw', [(r * 0.5, -0.01), (r * 0.36, 0.012), (r * 0.16, 0.022), (0.01, 0.024)], (x, y, z), 13, 0.45, squash=k.rng.uniform(0.5, 0.95))
        for _ in range(int(150 * r)):
            turn, away, along = k.rng.uniform(0, 6.28), r * 1.15 * math.sqrt(k.rng.uniform(0, 1)), k.rng.uniform(0, 3.14)
            half = np.array([math.cos(along), math.sin(along), k.rng.uniform(-0.05, 0.05)]) * k.rng.uniform(0.07, 0.17)
            side = np.array([-math.sin(along), math.cos(along), 0]) * 0.0065
            middle = np.array([x + math.cos(turn) * away, y + math.sin(turn) * away, z + 0.03 * max(0.2, 1 - away / r) + k.rng.uniform(0.004, 0.014)])
            k.add('straw', [middle - half - side, middle + half - side, middle + half + side, middle - half + side], [(0, 1, 2, 3)], np.zeros((4, 2)))


def ladder(k, foot, top, width=0.42):
    foot, top = np.asarray(foot, float), np.asarray(top, float)
    for sign in (-1, 1):
        k.log(foot + [sign * width / 2, 0, 0], top + [sign * width / 2, 0, 0], 0.03, segments=6)
    for t in np.arange(0.09, 0.96, 0.105):
        p = foot + (top - foot) * t
        k.log(p - [width / 2 + 0.03, 0, 0], p + [width / 2 + 0.03, 0, 0], 0.017, segments=5, rows=2)


def tool(k, foot, lean, head):
    """柄の先が下、頭が上になるよう立てかけた農具"""
    foot = np.asarray(foot, float)
    tip = foot + lean
    k.log(foot, tip, 0.018, segments=6, rows=4)
    if head == 'hoe':
        k.box('iron', tip + [0.0, 0.1, -0.03], (0.17, 0.2, 0.014), rotation('X', -20), bevel=0.004, wobble=0)
    elif head == 'scythe':
        curve = np.stack([np.linspace(0, 0.72, 9), 0.02 + 0 * np.linspace(0, 1, 9), 0.03 - 0.2 * np.linspace(0, 1, 9) ** 2], 1)
        k.tube('iron', tip + curve, 0.032 * (1 - np.linspace(0, 1, 9) * 0.85), 5, up=(0, 1, 0), flatten=0.25)
    else:
        teeth = 3 if head == 'fork' else 7
        half = 0.13 if head == 'fork' else 0.28
        k.box('timber', tip, (half * 2 + 0.06, 0.035, 0.035), wobble=0)
        for i in range(teeth):
            px = -half + i * 2 * half / (teeth - 1)
            end = (px, 0.0, 0.3) if head == 'fork' else (px, 0.1, -0.03)
            k.log(tip + [px, 0, 0], tip + end, 0.009, 'iron' if head == 'fork' else 'timber', 5, rough=0, rows=2)


def leaf(name, size):
    k = Kit(name, 131)
    door_leaf(k, *size)
    return k


BUILDERS = {
    'house_a': lambda: house('house_a'), 'house_b': lambda: house('house_b', lit=(False, True, True), loft=True),
    'house_c': lambda: house('house_c', lit=(True,)), 'hut': lambda: house('hut', lit=(False,)),
    'barn': lambda: house('barn', 'planks', lit=(False,), loft=True),
    'door': lambda: leaf('door', DOOR), 'barn_door': lambda: leaf('barn_door', BARN_DOOR),
    'house_a_room': family_room, 'house_b_room': great_room, 'house_c_room': small_room, 'inn_room': inn_room, 'hut_room': hut_room, 'barn_room': barn_room
}
