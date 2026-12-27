"""村、野営地、獣のねぐらの構造物を作り、当たり判定と、戸や炉の位置を JSON に書き出す。
使い方: blender -b -P build_structures.py -- 出力glb 当たり判定json 戸と部屋json [作る物の名前...]
家は homes.py、家の外の暮らしの道具は homestead.py、砦の見張り塔は watchtower.py、吊り橋は bridge.py で作る。材質は名前だけを持たせ、画像は描画側で割り当てる。"""
import math
import os
import sys

sys.path.append(os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
import bridge
import common as c
import homes
import homestead
import shapes as s
import watchtower
from carpentry import SUNK, rotation, thatch, wheel
from kit import Kit, bake_shade, noise3, save_parts, save_solids

output, solids, places, *wanted = sys.argv[sys.argv.index('--') + 1:]


# ---- 村 ----

def smithy():
    """正面の開いた鍛冶場。石の炉、金床、道具掛け"""
    k = Kit('smithy', 21)
    w, d, h = 5.6, 4.2, 2.5
    for px in (-w / 2, 0, w / 2):
        k.box('timber', (px, -d / 2, h / 2 - 0.2), (0.22, 0.22, h + 0.4))
        k.box('timber', (px, d / 2, h / 2 + 0.3), (0.22, 0.22, h + 1.4))
        k.box('masonry', (px, -d / 2, 0.02), (0.5, 0.5, 0.4), bevel=0.05, wobble=0.02)
        k.solid_cylinder((px, -d / 2, -0.3), 0.18, h + 0.4)
    k.box('timber', (0, -d / 2, h), (w + 0.4, 0.2, 0.22))
    k.box('timber', (0, d / 2, h + 1.0), (w + 0.4, 0.2, 0.22))
    for px in (-w / 2, w / 2):
        k.beam((px, -d / 2 - 0.3, h + 0.1), (px, d / 2 + 0.3, h + 1.16), 0.16, 0.18)
        k.beam((px * 0.72, -d / 2, h - 0.05), (px, -d / 2, h - 0.75), 0.12, 0.12)
    k.wall('planks', (w / 2, d / 2), (-w / 2, d / 2), h + 1.0, 0.0)
    k.wall('planks', (-w / 2, d / 2), (w / 2, d / 2), h + 1.0, 0.0)
    k.wall('planks', (-w / 2, d / 2), (-w / 2, -d / 2), 1, 0.0, lambda t: h + 1.0 * (1 - t))
    k.wall('planks', (-w / 2, -d / 2), (-w / 2, d / 2), 1, 0.0, lambda t: h + 1.0 * t)
    k.solid_box((0, d / 2, (h + 1) / 2 - 0.3), (w + 0.2, 0.22, h + 1.6))
    k.solid_box((-w / 2, 0, h / 2 - 0.1), (0.22, d, h + 0.8))
    # 片流れの屋根
    columns, rows = 22, 18
    for lift, flip in ((0.3, False), (0.0, True)):
        u, v = np.meshgrid(np.linspace(-w / 2 - 0.55, w / 2 + 0.55, columns), np.linspace(-d / 2 - 0.7, d / 2 + 0.5, rows))
        z = h + 0.24 + (v + d / 2) / d * 1.06 + lift - 0.07 * np.sin((u / w + 0.6) / 1.2 * np.pi)
        grid = np.stack([u, v, z], -1)
        grid[..., 2] += (noise3(grid, 1.1, 4) * 0.05 + noise3(grid, 4.0, 5) * 0.025) * (lift > 0)
        k.surface('thatch', grid, np.stack([u, v], -1) / 2.2, flip)
        if lift:
            top = grid
        else:
            for a, b, flip_edge in ((top[0], grid[0], True), (top[-1], grid[-1], False), (top[:, 0], grid[:, 0], False), (top[:, -1], grid[:, -1], True)):
                n = np.arange(len(a)) * 0.13
                k.surface('thatch', np.stack([a, b]), np.stack([np.stack([n, n * 0], 1), np.stack([n, n * 0 + 0.14], 1)]), flip_edge)
    k.solid_hull([(a, b, z) for a in (-w / 2 - 0.5, w / 2 + 0.5) for b, z in ((-d / 2 - 0.65, h + 0.1), (d / 2 + 0.45, h + 1.2), (-d / 2 - 0.65, h + 0.45), (d / 2 + 0.45, h + 1.6))])
    # 炉
    k.box('masonry', (-1.5, 1.05, 0.35), (1.9, 1.4, 0.95), bevel=0.06, wobble=0.03, step=0.3, grain=2)
    k.box('masonry', (-1.5, 1.62, 2.3), (1.3, 0.7, 3.8), bevel=0.05, wobble=0.03, step=0.35, grain=2)
    k.box('ember', (-1.5, 0.85, 0.83), (1.15, 0.7, 0.06), bevel=0.02, wobble=0.03, step=0.15)
    k.box('masonry', (-1.5, 0.98, 1.95), (1.5, 1.0, 0.24), bevel=0.05, wobble=0.02, grain=2)
    k.solid_box((-1.5, 1.05, 0.35), (1.9, 1.4, 0.95))
    k.solid_box((-1.5, 1.6, 2.2), (1.35, 0.8, 4))
    k.mark('chimney', (-1.5, 1.62, 4.2))
    # 金床
    k.log((0.7, -0.2, -0.15), (0.7, -0.2, 0.55), 0.3, segments=12)
    k.box('iron', (0.7, -0.2, 0.62), (0.34, 0.24, 0.14), bevel=0.03, wobble=0)
    k.box('iron', (0.7, -0.2, 0.74), (0.2, 0.14, 0.14), bevel=0.02, wobble=0)
    k.box('iron', (0.72, -0.2, 0.86), (0.66, 0.22, 0.13), bevel=0.02, wobble=0)
    k.log((0.95, -0.2, 0.87), (1.32, -0.2, 0.9), 0.075, 'iron', 10, point=0.3)
    k.solid_cylinder((0.7, -0.2, -0.2), 0.34, 1.12)
    # 道具掛け
    k.box('timber', (1.4, d / 2 - 0.2, 1.75), (1.9, 0.07, 0.12))
    for i in range(6):
        px = 0.65 + i * 0.3
        k.box('timber', (px, d / 2 - 0.26, 1.42), (0.035, 0.035, 0.62), wobble=0, bevel=0.006)
        k.box('iron', (px, d / 2 - 0.27, 1.12 - (i % 2) * 0.05), (0.16 if i % 3 else 0.06, 0.06, 0.1 if i % 3 else 0.3), bevel=0.012, wobble=0)
    k.box('planks', (1.9, 1.2, 0.72), (1.5, 0.7, 0.07))
    for a, b in ((1.25, 0.92), (2.55, 0.92), (1.25, 1.48), (2.55, 1.48)):
        k.box('timber', (a, b, 0.3), (0.09, 0.09, 0.82))
    k.solid_box((1.9, 1.2, 0.36), (1.5, 0.75, 0.8))
    return k


def well():
    k = Kit('well', 5)
    k.lathe('masonry', [(1.02, -SUNK), (1.0, 0.0), (0.97, 0.5), (0.98, 0.78), (0.92, 0.86), (0.72, 0.87), (0.66, 0.8), (0.66, 0.1)], segments=28, rough=0.05)
    k.lathe('dark', [(0.66, 0.12), (0.01, 0.12)], segments=20)
    for sign in (-1, 1):
        k.box('timber', (sign * 1.02, 0, 1.15), (0.16, 0.2, 2.9))
        k.beam((sign * 1.02, -0.72, 2.02), (sign * 1.02, 0, 2.66), 0.1, 0.12)
        k.beam((sign * 1.02, 0.72, 2.02), (sign * 1.02, 0, 2.66), 0.1, 0.12)
    k.box('timber', (0, 0, 2.6), (2.5, 0.14, 0.14))
    thatch(k, -1.42, 1.42, -0.95, 0.95, 0, 1.96, 2.72, thick=0.2, sag=0.04)
    k.log((-1.12, 0, 1.42), (1.3, 0, 1.42), 0.09, segments=10)
    for i in range(7):
        k.log((-0.2 + i * 0.055, 0, 1.42), (-0.16 + i * 0.055, 0, 1.42), 0.115, 'cloth', 10, rough=0)
    # 縄と桶は、水を汲むと上下するため、描画側で吊す
    k.mark('pulley', (0, 0, 1.33))
    k.solid_cylinder((0, 0, -0.5), 1.02, 1.36)
    for sign in (-1, 1):
        k.solid_box((sign * 1.02, 0, 1.6), (0.2, 0.24, 2))
    k.solid_hull([(a * 1.42, b, z) for a in (-1, 1) for b, z in ((-0.95, 1.95), (0.95, 1.95), (0, 2.95))])
    return k


def stall():
    """日除けの布を張った屋台"""
    k = Kit('stall', 9)
    w, d = 2.7, 1.7
    for a in (-1, 1):
        k.box('timber', (a * w / 2, -d / 2, 1.0), (0.1, 0.1, 2.3))
        k.box('timber', (a * w / 2, d / 2, 1.2), (0.1, 0.1, 2.7))
        k.beam((a * w / 2, -d / 2 - 0.3, 2.05), (a * w / 2, d / 2 + 0.1, 2.5), 0.07, 0.08)
    for y, z in ((-d / 2, 2.12), (d / 2, 2.5)):
        k.box('timber', (0, y, z), (w + 0.3, 0.08, 0.08))
    u, v = np.meshgrid(np.linspace(0, 1, 24), np.linspace(0, 1, 16))
    z = 2.12 + v * 0.45 - 0.13 * np.sin(u * np.pi * 2) ** 2 * (1 - (v * 2 - 1) ** 2) - np.maximum(0, 0.12 - v) * 2.4 + 0.02 * np.sin(u * 37)
    grid = np.stack([(u - 0.5) * (w + 0.35), -d / 2 - 0.42 + v * (d + 0.6), z], -1)
    uv = np.stack([u * (w + 0.35), v * (d + 0.6)], -1) / 1.6
    k.surface('cloth', grid, uv)
    k.surface('cloth', grid - [0, 0, 0.012], uv, True)
    k.box('planks', (0, -d / 2 + 0.25, 0.86), (w, 0.72, 0.06), grain=0)
    k.box('planks', (0, -d / 2 - 0.05, 0.42), (w, 0.05, 0.84), grain=2)
    for a in (-1, 1):
        k.box('planks', (a * (w / 2 - 0.03), -d / 2 + 0.25, 0.42), (0.05, 0.66, 0.84), grain=2)
    k.solid_box((0, -d / 2 + 0.25, 0.4), (w + 0.1, 0.8, 1.0))
    for a in (-1, 1):
        k.solid_cylinder((a * w / 2, d / 2, -0.2), 0.08, 2.7)
    return k



def cart(name='cart', broken=False):
    """二輪の荷車。壊れた方は片輪が外れて傾く"""
    k = Kit(name, 31 + broken)
    w, d, z = 1.3, 2.5, 0.82
    for i in range(6):
        k.box('planks', (-w / 2 + (i + 0.5) * w / 6, 0, z), (w / 6 - 0.012, d, 0.05), grain=1)
    for a in (-1, 1):
        for row in range(2):
            if broken and a > 0 and row:
                continue
            k.box('planks', (a * w / 2, 0, z + 0.16 + row * 0.24), (0.045, d, 0.22), grain=1)
        for y in (-d / 2 + 0.1, 0, d / 2 - 0.1):
            k.box('timber', (a * (w / 2 + 0.04), y, z + 0.24), (0.07, 0.08, 0.62))
        k.beam((a * (w / 2 - 0.1), d / 2, z - 0.08), (a * 0.42, -d / 2 - 1.75, z - 0.2), 0.1, 0.1)
    k.box('planks', (0, d / 2 - 0.02, z + 0.24), (w, 0.045, 0.44), grain=0)
    k.log((-w / 2 - 0.3, 0.15, z - 0.2), (w / 2 + 0.3, 0.15, z - 0.2), 0.055, segments=9)
    wheel(k, (-w / 2 - 0.22, 0.15, z - 0.2), 0.62)
    if not broken:
        wheel(k, (w / 2 + 0.22, 0.15, z - 0.2), 0.62)
    if broken:
        # 外れた車輪の側へ倒し込む
        turn = rotation('Y', 21) @ rotation('X', -4)
        for i, (material, vertices, faces, uvs) in enumerate(k.parts):
            k.parts[i] = (material, (vertices - [w / 2, 0, z]) @ turn.T + [w / 2, 0, 0.36], faces, uvs)
        wheel(k, (w / 2 + 1.1, -0.7, 0.09), 0.62, rotation('Y', 83) @ rotation('X', 20))
        for i in range(5):
            a, x, y = k.rng.uniform(0, 180), k.rng.uniform(0.7, 2.2), k.rng.uniform(-1.6, 1.4)
            k.box('planks', (x, y, 0.05), (0.16, k.rng.uniform(0.5, 1.1), 0.035), rotation('Z', a) @ rotation('X', k.rng.uniform(-6, 6)), grain=1)
        k.solid_box((0, 0, 0.55), (1.6, 2.6, 1.3))
    else:
        k.solid_box((0, 0, 0.7), (1.75, 2.6, 1.4))
    return k


def fence():
    """3m の柵"""
    k = Kit('fence', 13)
    for x in (-1.5, 0, 1.5):
        k.log((x, 0, -0.5), (x + k.rng.uniform(-0.05, 0.05), k.rng.uniform(-0.06, 0.06), 1.15 + k.rng.uniform(-0.08, 0.1)), 0.065, point=0.1)
    for z in (0.42, 0.86):
        k.log((-1.62, 0.07, z + k.rng.uniform(-0.05, 0.05)), (1.62, 0.07, z + k.rng.uniform(-0.05, 0.05)), 0.045, taper=0.8)
    k.solid_box((0, 0, 0.35), (3.1, 0.16, 1.5))
    return k


def palisade(name='palisade', broken=False):
    """先を尖らせた丸太の壁。幅 4m"""
    k = Kit(name, 17 + broken)
    count = 15
    for i in range(count):
        x = -2 + (i + 0.5) * 4 / count
        height = 2.75 + k.rng.uniform(-0.2, 0.22)
        lean = k.rng.uniform(-0.05, 0.05, 2)
        if broken and 4 <= i <= 11:
            if i in (7, 8):
                continue
            height *= k.rng.uniform(0.2, 0.6)
            lean *= 4
        k.log((x, 0, -0.7), (x + lean[0], lean[1], height), 0.145 + k.rng.uniform(-0.015, 0.02), segments=9, point=0.32 if height > 2 else 0.08, taper=0.92, rough=0.09)
    if not broken:
        for z in (0.75, 2.0):
            k.log((-2.05, 0.2, z), (2.05, 0.2, z), 0.07)
        k.solid_box((0, 0, 1.0), (4.0, 0.34, 3.5))
    else:
        k.solid_box((-1.5, 0, 1.0), (1.1, 0.34, 3.5))
        k.solid_box((1.65, 0, 1.0), (0.8, 0.34, 3.5))
        k.solid_box((-0.55, 0, 0.0), (0.9, 0.3, 1.2))
        k.solid_box((0.85, 0, 0.0), (0.8, 0.3, 1.2))
    return k


def gate():
    """村の門。太い柱に屋根を載せ、扉を外へ開いてある。通路の幅は 3.4m"""
    k = Kit('gate_wood', 19)
    for sign in (-1, 1):
        for y in (-0.55, 0.55):
            k.log((sign * 2.0, y, -0.7), (sign * 2.0, y, 3.7), 0.19, segments=11, rough=0.07)
        k.box('timber', (sign * 2.0, 0, 1.0), (0.18, 1.0, 0.18))
        k.beam((sign * 2.0, -0.55, 2.5), (sign * 1.1, -0.55, 3.42), 0.14, 0.15)
        # 開いた扉
        turn = rotation('Z', sign * 72)
        hinge = np.array([sign * 1.8, -0.6, 0])
        for i in range(5):
            k.box('planks', hinge + turn @ np.array([-sign * (0.17 + i * 0.33), -0.05, 1.35]), (0.32, 0.07, 2.5 + (i % 2) * 0.05), turn, grain=2, bevel=0.01)
        for z in (0.55, 2.1):
            k.box('timber', hinge + turn @ np.array([-sign * 0.84, -0.12, z]), (1.62, 0.08, 0.16), turn)
        mid = hinge + turn @ np.array([-sign * 0.84, -0.06, 1.3])
        k.solid_box(mid, (1.7, 0.2, 2.7), math.radians(sign * 72))
        k.solid_box((sign * 2.0, 0, 1.5), (0.42, 1.55, 4.4))
    for y in (-0.55, 0.55):
        k.box('timber', (0, y, 3.55), (5.0, 0.24, 0.28))
    for x in np.arange(-2.2, 2.3, 0.73):
        k.box('timber', (x, 0, 3.74), (0.12, 1.9, 0.12))
    thatch(k, -2.75, 2.75, -1.2, 1.2, 0, 3.72, 4.5, thick=0.24, sag=0.05)
    k.box('timber', (0, -0.62, 3.1), (1.1, 0.06, 0.52))
    k.solid_hull([(a * 2.75, b, z) for a in (-1, 1) for b, z in ((-1.2, 3.65), (1.2, 3.65), (0, 4.8))])
    return k


def dish(k, material, center, radius, depth, turn=None, bite=0.0, segments=36, rows=9, thick=0.05, relief=0.35):
    """反りのある円盤。中心が底、縁が +Z 側。bite は縁が欠け落ちた割合、relief は縁と輪の浮き彫りの高さ (厚みに対する割合)。面の上の点を返す関数を返す"""
    turn = np.eye(3) if turn is None else np.asarray(turn)
    phase = k.rng.uniform(0, 40)
    angle = np.linspace(0, 2 * np.pi, segments + 1)
    around = angle % (2 * np.pi)
    # 欠けた縁は、大きくえぐれた所と細かな割れ口を重ねる
    gap = np.clip(noise3(np.stack([np.sin(around), np.cos(around), np.full_like(around, phase)], 1), 1.1, 4) * 0.9 + 0.35, 0, 1)
    chip = noise3(np.stack([np.sin(around) * 5, np.cos(around) * 5, np.full_like(around, phase)], 1), 1.0, 9) * 0.12
    reach = 1 - bite * np.clip(gap + chip * (gap > 0.05), 0, 1)

    def point(t, a, limit=1.0, inside=False):
        # 欠けは円盤を切り取る。縮めると、輪の浮き彫りがゆがんで途切れる
        q = np.minimum(t, limit)
        lip = relief * thick * ((q > 0.955) + (abs(q - 0.72) < 0.014) + (abs(q - 0.4) < 0.014))
        r = radius * q
        z = depth * q ** 2.3 + (thick + lip if inside else -lip)
        return np.stack([np.sin(a) * r, -np.cos(a) * r, z + 0 * r], -1)

    profile = np.unique(np.concatenate([np.linspace(0, 1, rows), [0.385, 0.4, 0.415, 0.705, 0.72, 0.735, 0.95, 0.96]]))
    shells = [np.stack([point(t, angle, reach, inside) for t in profile]) for inside in (False, True)]
    place = lambda grid: grid @ turn.T + np.asarray(center)
    for shell, flip in zip(shells, (False, True)):
        k.surface(material, place(shell), shell[..., :2] / 1.8 + phase, flip)
    rim = np.stack([shells[0][-1], shells[1][-1]])
    k.surface(material, place(rim), np.stack([np.stack([angle * radius, angle * 0 + e], 1) for e in (0, thick)]) / 1.8)
    return lambda t, a, inside=False: place(point(t, np.asarray(a, float), np.interp(np.asarray(a) % (2 * np.pi), angle, reach), inside))


def goddess_base():
    """村の広場の女神像の台座。像は ruins.glb の statue を上に載せる。高さは data/counties/grauen/buildings.ts の GODDESS と合わせる"""
    k = Kit('goddess_base', 23)
    top = 1.04
    for width, depth, z in ((4.5, 4.7, 0.2), (3.7, 4.0, 0.5)):
        k.box('masonry', (0, -0.05, (z - SUNK) / 2), (width, depth, z + SUNK), bevel=0.05, wobble=0.03, step=0.45, grain=2)
        k.solid_box((0, -0.05, (z - SUNK) / 2), (width, depth, z + SUNK))
    k.box('rock', (0, 0, 0.72), (2.62, 2.74, 0.5), bevel=0.05, wobble=0.02, step=0.45, grain=2)
    k.box('rock', (0, 0, top - 0.07), (2.84, 2.96, 0.14), bevel=0.04, wobble=0.012, step=0.45)
    # 正面に彫られた、読めなくなった碑文の枠
    k.box('rock', (0, -1.37, 0.72), (1.5, 0.05, 0.28), bevel=0.02, wobble=0.004)
    k.solid_box((0, 0, 0.6), (2.84, 2.96, 0.88))
    return k


def haystack():
    k = Kit('haystack', 27)
    k.lathe('thatch', [(1.35, -0.3), (1.5, 0.2), (1.55, 0.7), (1.38, 1.3), (1.02, 1.85), (0.5, 2.25), (0.02, 2.4)], segments=26, rough=0.12)
    k.log((0, 0, 2.0), (0.05, 0.02, 2.85), 0.05)
    k.solid_cylinder((0, 0, -0.3), 1.45, 1.6)
    k.solid_cylinder((0, 0, 1.2), 0.95, 0.9)
    return k


def woodpile():
    k = Kit('woodpile', 29)
    for sign in (-1, 1):
        k.box('timber', (sign * 1.18, 0, 0.45), (0.09, 0.5, 1.4))
    for row in range(6):
        for i in range(13 - row % 2):
            r = 0.082 + k.rng.uniform(-0.016, 0.012)
            x, z = -1.03 + i * 0.172 + (row % 2) * 0.086, 0.09 + row * 0.148
            y = k.rng.uniform(-0.05, 0.05)
            k.log((x, y - 0.3, z), (x, y + 0.3, z + k.rng.uniform(-0.01, 0.01)), r, segments=7, rows=2)
    k.solid_box((0, 0, 0.45), (2.45, 0.66, 1.2))
    return k


def signpost():
    k = Kit('signpost', 33)
    k.log((0, 0, -0.5), (0.05, 0.02, 2.5), 0.075, point=0.12)
    for z, a, side in ((2.12, 12, 1), (1.78, -64, -1), (1.5, 100, 1)):
        turn = rotation('Z', a)
        k.box('planks', turn @ np.array([side * 0.42, -0.08, 0]) + [0.03, 0, z], (0.86, 0.045, 0.22), turn, bevel=0.012, grain=0)
        k.box('planks', turn @ np.array([side * 0.87, -0.08, 0]) + [0.03, 0, z], (0.155, 0.044, 0.155), turn @ rotation('Y', 45), bevel=0.01, grain=0)
    k.solid_cylinder((0, 0, -0.3), 0.12, 2.8)
    return k


# ---- 略奪者の野営地 ----

def tent():
    """皮と麻布を継いだ天幕。入口は正面"""
    k = Kit('tent', 37)
    w, d, h = 3.0, 3.6, 2.35
    for y in (-d / 2, d / 2):
        for sign in (-1, 1):
            k.log((sign * w / 2 * 1.05, y, -0.3), (-sign * 0.22, y * 0.985, h + 0.42), 0.055, point=0.08)
    k.log((0, -d / 2 - 0.35, h), (0, d / 2 + 0.3, h), 0.055)
    for sign in (-1, 1):
        u, v = np.meshgrid(np.linspace(0, 1, 20), np.linspace(0, 1, 16))
        sag = np.sin(u * np.pi) * np.sin(v * np.pi)
        x = sign * (0.03 + (w / 2 + 0.12) * v - 0.16 * sag)
        z = h + 0.06 - (h + 0.04) * v ** 1.03 - 0.1 * sag
        y = (u - 0.5) * (d + 0.3)
        grid = np.stack([x, y, z], -1)
        grid += np.stack([noise3(grid, 1.6, 2), noise3(grid, 1.6, 3), noise3(grid, 1.6, 4)], -1) * 0.03
        uv = np.stack([u * d, v * 2.7], -1) / 1.6
        k.surface('hide', grid, uv, flip=sign > 0)
        k.surface('hide', grid - [sign * 0.02, 0, 0.012], uv, flip=sign < 0)
        for i in range(4):
            a = grid[-1, 2 + i * 5]
            k.log(a + [0, 0, 0.12], a + [sign * 0.42, 0, -0.16], 0.022, segments=5, rows=2)
    # 奥の幕と、左右に開いた入口の幕
    u, v = np.meshgrid(np.linspace(-1, 1, 16), np.linspace(0, 1, 12))
    back = np.stack([u * (w / 2) * (1 - v * 0.97), d / 2 - 0.05 + np.abs(np.sin(u * 5)) * 0.03, v * h], -1)
    k.surface('hide', back, np.stack([u, v * 1.5], -1), True)
    k.surface('hide', back - [0, 0.02, 0], np.stack([u, v * 1.5], -1))
    for sign in (-1, 1):
        u, v = np.meshgrid(np.linspace(0, 1, 8), np.linspace(0, 1, 12))
        x = sign * (w / 2 * (1 - v * 0.97) - u * 0.55 * (1 - v))
        flap = np.stack([x, -d / 2 + 0.05 - 0.12 * np.sin(u * 7) * (1 - v), v * h], -1)
        k.surface('hide', flap, np.stack([u * 0.5, v * 1.5], -1), flip=sign > 0)
        k.surface('hide', flap + [0, 0.02, 0], np.stack([u * 0.5, v * 1.5], -1), flip=sign < 0)
    # 左右の幕と奥の幕を分け、中へ入れるようにする
    for sign in (-1, 1):
        k.solid_hull([(sign * (w / 2 + shift), b * d / 2, 0) for b in (-1, 1) for shift in (-0.05, 0.1)] + [(sign * shift, b * d / 2, h) for b in (-1, 1) for shift in (0.0, 0.12)])
    k.solid_hull([(a * w / 2, y, 0) for a in (-1, 1) for y in (d / 2 - 0.1, d / 2)] + [(0, y, h) for y in (d / 2 - 0.1, d / 2)])
    return k


def lookout():
    """丸太を組んだ見張り台。正面の梯子で上の床へ登れる"""
    k = Kit('lookout', 41)
    h = 4.3
    floor = h + 0.15
    # 雨よけの皮の高さ。立った人の後ろへカメラが引けるだけ、頭上を空ける。u と v は、中央を 0、縁を 1 とする位置
    cover = lambda u, v: h + 3.1 - 0.22 * (u ** 2 + v ** 2) - 0.09 * np.sin(u * 3) * np.sin(v * 3) + v * 0.12
    # 柱は上へ行くほど内へ寄り、皮のすぐ下まで届く
    post = lambda z: 1.45 - 0.35 * (z + 0.6) / (h + 2.35)
    for a in (-1, 1):
        for b in (-1, 1):
            crown = float(cover(a * 0.69, b * 0.69)) - 0.08
            k.log((a * 1.45, b * 1.45, -0.6), (a * post(crown), b * post(crown), crown), 0.13, segments=9, taper=0.8)
            k.solid_cylinder((a * 1.3, b * 1.3, -0.4), 0.18, crown + 0.4)
        for z0, z1 in ((0.3, 2.1), (2.2, 4.0)):
            w0, w1 = 1.45 - z0 * 0.058, 1.45 - z1 * 0.058
            k.log((a * w0, -w0, z0), (a * w1, w1, z1), 0.05)
            k.log((-w0, a * w0, z1), (w1, a * w1, z0), 0.05)
        for z in (2.15, h - 0.1):
            w = 1.45 - z * 0.058 + 0.2
            k.log((a * (w - 0.2), -w, z), (a * (w - 0.2), w, z), 0.075)
            k.log((-w, a * (w - 0.2), z + 0.1), (w, a * (w - 0.2), z + 0.1), 0.075)
    # 手すり。正面は、梯子から上がる所だけを空ける
    rail, gap = h + 0.95, 0.5
    for a, b in (
        ((-1.14, -1.35), (-1.14, 1.35)), ((1.14, -1.35), (1.14, 1.35)), ((-1.35, 1.14), (1.35, 1.14)),
        ((-1.35, -1.14), (-gap, -1.14)), ((gap, -1.14), (1.35, -1.14))
    ):
        k.log((*a, rail), (*b, rail), 0.05)
        k.solid_bar((*a, rail), (*b, rail), 0.05)
    for a in (-gap, gap):
        k.log((a, -1.14, floor - 0.05), (a, -1.14, rail + 0.06), 0.05, segments=8)
    for i in range(9):
        k.box('planks', (-1.42 + (i + 0.5) * 2.84 / 9, 0, h + 0.12), (2.84 / 9 - 0.02, 2.9, 0.06), grain=1)
    k.solid_box((0, 0, floor - 0.1), (2.9, 2.9, 0.2))
    # 梯子。縦木を床より高く伸ばし、上り下りするときの手掛かりにする
    lean, grip, spacing, rungs = 0.73 / 5.4, 0.3, 0.28, 16
    side = lambda x, z: (x, -2.15 + (z + 0.3) * lean, z)
    top, lowest = h + 1.3, floor - 0.05 - spacing * (rungs - 1)
    for a in (-grip, grip):
        k.log(side(a, -0.3), side(a, top), 0.045)
        k.solid_bar(side(a, 0.1), side(a, floor - 0.2), 0.045)
    for i in range(rungs):
        z = lowest + spacing * i
        k.log(side(-grip - 0.07, z), side(grip + 0.07, z), 0.026, segments=6, rows=2)
    k.ladder(side(0, lowest), spacing, rungs, lean, grip, top, (0, -0.8, floor))
    u, v = np.meshgrid(np.linspace(-1, 1, 16), np.linspace(-1, 1, 16))
    grid = np.stack([u * 1.55, v * 1.55, cover(u, v)], -1)
    k.surface('hide', grid, np.stack([u, v], -1))
    k.surface('hide', grid - [0, 0, 0.015], np.stack([u, v], -1), True)
    # 1つの凸包にすると、垂れた四隅の高さまで塞がってしまうので、反りに沿って分ける
    for i in range(0, 15, 5):
        for j in range(0, 15, 5):
            k.solid_hull([p + [0, 0, shift] for p in grid[i:i + 6:5, j:j + 6:5].reshape(-1, 3) for shift in (0, -0.03)])
    return k


def stakes():
    """尖らせた丸太を組んだ障害物"""
    k = Kit('stakes', 43)
    k.log((-1.5, 0, 0.62), (1.5, 0.05, 0.6), 0.09)
    for i in range(7):
        x = -1.3 + i * 0.43
        side = 1 if i % 2 else -1
        k.log((x, side * 0.62, -0.2), (x + k.rng.uniform(-0.08, 0.08), -side * 0.72, 1.42 + k.rng.uniform(-0.1, 0.12)), 0.058, point=0.24, segments=7)
    k.solid_box((0, 0, 0.5), (3.0, 0.9, 1.3))
    return k


def standard():
    """古い軍旗の竿。布は描画側で付ける"""
    k = Kit('standard', 47)
    k.log((0, 0, -0.6), (0.06, 0.03, 4.4), 0.055, segments=8, taper=0.75)
    k.log((-0.66, -0.06, 4.02), (0.72, -0.06, 4.06), 0.032, segments=7)
    k.log((0.06, 0.03, 4.38), (0.062, 0.03, 4.75), 0.04, 'iron', 8, point=0.3)
    k.solid_cylinder((0, 0, -0.3), 0.09, 4.4)
    return k


# ---- 獣のねぐらと道端 ----

def fallen_shield():
    """神々の争いで落ちた大盾。獣に齧られ、傾いて半ば埋まっている"""
    k = Kit('fallen_shield', 61)
    radius, depth = 5.4, 0.95
    # 反りの膨らんだ表を、ねぐらの側へ向ける
    turn = rotation('Z', 7) @ rotation('X', 248) @ rotation('Z', 205)
    center = np.array([0, -0.5, 2.0])
    at = dish(k, 'bronze', center, radius, depth, turn, bite=0.34, segments=96, rows=22, thick=0.17, relief=0.75)
    # 中央の盛り上がりと、それを囲む鋲
    k.lathe('bronze', [(0.01, -0.86), (0.34, -0.82), (0.66, -0.66), (0.86, -0.42), (0.94, -0.2), (1.16, -0.14), (1.2, -0.02), (1.2, 0.1)], center, 40, turn=turn)
    for i in range(20):
        a = i / 20 * 2 * np.pi
        spot = at(0.56, a)
        if spot[2] > 0 and np.linalg.norm(spot - center) > radius * 0.5:
            k.lathe('bronze', [(0.01, -0.17), (0.1, -0.14), (0.16, -0.05), (0.16, 0.06)], spot, 12, turn=turn)
    # 面に沿った当たり判定。地面の下だけの所は省く
    rings = (0.0, 0.42, 0.74, 1.0)
    for t0, t1 in zip(rings, rings[1:]):
        for i in range(14):
            a0, a1 = i / 14 * 2 * np.pi, (i + 1) / 14 * 2 * np.pi
            points = [at(t, a, inside) for t in (t0, t1) for a in (a0, a1) for inside in (False, True)]
            # 欠け落ちて、幅の残っていない所も省く
            width = max(np.linalg.norm(at(t1, a) - at(t0, a)) for a in (a0, a1))
            if max(p[2] for p in points) > 0.05 and width > 0.2:
                k.solid_hull(points)
    k.solid_hull([center + turn @ np.array([math.sin(a) * r, -math.cos(a) * r, z]) for a in np.arange(8) / 8 * 2 * np.pi for r, z in ((1.15, 0), (0.6, -0.72))])
    return k


def bones():
    """大きな肋骨と背骨"""
    k = Kit('bones', 67)
    for i in range(7):
        y = i * 0.62
        size = 1.35 * math.sin((i + 1.6) / 8.4 * math.pi)
        for sign in (-1, 1):
            if (i, sign) in ((2, 1), (5, -1)):
                continue
            wave = k.rng.uniform(-0.12, 0.12)
            path = s.curve([(0, y, 0.24), (sign * size * 0.62, y + 0.05, 0.62 * size + 0.3), (sign * size * 0.98, y + 0.1 + wave, 1.2 * size), (sign * size * 0.7, y + 0.16 + wave, 1.92 * size), (sign * size * 0.22, y + 0.22 + wave, 2.2 * size)], 18)
            k.tube('bone', path, 0.075 * (1 - np.linspace(0, 1, 18) ** 2 * 0.75), 8, flatten=1.5)
        k.lathe('bone', [(0.01, -0.17), (0.13, -0.15), (0.16, 0), (0.13, 0.15), (0.01, 0.17)], (0, y, 0.18), 10, 0.1, rotation('X', 90))
        k.box('bone', (0, y, 0.38), (0.05, 0.1, 0.3), bevel=0.015)
    k.solid_box((0, 1.85, 0.2), (0.5, 4.4, 0.8))
    for i in (1, 3, 4):
        for sign in (-1, 1):
            k.solid_cylinder((sign * 1.15, i * 0.62, -0.2), 0.16, 2.2)
    return k


def debris():
    """小さな骨と、青銅の破片の散らばり"""
    k = Kit('debris', 71)
    for i in range(16):
        a, r = k.rng.uniform(0, 2 * np.pi), 1.7 * math.sqrt(k.rng.uniform(0, 1))
        x, y, b = math.sin(a) * r, math.cos(a) * r, k.rng.uniform(0, 2 * np.pi)
        length = k.rng.uniform(0.2, 0.62)
        if i % 4 == 3:
            vertices, faces, uvs = s.bronze_shard(k.rng, 1.2, 0.7, size=k.rng.uniform(0.25, 0.6))
            k.add('bronze', vertices @ (rotation('Z', math.degrees(b)) @ rotation('X', k.rng.uniform(60, 85))).T + [x, y, 0.05], faces, uvs)
            continue
        e = np.array([math.sin(b) * length / 2, math.cos(b) * length / 2, 0])
        path = np.linspace(np.array([x, y, 0.04]) - e, np.array([x, y, 0.05]) + e, 9)
        k.tube('bone', path, 0.026 * np.interp(np.linspace(0, 1, 9), [0, 0.14, 0.3, 0.7, 0.86, 1], [1.2, 1.9, 1, 1, 1.9, 1.2]) * (1 + length), 7)
    return k


def menhir(name, seed, size, lean):
    k = Kit(name, seed)
    k.rock('rock', (0, 0, 0), size, 0.3, lean, 0.12, 9, 0.62, 10)
    k.solid_hull([(a * size[0] * 0.42 * q + lean[0] * z, b * size[1] * 0.42 * q + lean[1] * z, z) for a in (-1, 1) for b in (-1, 1) for z, q in ((-0.3, 1.05), (size[2] * 0.9, 0.62))])
    return k


def shrine():
    """道端の小さな祠。石を組んだだけの物で、中の女神像は ruins.glb の statue を小さくして置く"""
    k = Kit('shrine', 79)
    for sign in (-1, 1):
        k.rock('rock', (sign * 0.62, 0, 0), (0.42, 0.62, 1.5), sign * 0.4, (-sign * 0.05, 0), 0.08, 8, 0.8, 6)
    k.box('rock', (0, 0, 1.56), (2.0, 0.98, 0.26), rotation('Y', 2.5), bevel=0.07, wobble=0.05, step=0.3)
    k.box('rock', (0, 0.32, 0.6), (1.1, 0.22, 1.7), bevel=0.05, wobble=0.04, step=0.3)
    k.box('rock', (0, -0.1, 0.22), (1.3, 0.8, 0.3), bevel=0.05, wobble=0.04, step=0.3)
    k.box('rock', (0, -0.03, 0.42), (0.6, 0.56, 0.14), bevel=0.025, wobble=0.01)
    k.solid_box((0, 0, 0.7), (1.8, 0.95, 2.0))
    return k


BUILDERS = {
    **homes.BUILDERS, **homestead.BUILDERS, **watchtower.BUILDERS, **bridge.BUILDERS,
    'smithy': smithy, 'well': well, 'stall': stall, 'cart': cart, 'cart_broken': lambda: cart('cart_broken', True),
    'fence': fence, 'palisade': palisade, 'palisade_broken': lambda: palisade('palisade_broken', True), 'gate_wood': gate, 'goddess_base': goddess_base,
    'haystack': haystack, 'woodpile': woodpile, 'signpost': signpost, 'tent': tent, 'lookout': lookout, 'stakes': stakes, 'standard': standard,
    'fallen_shield': fallen_shield, 'bones': bones, 'debris': debris, 'shrine': shrine,
    'menhir_a': lambda: menhir('menhir_a', 73, (1.0, 0.62, 2.7), (0.05, 0.03)), 'menhir_b': lambda: menhir('menhir_b', 74, (0.78, 0.66, 1.9), (-0.12, 0.05)),
    'menhir_c': lambda: menhir('menhir_c', 75, (1.3, 0.7, 3.5), (0.03, -0.06))
}


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    kits, built = [], {}
    for name, builder in BUILDERS.items():
        if wanted and name not in wanted:
            continue
        kit = builder()
        obj = built[name] = kit.build()
        bake_shade(obj, kit, built.get(kit.shell))
        kits.append(kit)
        low, high = c.coordinates(obj.data).min(0), c.coordinates(obj.data).max(0)
        triangles = sum(len(p.vertices) - 2 for p in obj.data.polygons)
        print('built', name, triangles, 'tris', [round(float(v), 2) for v in high - low], {key: len(v) for key, v in kit.solid.items() if v}, flush=True)
    bpy.ops.export_scene.gltf(filepath=output, export_format='GLB', export_animations=False, export_vertex_color='ACTIVE', export_yup=True)
    save_solids(solids, kits)
    save_parts(places, kits)
    print('built all', os.path.getsize(output) // 1024, 'KB')


main()
