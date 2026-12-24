"""村、祭壇、野営地、獣のねぐらの構造物を作り、当たり判定を JSON に書き出す。
使い方: blender -b -P build_structures.py -- 出力glb 当たり判定json [作る物の名前...]
材質は名前だけを持たせ、画像は描画側で割り当てる。"""
import math
import os
import sys

sys.path.append(os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
from mathutils import Matrix
import common as c
import shapes as s
from kit import Kit, bake_shade, noise3, save_solids

output, solids, *wanted = sys.argv[sys.argv.index('--') + 1:]
FOOTING = 0.42
# 斜面に置いても隙間が出ないよう、土台を地面へ埋める深さ
SUNK = 0.7


def rotation(axis, degrees):
    return np.array(Matrix.Rotation(math.radians(degrees), 3, axis))


# ---- 家 ----

def thatch(k, x0, x1, y0, y1, ridge_y, eave_z, ridge_z, thick=0.34, sag=0.12):
    """茅葺きの屋根。棟は x に沿う。上面はたわみ、軒先は不揃いに垂れる"""
    length = x1 - x0
    columns = int(length / 0.3) + 2
    u = np.linspace(0, 1, columns)
    droop = -sag * np.sin(u * np.pi)
    for edge, sign in ((y0, -1), (y1, 1)):
        run = abs(edge - ridge_y)
        slope = math.hypot(run, ridge_z - eave_z)
        rows = int(slope / 0.3) + 3
        v = np.linspace(0, 1, rows)
        out = np.array([0, sign * (ridge_z - eave_z) / slope, run / slope])

        def layer(lift, ragged):
            grid = np.zeros((rows, columns, 3))
            for j, t in enumerate(v):
                grid[j, :, 0] = x0 + u * length
                grid[j, :, 1] = ridge_y + sign * run * t
                grid[j, :, 2] = ridge_z + (eave_z - ridge_z) * t + droop * (1 - t * 0.4)
            bumps = noise3(grid, 1.1, 3) * 0.05 + noise3(grid, 4.5, 8) * 0.025
            grid += out * (lift + bumps * (lift > 0))[..., None]
            fringe = (noise3(np.stack([u * length * 3, u * 0, u * 0 + sign], 1), 1.0, 5) * 0.07 + noise3(np.stack([u * length * 9, u * 0, u * 0 + sign], 1), 1.0, 6) * 0.04) * ragged
            grid[-1, :, 1] += sign * fringe
            grid[-1, :, 2] -= fringe * 0.6
            return grid

        swell = np.interp(v, [0, 0.08, 0.85, 1], [1.12, 1, 1, 0.82])[:, None] * np.interp(u, [0, 0.03, 0.97, 1], [0.86, 1, 1, 0.86])[None]
        top, under = layer(thick * swell, 1), layer(np.zeros((rows, columns)), 0.5)
        uv = np.stack(np.broadcast_arrays(u[None] * length, (1 - v[:, None]) * slope), -1) / 2.2
        k.surface('thatch', top, uv, flip=sign < 0)
        k.surface('thatch', under, uv + 0.37, flip=sign > 0)
        # 軒先と妻側の小口
        rim = np.stack([top[-1], under[-1]])
        k.surface('thatch', rim, np.stack([np.stack([u * length, u * 0], 1), np.stack([u * length, u * 0 + thick], 1)]) / 2.2, flip=sign < 0)
        for i, flip in ((0, sign > 0), (columns - 1, sign < 0)):
            side = np.stack([top[:, i], under[:, i]])
            k.surface('thatch', side, np.stack([np.stack([v * slope, v * 0], 1), np.stack([v * slope, v * 0 + thick], 1)]) / 2.2, flip=flip)
    # 棟を押さえる茅の束と、組んだ木
    for i in range(3):
        a, b = x0 - 0.02 + length * i / 3, x0 + 0.02 + length * (i + 1) / 3
        z = ridge_z + thick * 1.02 - sag * math.sin((i + 0.5) / 3 * math.pi)
        k.log((a, ridge_y, z + (sag * 0.25 if i != 1 else 0)), (b, ridge_y, z + (sag * 0.25 if i != 1 else 0)), 0.17, 'thatch', 12, rough=0.12)
    for x in np.arange(x0 + 0.5, x1 - 0.3, 1.15):
        z = ridge_z + thick + 0.1 - sag * math.sin((x - x0) / length * math.pi)
        for sign in (-1, 1):
            k.beam((x + k.rng.uniform(-0.04, 0.04), ridge_y - sign * 0.16, z + 0.2), (x, ridge_y + sign * 0.5, z - 0.34), 0.07, 0.06)


def door(k, x, y, width, height, base, facing=-1, double=False):
    """板戸。facing は -1 が正面、1 が裏"""
    f = facing
    leafs = 2 if double else 1
    for i in range(leafs):
        w = width / leafs
        at = x + (i - (leafs - 1) / 2) * w
        k.box('planks', (at, y + f * 0.05, base + height / 2), (w - 0.02, 0.07, height), bevel=0.008, wobble=0.003, grain=2)
        for z in (0.24, 0.78):
            k.box('iron', (at, y + f * 0.095, base + height * z), (w * 0.86, 0.02, 0.055), bevel=0.004, wobble=0)
        k.box('iron', (at + (w * 0.34 if i == 0 else -w * 0.34), y + f * 0.11, base + height * 0.48), (0.035, 0.05, 0.16), bevel=0.01, wobble=0)
    for sign in (-1, 1):
        k.box('timber', (x + sign * (width / 2 + 0.08), y + f * 0.05, base + height / 2), (0.17, 0.2, height + 0.04))
    k.box('timber', (x, y + f * 0.06, base + height + 0.1), (width + 0.5, 0.22, 0.2))
    k.box('masonry', (x, y + f * 0.42, base - 0.24), (width + 0.5, 0.62, 0.34), bevel=0.05, wobble=0.02)


def window(k, x, y, z, facing, lit, open_=True, width=0.62, height=0.72, side=False):
    """小窓。side なら x 方向を向いた壁に付ける"""
    f = facing
    start = len(k.parts)
    k.box('glow' if lit else 'dark', (0, f * 0.02, 0), (width, 0.02, height), bevel=0, wobble=0, step=9)
    for sign in (-1, 1):
        k.box('timber', (sign * (width / 2 + 0.05), f * 0.05, 0), (0.1, 0.13, height + 0.2), wobble=0.003)
        k.box('timber', (0, f * 0.05, sign * (height / 2 + 0.05)), (width + 0.3, 0.14, 0.1), wobble=0.003)
    k.box('timber', (0, f * 0.05, 0), (0.045, 0.06, height), wobble=0)
    k.box('timber', (0, f * 0.05, 0.02), (width, 0.05, 0.045), wobble=0)
    for sign in (-1, 1):
        if open_:
            turn = rotation('Z', sign * f * -18)
            k.box('planks', (sign * (width / 2 + 0.1 + width * 0.24), f * 0.13, 0), (width * 0.5, 0.035, height + 0.06), turn, bevel=0.006, wobble=0.003, grain=2)
    turn = rotation('Z', 90) if side else np.eye(3)
    for i in range(start, len(k.parts)):
        material, vertices, faces, uvs = k.parts[i]
        k.parts[i] = (material, vertices @ turn.T + [x, y, z], faces, uvs)


def house(name, width, depth, wall, rise, seed, siding='plaster', big_door=False, chimney=True, lit=(True, False), loft=False):
    k = Kit(name, seed)
    x, y, base = width / 2, depth / 2, FOOTING
    top = base + wall
    for a, b in (((-x, -y), (x, -y)), ((x, -y), (x, y)), ((x, y), (-x, y)), ((-x, y), (-x, -y))):
        along = np.array(b) - a
        length = np.linalg.norm(along)
        middle = (np.array(a) + b) / 2
        horizontal = abs(along[0]) > 0
        k.box('masonry', (*middle, (FOOTING - SUNK) / 2), (length + 0.34, 0.34, FOOTING + SUNK) if horizontal else (0.34, length + 0.34, FOOTING + SUNK), bevel=0.05, wobble=0.035, step=0.4, grain=2)
    gable = lambda t: wall + rise * (1 - abs(t - 0.5) * 2)
    k.wall(siding, (-x, -y), (x, -y), wall, base)
    k.wall(siding, (x, y), (-x, y), wall, base)
    k.wall(siding, (x, -y), (x, y), wall, base, gable)
    k.wall(siding, (-x, y), (-x, -y), wall, base, gable)

    # 骨組み。柱、梁、筋交いを壁の面から少し出す
    post = 0.2 if siding == 'plaster' else 0.17
    bays = max(2, round(width / 1.7))
    door_x = 0.0 if big_door else (-x + (math.floor(bays / 2) + 0.5) * width / bays)
    for sign in (-1, 1):
        k.box('timber', (0, sign * y, base + 0.09), (width + 0.26, post, 0.2))
        k.box('timber', (0, sign * y, top - 0.08), (width + 0.3, post + 0.02, 0.22))
        for i in range(bays + 1):
            px = -x + i * width / bays
            if big_door and sign < 0 and abs(px) < 1.5:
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

    overhang, pitch = 0.62, rise / y
    thatch(k, -x - 0.62, x + 0.62, -y - overhang, y + overhang, 0, top - overhang * pitch + 0.06, top + rise + 0.06)
    # 軒下に見える垂木
    for px in np.arange(-x + 0.3, x, 0.75):
        for sign in (-1, 1):
            k.beam((px, sign * (y - 0.5), top + 0.5 * pitch - 0.04), (px, sign * (y + overhang - 0.1), top - (overhang - 0.1) * pitch - 0.04), 0.09, 0.11, step=2)

    if big_door:
        door(k, 0, -y, 2.5, min(2.6, wall - 0.25), base, double=True)
    else:
        door(k, door_x, -y, 1.02, min(2.0, wall - 0.3), base)
    for i in range(bays):
        px = -x + (i + 0.5) * width / bays
        if siding != 'plaster' or abs(px - door_x) < 0.4:
            continue
        window(k, px, -y - 0.03, base + wall * 0.7, -1, lit[i % len(lit)])
        if i % 2 == 0:
            window(k, px, y + 0.03, base + wall * 0.7, 1, lit[(i + 1) % len(lit)], open_=False)
    window(k, x + 0.03, 0.0 if loft else -y * 0.42, (top + rise * 0.2) if loft else base + wall * 0.7, -1, lit[0], side=True)
    if chimney:
        cx = -x * 0.52
        height = top + rise + 0.95
        k.box('masonry', (cx, y * 0.42, height / 2 + 1), (0.86, 0.74, height - 2), bevel=0.05, wobble=0.03, step=0.35, grain=2)
        k.box('masonry', (cx, y * 0.42, height + 0.04), (1.0, 0.88, 0.16), bevel=0.04, wobble=0.02, grain=2)
        k.box('dark', (cx, y * 0.42, height + 0.13), (0.5, 0.4, 0.02), bevel=0, wobble=0)

    k.solid_box((0, 0, (top - SUNK) / 2), (width + 0.3, depth + 0.3, top + SUNK))
    ex, ey, low = x + 0.62, y + overhang, top - overhang * pitch
    k.solid_hull([(a * ex, b * ey, low) for a in (-1, 1) for b in (-1, 1)] + [(a * ex, b * 0.12, top + rise + 0.42) for a in (-1, 1) for b in (-1, 1)])
    return k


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
    k.log((0, 0, 1.32), (0.01, 0, 0.98), 0.016, 'cloth', 6, rough=0)
    k.lathe('planks', [(0.01, 0.62), (0.15, 0.62), (0.185, 0.98), (0.165, 0.98), (0.14, 0.7)], segments=14)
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


def wheel(k, center, radius, turn=None):
    turn = np.eye(3) if turn is None else np.asarray(turn)
    start = len(k.parts)
    angle = np.linspace(0, 2 * np.pi, 25)
    k.tube('timber', np.stack([angle * 0, np.sin(angle) * radius, np.cos(angle) * radius], 1), 0.05, 7, up=(1, 0, 0), flatten=1.15)
    k.tube('iron', np.stack([angle * 0, np.sin(angle) * (radius + 0.045), np.cos(angle) * (radius + 0.045)], 1), 0.02, 5, up=(1, 0, 0), flatten=2.0)
    for i in range(10):
        a = i / 10 * 2 * np.pi
        k.log((0, 0, 0), (0, np.sin(a) * radius, np.cos(a) * radius), 0.028, segments=6, rows=3)
    k.log((-0.14, 0, 0), (0.14, 0, 0), 0.1, segments=10, rows=3)
    for i in range(start, len(k.parts)):
        material, vertices, faces, uvs = k.parts[i]
        k.parts[i] = (material, vertices @ turn.T + np.asarray(center), faces, uvs)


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
    """天秤の皿。底が中心、縁が +Z 側。bite は縁が欠け落ちた割合、relief は縁と輪の浮き彫りの高さ (厚みに対する割合)。面の上の点を返す関数を返す"""
    turn = np.eye(3) if turn is None else np.asarray(turn)
    phase = k.rng.uniform(0, 40)
    angle = np.linspace(0, 2 * np.pi, segments + 1)
    around = angle % (2 * np.pi)
    # 欠けた縁は、大きくえぐれた所と細かな割れ口を重ねる
    gap = np.clip(noise3(np.stack([np.sin(around), np.cos(around), np.full_like(around, phase)], 1), 1.1, 4) * 0.9 + 0.35, 0, 1)
    chip = noise3(np.stack([np.sin(around) * 5, np.cos(around) * 5, np.full_like(around, phase)], 1), 1.0, 9) * 0.12
    reach = 1 - bite * np.clip(gap + chip * (gap > 0.05), 0, 1)

    def point(t, a, limit=1.0, inside=False):
        q = t * limit
        lip = relief * thick * ((q > 0.955) + (abs(q - 0.72) < 0.014) + (abs(q - 0.4) < 0.014))
        r = radius * q
        z = depth * q ** 2.3 + (thick + lip if inside else 0)
        return np.stack([np.sin(a) * r, -np.cos(a) * r, z + 0 * r], -1)

    profile = np.unique(np.concatenate([np.linspace(0, 1, rows), [0.385, 0.4, 0.415, 0.705, 0.72, 0.735, 0.95, 0.96]]))
    shells = [np.stack([point(t, angle, reach, inside) for t in profile]) for inside in (False, True)]
    place = lambda grid: grid @ turn.T + np.asarray(center)
    for shell, flip in zip(shells, (False, True)):
        k.surface(material, place(shell), shell[..., :2] / 1.8 + phase, flip)
    rim = np.stack([shells[0][-1], shells[1][-1]])
    k.surface(material, place(rim), np.stack([np.stack([angle * radius, angle * 0 + e], 1) for e in (0, thick)]) / 1.8)
    return lambda t, a, inside=False: place(point(t, np.asarray(a, float), np.interp(np.asarray(a) % (2 * np.pi), angle, reach), inside))


def chain(k, material, a, b, link, sag=0.0, thick=0.16):
    """a から b へ渡した鎖。輪を交互に 90 度ひねる"""
    a, b = np.asarray(a, float), np.asarray(b, float)
    count = max(2, round(np.linalg.norm(b - a) / (link * 0.72)))
    t = np.linspace(0, 1, count + 1)
    path = a + (b - a) * t[:, None] - np.outer(np.sin(t * np.pi) * sag, [0, 0, 1])
    for i in range(count):
        along = s.unit(path[i + 1] - path[i])
        side = s.unit(np.cross(along, (0.31, 0.95, 0.05)))
        if i % 2:
            side = np.cross(along, side)
        q = np.linspace(0, 2 * np.pi, 9)
        middle = (path[i] + path[i + 1]) / 2
        loop = middle + np.outer(np.cos(q) * link * 0.5, along) + np.outer(np.sin(q) * link * 0.3, side)
        k.tube(material, loop, np.full(9, link * thick * 0.5), 5, up=np.cross(along, side))


def counterweight(k, material, center, size, turn=None):
    """つまみの付いた分銅"""
    profile = [(0.01, 0), (0.44, 0), (0.5, 0.05), (0.5, 0.5), (0.46, 0.58), (0.3, 0.66), (0.14, 0.7), (0.1, 0.8), (0.17, 0.88), (0.17, 0.96), (0.09, 1.02), (0.01, 1.03)]
    k.lathe(material, [(r * size, z * size) for r, z in profile], center, 22, turn=turn)


# 村の天秤の支点の高さ、支点から皿の鎖の付け根までの長さ、鎖の長さ。data/balance.ts の VILLAGE_BALANCE と合わせる
PIVOT, ARM, HANG = 4.0, 1.7, 1.25


def balance_post():
    """村の広場の天秤の柱。上に載る腕と皿は、均衡に合わせて動かすため別に作る"""
    k = Kit('balance_post', 23)
    for r, z in ((1.45, 0.2), (1.02, 0.44)):
        k.lathe('masonry', [(r, -SUNK), (r + 0.02, z - 0.06), (r - 0.05, z), (0.01, z)], segments=28, rough=0.012)
        k.solid_cylinder((0, 0, -SUNK), r, z + SUNK)
    k.box('timber', (0, 0, 2.0), (0.36, 0.36, 3.3))
    for x, y in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        k.beam((x * 0.8, y * 0.8, 0.4), (x * 0.13, y * 0.13, 1.75), 0.15, 0.16)
    for z in (0.75, 1.95, 3.4):
        k.box('iron', (0, 0, z), (0.4, 0.4, 0.09), bevel=0.012, wobble=0)
    # 腕を挟む鉄の股と、傾きを読む目盛り
    for y in (-0.17, 0.17):
        k.box('iron', (0, y, 3.86), (0.2, 0.045, 0.62), bevel=0.012, wobble=0)
        k.lathe('iron', [(0.01, -0.03), (0.085, -0.03), (0.085, 0.03), (0.01, 0.03)], (0, y * 1.12, PIVOT), 14, turn=rotation('X', 90))
    k.log((0, -0.2, PIVOT), (0, 0.2, PIVOT), 0.035, 'iron', 10, rough=0)
    q = np.radians(np.linspace(-34, 34, 19))
    k.tube('bronze', np.stack([np.sin(q) * 0.86, np.full(19, 0.17), PIVOT + np.cos(q) * 0.86], 1), np.full(19, 0.022), 8)
    for a in (-34, 34):
        k.beam((0, 0.17, PIVOT + 0.06), (math.sin(math.radians(a)) * 0.86, 0.17, PIVOT + math.cos(math.radians(a)) * 0.86), 0.035, 0.03, 'iron', roll=(0, 1, 0), wobble=0, bevel=0.005)
    for i, a in enumerate(np.radians(np.linspace(-30, 30, 11))):
        long = 0.09 if i % 5 == 0 else 0.055
        k.beam((math.sin(a) * 0.84, 0.17, PIVOT + math.cos(a) * 0.84), (math.sin(a) * (0.88 + long), 0.17, PIVOT + math.cos(a) * (0.88 + long)), 0.018, 0.018, 'iron', roll=(0, 1, 0), wobble=0, bevel=0)
    k.solid_box((0, 0, 2.2), (0.5, 0.5, 4.2))
    return k


def balance_beam():
    """広場の天秤の腕。支点を原点に置く"""
    k = Kit('balance_beam', 24)
    for sign in (-1, 1):
        k.log((0, 0, 0), (sign * (ARM + 0.06), 0, 0), 0.125, 'timber', 12, taper=0.62, rough=0.03)
        for x in (0.16, 0.85, 1.52):
            k.lathe('iron', [(0.13 - x * 0.028, -0.045), (0.147 - x * 0.028, -0.04), (0.147 - x * 0.028, 0.04), (0.13 - x * 0.028, 0.045)], (sign * x, 0, 0), 16, turn=rotation('Y', 90))
        k.log((sign * ARM, 0, 0.05), (sign * ARM, 0, -0.13), 0.022, 'iron', 8, rough=0)
        k.lathe('iron', [(0.01, -0.1), (0.1, -0.08), (0.1, 0.02), (0.01, 0.05)], (sign * (ARM + 0.08), 0, 0), 14, turn=rotation('Y', sign * 90))
    # 上へ伸びる針
    k.log((0, 0, 0.05), (0, 0, 0.82), 0.03, 'iron', 8, taper=0.4, rough=0)
    k.lathe('iron', [(0.01, -0.16), (0.14, -0.13), (0.17, 0), (0.14, 0.13), (0.01, 0.16)], (0, 0, 0), 18, turn=rotation('X', 90))
    return k


def balance_pan(name, seed, load):
    """広場の天秤の皿。鎖の付け根を原点に置く"""
    k = Kit(name, seed)
    radius, depth = 0.56, 0.17
    bottom = -HANG - depth
    dish(k, 'bronze', (0, 0, bottom), radius, depth, thick=0.022, segments=32, rows=7)
    k.lathe('iron', [(0.035, -0.04), (0.055, 0), (0.035, 0.04)], (0, 0, -0.02), 12, turn=rotation('X', 90))
    for i in range(3):
        a = i / 3 * 2 * np.pi + 0.5
        chain(k, 'iron', (0, 0, -0.05), (math.sin(a) * radius * 0.97, -math.cos(a) * radius * 0.97, bottom + depth + 0.03), 0.11, thick=0.2)
    load(k, bottom + 0.03)
    return k


def rest_on(k, start, z):
    """石や結晶は根元が地面に埋まる形なので、皿の底で切りそろえる"""
    for i in range(start, len(k.parts)):
        material, vertices, faces, uvs = k.parts[i]
        k.parts[i] = (material, np.stack([vertices[:, 0], vertices[:, 1], np.maximum(vertices[:, 2], z)], 1), faces, uvs)


def law_load(k, z):
    """白い石の分銅。継ぎ目のない六角の柱"""
    prism(k, 'pale', (0, 0), 0.27, z, z + 0.12, 6, 0.2)
    prism(k, 'pale', (0, 0), 0.21, z + 0.12, z + 0.44, 6, 0.2, 0.9)
    start = len(k.parts)
    for i in range(6):
        a = i * 1.05 + 0.3
        crystal(k, (math.sin(a) * 0.27, -math.cos(a) * 0.27, z), (math.sin(a) * 0.35, -math.cos(a) * 0.35, 1), 0.2 + 0.07 * (i % 3), 0.03)
    rest_on(k, start, z)


def chaos_load(k, z):
    """黒い石。どれも形が違い、積み上がらない"""
    for x, y, size, turn, lean in ((-0.09, 0.05, (0.34, 0.28, 0.46), 0.4, (0.3, -0.1)), (0.16, -0.07, (0.26, 0.24, 0.3), 2.1, (-0.35, 0.2)), (0.02, -0.22, (0.2, 0.18, 0.16), 3.6, (0.1, 0.3)), (0.05, 0.24, (0.18, 0.2, 0.2), 5.0, (0.2, -0.3))):
        start = len(k.parts)
        k.rock('black', (x, y, z), size, turn, lean, 0.16, 7, 0.35, 5)
        rest_on(k, start, z)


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
    k.solid_hull([(a * w / 2, b * d / 2, 0) for a in (-1, 1) for b in (-1, 1)] + [(0, b * d / 2, h) for b in (-1, 1)])
    return k


def lookout():
    """丸太を組んだ見張り台"""
    k = Kit('lookout', 41)
    h = 4.3
    for a in (-1, 1):
        for b in (-1, 1):
            k.log((a * 1.45, b * 1.45, -0.6), (a * 1.1, b * 1.1, h + 1.75), 0.13, segments=9, taper=0.8)
            k.solid_cylinder((a * 1.3, b * 1.3, -0.4), 0.18, h + 1.6)
        for z0, z1 in ((0.3, 2.1), (2.2, 4.0)):
            w0, w1 = 1.45 - z0 * 0.058, 1.45 - z1 * 0.058
            k.log((a * w0, -w0, z0), (a * w1, w1, z1), 0.05)
            k.log((-w0, a * w0, z1), (w1, a * w1, z0), 0.05)
        for z in (2.15, h - 0.1):
            w = 1.45 - z * 0.058 + 0.2
            k.log((a * (w - 0.2), -w, z), (a * (w - 0.2), w, z), 0.075)
            k.log((-w, a * (w - 0.2), z + 0.1), (w, a * (w - 0.2), z + 0.1), 0.075)
        k.log((a * 1.14, -1.35, h + 0.95), (a * 1.14, 1.35, h + 0.95), 0.05)
        if a > 0:
            k.log((-1.35, a * 1.14, h + 0.95), (1.35, a * 1.14, h + 0.95), 0.05)
    for i in range(9):
        k.box('planks', (-1.42 + (i + 0.5) * 2.84 / 9, 0, h + 0.12), (2.84 / 9 - 0.02, 2.9, 0.06), grain=1)
    for a in (-0.28, 0.28):
        k.log((a, -2.15, -0.3), (a, -1.42, h + 0.8), 0.045)
    for i in range(13):
        t = (i + 1) / 14
        k.log((-0.36, -2.15 + 0.73 * t, -0.3 + (h + 1.1) * t), (0.36, -2.15 + 0.73 * t, -0.3 + (h + 1.1) * t), 0.026, segments=6, rows=2)
    u, v = np.meshgrid(np.linspace(-1, 1, 16), np.linspace(-1, 1, 16))
    z = h + 2.05 - 0.22 * (u ** 2 + v ** 2) - 0.09 * np.sin(u * 3) * np.sin(v * 3) + v * 0.12
    grid = np.stack([u * 1.55, v * 1.55, z], -1)
    k.surface('hide', grid, np.stack([u, v], -1))
    k.surface('hide', grid - [0, 0, 0.015], np.stack([u, v], -1), True)
    k.solid_box((0, 0, h + 0.1), (2.9, 2.9, 0.2))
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


# ---- 祭壇 ----

def crystal(k, base, direction, length, radius):
    """六角の結晶"""
    direction = s.unit(np.asarray(direction, float))
    side = s.unit(np.cross(direction, [0.31, 0.2, 0.9]))
    lift = np.cross(side, direction)
    base = np.asarray(base, float)
    rings = []
    for t, r in ((-0.15, 1), (0.74, 0.92), (1.0, 0.0)):
        angle = np.arange(6) / 6 * 2 * np.pi
        rings.append(base + direction * length * t + (np.outer(np.cos(angle), side) + np.outer(np.sin(angle), lift)) * radius * r)
    # 面ごとに点を分け、角を鋭く見せる
    vertices, faces, uvs = [], [], []
    for j in range(2):
        for i in range(6):
            n = (i + 1) % 6
            quad = [rings[j][i], rings[j][n], rings[j + 1][n], rings[j + 1][i]] if j == 0 else [rings[1][i], rings[1][n], rings[2][0]]
            faces.append(range(len(vertices), len(vertices) + len(quad)))
            vertices += quad
            uvs += [(p @ side, p @ direction) for p in quad]
    k.add('crystal', vertices, faces, uvs)


def prism(k, material, center, radius, low, high, sides=6, turn=0.0, taper=1.0, step=0.5):
    """角柱。角がきっちり立つよう、面ごとに点を分ける"""
    levels = np.linspace(low, high, max(2, int((high - low) / step) + 1))
    for i in range(sides):
        a, b = ((i + d) / sides * 2 * np.pi + turn for d in (0, 1))
        grid, uv = [], []
        for z in levels:
            r = radius * (1 + (taper - 1) * (z - low) / (high - low))
            grid.append([(center[0] + math.sin(q) * r, center[1] - math.cos(q) * r, z) for q in (a, b)])
            edge = 2 * r * math.sin(math.pi / sides)
            uv.append([(i * 0.37 - edge / 5.2, z / 2.6), (i * 0.37 + edge / 5.2, z / 2.6)])
        k.surface(material, grid, uv)
    r = radius * taper
    ring = [(center[0] + math.sin(i / sides * 2 * np.pi + turn) * r, center[1] - math.cos(i / sides * 2 * np.pi + turn) * r, high) for i in range(sides)]
    k.add(material, ring, [range(sides)], np.array(ring)[:, :2] / 2.6)


def law_altar():
    """静律の祭壇。寸分違わぬ間隔で並ぶ白い石柱と環。根元に結晶が育つ"""
    k = Kit('law_altar', 53)
    for i, r in enumerate((6.6, 5.5, 4.4)):
        z = 0.24 * (i + 1)
        profile = [(r, -SUNK if i == 0 else z - 0.3), (r, z - 0.05), (r - 0.05, z), (max(0.01, r - 1.4) if i < 2 else 0.01, z)]
        k.lathe('pale', profile, segments=72)
        k.solid_cylinder((0, 0, -1.0), r, z + 1.0)
    floor = 0.72
    for i in range(12):
        a = i / 12 * 2 * np.pi
        x, y = math.sin(a) * 4.95, -math.cos(a) * 4.95
        # 入口に当たる正面と裏は開けておく
        if i in (0, 6):
            continue
        prism(k, 'pale', (x, y), 0.36, 0.4, 0.86, 6, a)
        prism(k, 'pale', (x, y), 0.27, 0.86, 4.1, 6, a, 0.92)
        prism(k, 'pale', (x, y), 0.35, 4.1, 4.36, 6, a)
        k.solid_cylinder((x, y, 0.2), 0.32, 4.3)
        for j in range(5):
            b = a + k.rng.uniform(-0.09, 0.09)
            r = 4.95 + k.rng.choice([-1, 1]) * k.rng.uniform(0.3, 0.52)
            length = k.rng.uniform(0.18, 0.62)
            crystal(k, (math.sin(b) * r, -math.cos(b) * r, 0.44 if r > 4.95 else 0.7), (math.sin(b) * k.rng.uniform(-0.5, 0.5), -math.cos(b) * k.rng.uniform(-0.5, 0.5), 1), length, length * 0.16)
    # 柱の上を巡る環。表と裏の入口の上で途切れない
    k.lathe('pale', [(4.62, 4.36), (5.28, 4.36), (5.32, 4.42), (5.32, 4.82), (5.24, 4.88), (4.66, 4.88), (4.58, 4.82), (4.58, 4.42), (4.62, 4.36)], segments=72)
    for r, z in ((5.33, 4.62), (4.57, 4.62)):
        k.lathe('rune', [(r, z - 0.03), (r, z + 0.03)] if r > 5 else [(r, z + 0.03), (r, z - 0.03)], segments=72)
    # 床に刻まれた輪
    for r in (3.7, 2.5):
        k.lathe('rune', [(r, floor + 0.006), (r - 0.05, floor + 0.006)], segments=64)
    # 祭壇と、寸分の狂いもなく水平を保つ天秤
    k.box('pale', (0, 0, floor + 0.14), (2.3, 1.3, 0.28), bevel=0.02, wobble=0)
    k.box('pale', (0, 0, floor + 0.58), (1.8, 0.86, 0.62), bevel=0.02, wobble=0)
    k.box('pale', (0, 0, floor + 0.98), (2.15, 1.15, 0.2), bevel=0.03, wobble=0)
    k.box('rune', (0, -0.435, floor + 0.58), (1.3, 0.01, 0.045), bevel=0, wobble=0)
    k.solid_box((0, 0, floor + 0.5), (2.2, 1.2, 1.15))
    for sign in (-1, 1):
        prism(k, 'pale', (sign * 1.7, 0.75), 0.26, floor, 3.7, 6, 0.0, 0.85)
        k.solid_cylinder((sign * 1.7, 0.75, 0.5), 0.27, 3.3)
    k.box('pale', (0, 0.75, 3.84), (4.1, 0.5, 0.34), bevel=0.03, wobble=0)
    k.lathe('gilt', [(0.03, 3.7), (0.05, 3.5), (0.03, 3.42), (0.09, 3.32), (0.12, 3.24), (0.09, 3.16), (0.03, 3.08), (0.055, 2.96), (0.01, 2.72)], (0, 0.75, 0), 24)
    k.tube('gilt', s.curve([(-1.12, 0.75, 3.2), (-0.6, 0.75, 3.28), (0, 0.75, 3.24), (0.6, 0.75, 3.28), (1.12, 0.75, 3.2)], 30), 0.03 + 0.022 * np.cos(np.linspace(-1, 1, 30) * 1.4), 12)
    for sign in (-1, 1):
        k.lathe('gilt', [(0.01, 3.13), (0.05, 3.16), (0.06, 3.2), (0.05, 3.24), (0.01, 3.27)], (sign * 1.12, 0.75, 0), 16)
        for i in range(3):
            a = i / 3 * 2 * np.pi + 0.5
            k.log((sign * 1.12, 0.75, 3.16), (sign * 1.12 + math.sin(a) * 0.35, 0.75 - math.cos(a) * 0.35, 2.36), 0.008, 'gilt', 6, rough=0)
        dish(k, 'gilt', (sign * 1.12, 0.75, 2.24), 0.36, 0.12, thick=0.016, segments=40, rows=8)
    for i in range(16):
        a = k.rng.uniform(0, 2 * np.pi)
        r = k.rng.uniform(1.5, 2.0)
        length = k.rng.uniform(0.2, 0.75)
        crystal(k, (math.sin(a) * r, -math.cos(a) * r * 0.75, floor - 0.02), (math.sin(a) * 0.4, -math.cos(a) * 0.4, 1), length, length * 0.15)
    return k


def chaos_altar():
    """渦動の祭壇。窪地の底で、黒い岩の爪が渦を巻いて傾ぐ"""
    k = Kit('chaos_altar', 59)
    # 渦を描いて高さと傾きを変えていく黒い爪
    for i in range(11):
        t = i / 11
        a = t * 2 * np.pi * 1.32 + 0.5
        r = 6.6 - t * 2.3
        height = 2.0 + 4.6 * t ** 1.2 + k.rng.uniform(-0.3, 0.3)
        foot = np.array([math.sin(a) * r, -math.cos(a) * r, -0.6])
        inward, along = -foot[:2] / r, np.array([math.cos(a), math.sin(a)])
        knee = np.array([*(foot[:2] - inward * 0.55 + along * 0.3), height * 0.45])
        tip = np.array([*(foot[:2] + inward * height * 0.4 + along * height * 0.36), height])
        bend = np.array([*(foot[:2] - inward * 0.1 + along * height * 0.16), height * 0.78])
        path = s.curve([foot, knee, bend, tip], 22)
        size = 0.5 + 0.34 * t
        seed = i * 7
        # 爪はほぼ真上へ伸びる。基準の向きを上にすると途中で裏返って裂けるため、水平に取る
        k.tube('black', path, size * (1 - np.linspace(0, 1, 22) ** 1.7 * 0.95), 12, up=np.cross([*inward, 0], [*along, 0]) * 0.05 + [*(along * 0.5 - inward), 0],
               bump=lambda f, q, seed=seed: 1 + 0.22 * noise3([math.cos(q) * 1.2, math.sin(q) * 1.2, f * 5], 1.2, seed) + 0.1 * math.cos(q * 3 + f * 9))
        middle = path[7]
        k.solid_hull([p + [dx, dy, 0] for p, w in ((path[0], size), (path[7], size * 0.9), (path[13], size * 0.62)) for dx in (-w * 0.7, w * 0.7) for dy in (-w * 0.7, w * 0.7)])
        if i % 2 == 0:
            crystal(k, foot + [inward[0] * size, inward[1] * size, 0.7], (*(inward * 0.7 + along * 0.2), 0.8), 0.5 + t * 0.5, 0.09)
    # 噛み合わない石を積んだ祭壇
    heights = [(2.5, 1.9, 0.5, 14), (1.95, 1.5, 0.45, -21), (1.7, 1.15, 0.4, 32), (1.9, 0.95, 0.22, 9)]
    z = -0.2
    for i, (w, d, h, a) in enumerate(heights):
        k.box('black', (k.rng.uniform(-0.12, 0.12), k.rng.uniform(-0.1, 0.1), z + h / 2), (w, d, h), rotation('Z', a) @ rotation('X', k.rng.uniform(-3, 3)), bevel=0.07, wobble=0.07, step=0.3, grain=2)
        z += h * 0.97
    k.solid_box((0, 0, 0.55), (2.1, 1.6, 1.6), math.radians(8))
    # 突き刺さった秤皿の破片と、千切れた鎖
    for a, r, size, lean in ((0.4, 2.4, 1.15, 68), (2.5, 3.0, 1.5, 104), (4.4, 2.7, 0.95, 60), (5.5, 4.1, 0.75, 112)):
        turn = rotation('Z', math.degrees(a) + 40) @ rotation('X', lean)
        at = np.array([math.sin(a) * r, -math.cos(a) * r, size * 0.35])
        dish(k, 'bronze', at, size, size * 0.34, turn, bite=0.62, segments=48, rows=8, thick=0.045)
        k.solid_hull([turn @ np.array([x * size * 0.62, y * size * 0.62, z_]) + at for x in (-1, 1) for y in (-1, 1) for z_ in (0, size * 0.24)])
    for a, r, height in ((1.35, 4.7, 2.6), (3.4, 4.5, 3.3)):
        top = np.array([math.sin(a) * r, -math.cos(a) * r, height])
        chain(k, 'iron', top, top * [0.82, 0.82, 0] + [0.2, 0.1, 0.06], 0.26, sag=0.25, thick=0.2)
    for i in range(26):
        a, r = k.rng.uniform(0, 2 * np.pi), k.rng.uniform(1.4, 6.8)
        size = k.rng.uniform(0.15, 0.55)
        k.rock('black', (math.sin(a) * r, -math.cos(a) * r, -0.12), (size, size * 0.8, size * k.rng.uniform(0.5, 1.4)), a * 3, k.rng.uniform(-0.4, 0.4, 2), 0.2, 6, 0.4, 3)
    return k


# ---- 獣のねぐらと道端 ----

def great_pan():
    """空から落ちた大きな秤皿。獣に齧られ、傾いて半ば埋まっている"""
    k = Kit('great_pan', 61)
    radius, depth = 5.4, 1.5
    turn = rotation('Z', 7) @ rotation('X', 57) @ rotation('Z', 205)
    center = np.array([0, 0.4, 1.3])
    at = dish(k, 'bronze', center, radius, depth, turn, bite=0.34, segments=96, rows=22, thick=0.17, relief=0.75)
    # 面に沿った当たり判定。地面の下だけの所は省く
    rings = (0.0, 0.42, 0.74, 1.0)
    for t0, t1 in zip(rings, rings[1:]):
        for i in range(14):
            a0, a1 = i / 14 * 2 * np.pi, (i + 1) / 14 * 2 * np.pi
            points = [at(t, a, inside) for t in (t0, t1) for a in (a0, a1) for inside in (False, True)]
            if max(p[2] for p in points) > 0.05:
                k.solid_hull(points)
    # 千切れた吊り鎖と、転がった分銅
    path = s.curve([(-3.6, 0.6, 2.7), (-4.1, -0.5, 1.3), (-4.3, -1.5, 0.16), (-3.4, -2.7, 0.12), (-1.9, -3.1, 0.12), (-0.9, -2.5, 0.12)], 15)
    for a, b, i in zip(path, path[1:], range(14)):
        along = s.unit(b - a)
        side = s.unit(np.cross(along, (0, 0, 1.0) if abs(along[2]) < 0.8 else (0, 1.0, 0)))
        if i % 2:
            side = np.cross(along, side) * 0.8 + side * 0.6
        q = np.linspace(0, 2 * np.pi, 17)
        loop = (a + b) / 2 + np.outer(np.cos(q) * 0.4, along) + np.outer(np.sin(q) * 0.21, side)
        k.tube('iron', loop, np.full(17, 0.062), 8, up=np.cross(along, side))
    counterweight(k, 'bronze', (4.9, -1.5, 0.52), 1.25, rotation('Z', 28) @ rotation('X', 78))
    k.solid_box((4.65, -1.95, 0.5), (1.3, 1.5, 1.2), math.radians(28))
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
    """小さな骨と、天秤の破片の散らばり"""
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
    """道端の小さな祠。石を組み、小さな天秤を祀る"""
    k = Kit('shrine', 79)
    for sign in (-1, 1):
        k.rock('rock', (sign * 0.62, 0, 0), (0.42, 0.62, 1.5), sign * 0.4, (-sign * 0.05, 0), 0.08, 8, 0.8, 6)
    k.box('rock', (0, 0, 1.56), (2.0, 0.98, 0.26), rotation('Y', 2.5), bevel=0.07, wobble=0.05, step=0.3)
    k.box('rock', (0, 0.32, 0.6), (1.1, 0.22, 1.7), bevel=0.05, wobble=0.04, step=0.3)
    k.box('rock', (0, -0.1, 0.22), (1.3, 0.8, 0.3), bevel=0.05, wobble=0.04, step=0.3)
    k.lathe('gilt', [(0.12, 0.36), (0.12, 0.39), (0.04, 0.42), (0.024, 0.6), (0.034, 0.8), (0.022, 1.0), (0.022, 1.2), (0.042, 1.24), (0.01, 1.32)], (0, 0.02, 0), 16)
    k.tube('gilt', s.curve([(-0.27, 0.02, 1.14), (-0.13, 0.02, 1.2), (0, 0.02, 1.18), (0.13, 0.02, 1.2), (0.27, 0.02, 1.14)], 16), np.full(16, 0.017), 8)
    for sign in (-1, 1):
        for i in range(3):
            a = i / 3 * 2 * np.pi + 0.5
            k.log((sign * 0.27, 0.02, 1.14), (sign * 0.27 + math.sin(a) * 0.125, 0.02 - math.cos(a) * 0.125, 0.85), 0.005, 'gilt', 5, rough=0)
        dish(k, 'gilt', (sign * 0.27, 0.02, 0.8), 0.13, 0.05, thick=0.009, segments=24, rows=6)
    k.solid_box((0, 0, 0.7), (1.8, 0.95, 2.0))
    return k


BUILDERS = {
    'house_a': lambda: house('house_a', 7.4, 5.2, 2.55, 2.75, 3),
    'house_b': lambda: house('house_b', 9.4, 6.0, 2.75, 3.2, 4, lit=(False, True, True), loft=True),
    'house_c': lambda: house('house_c', 5.4, 4.4, 2.3, 2.4, 6, lit=(True,)),
    'barn': lambda: house('barn', 10.4, 6.8, 3.0, 3.3, 7, siding='planks', big_door=True, chimney=False, loft=True),
    'smithy': smithy, 'well': well, 'stall': stall, 'cart': cart, 'cart_broken': lambda: cart('cart_broken', True),
    'fence': fence, 'palisade': palisade, 'palisade_broken': lambda: palisade('palisade_broken', True), 'gate_wood': gate, 'balance_post': balance_post,
    'balance_beam': balance_beam, 'balance_pan_law': lambda: balance_pan('balance_pan_law', 25, law_load), 'balance_pan_chaos': lambda: balance_pan('balance_pan_chaos', 26, chaos_load),
    'haystack': haystack, 'woodpile': woodpile, 'signpost': signpost, 'tent': tent, 'lookout': lookout, 'stakes': stakes, 'standard': standard,
    'law_altar': law_altar, 'chaos_altar': chaos_altar, 'great_pan': great_pan, 'bones': bones, 'debris': debris, 'shrine': shrine,
    'menhir_a': lambda: menhir('menhir_a', 73, (1.0, 0.62, 2.7), (0.05, 0.03)), 'menhir_b': lambda: menhir('menhir_b', 74, (0.78, 0.66, 1.9), (-0.12, 0.05)),
    'menhir_c': lambda: menhir('menhir_c', 75, (1.3, 0.7, 3.5), (0.03, -0.06))
}


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    kits = []
    for name, builder in BUILDERS.items():
        if wanted and name not in wanted:
            continue
        kit = builder()
        obj = kit.build()
        bake_shade(obj)
        kits.append(kit)
        low, high = c.coordinates(obj.data).min(0), c.coordinates(obj.data).max(0)
        triangles = sum(len(p.vertices) - 2 for p in obj.data.polygons)
        print('built', name, triangles, 'tris', [round(float(v), 2) for v in high - low], {key: len(v) for key, v in kit.solid.items() if v}, flush=True)
    bpy.ops.export_scene.gltf(filepath=output, export_format='GLB', export_animations=False, export_vertex_color='ACTIVE', export_yup=True)
    save_solids(solids, kits)
    print('built all', os.path.getsize(output) // 1024, 'KB')


main()
