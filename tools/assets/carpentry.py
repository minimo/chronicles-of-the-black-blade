"""建物と暮らしの道具で共通に使う大工仕事。Blender の座標 (Z が上、正面 -Y) で作る"""
import math

import numpy as np
from mathutils import Matrix
from kit import noise3

# 家の床の高さと、斜面に置いても隙間が出ないよう土台を地面へ埋める深さ (m)
FOOTING = 0.42
SUNK = 0.7
# 地面から床までの、当たり判定の段の数
STAIRS = 6


def rotation(axis, degrees):
    return np.array(Matrix.Rotation(math.radians(degrees), 3, axis))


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


def door_frame(k, x, y, width, height, base, facing=-1):
    """戸口の枠と、床までの段。戸は別に作る"""
    f = facing
    for sign in (-1, 1):
        k.box('timber', (x + sign * (width / 2 + 0.08), y + f * 0.02, base + height / 2), (0.17, 0.3, height + 0.04))
    k.box('timber', (x, y + f * 0.03, base + height + 0.1), (width + 0.5, 0.32, 0.2))
    k.box('masonry', (x, y + f * 0.44, base / 2 - 0.2), (width + 0.6, 0.72, base / 2 + 0.38), bevel=0.05, wobble=0.02)
    # 当たり判定の段は、見た目より細かく刻む。高い段は、戸口の上の壁に頭がつかえて登れないことがある
    for i in range(1, STAIRS):
        front, top = 0.15 + 0.65 * i / (STAIRS - 1), base * (1 - i / STAIRS)
        k.solid_box((x, y + f * (0.08 + front) / 2, top / 2 - 0.2), (width + 0.6, front - 0.08, top + 0.4))


def door_leaf(k, width, height):
    """蝶番を原点に、+X へ伸びる板戸。両面から見える"""
    boards = round(width / 0.24)
    for i in range(boards):
        k.box('planks', ((i + 0.5) * width / boards, 0, height / 2), (width / boards - 0.008, 0.06, height - 0.03), bevel=0.008, wobble=0.003, grain=2)
    for side in (-1, 1):
        for z in (0.2, 0.8):
            k.box('iron', (width * 0.44, side * 0.036, height * z), (width * 0.84, 0.014, 0.055), bevel=0.004, wobble=0)
        k.box('iron', (width * 0.88, side * 0.055, height * 0.48), (0.035, 0.05, 0.16), bevel=0.01, wobble=0)
    k.beam((0.08, 0.045, height * 0.24), (width - 0.1, 0.045, height * 0.76), 0.03, 0.1, 'planks', roll=(0, 1, 0))


def window(k, x, y, z, facing, lit, open_=True, width=0.62, height=0.72, side=False, depth=0.0):
    """小窓。side なら x 方向を向いた壁に付ける。depth を渡すと、その奥の部屋の側にも、外の光を通す油紙と枠を付ける"""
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
    if depth:
        k.box('pane', (0, -f * depth, 0), (width, 0.02, height), bevel=0, wobble=0, step=9)
        for sign in (-1, 1):
            k.box('timber', (sign * (width / 2 + 0.05), -f * (depth + 0.03), 0), (0.1, 0.09, height + 0.2), wobble=0.003)
            k.box('timber', (0, -f * (depth + 0.03), sign * (height / 2 + 0.05)), (width + 0.2, 0.1, 0.1), wobble=0.003)
        k.box('timber', (0, -f * (depth + 0.02), 0), (0.04, 0.04, height), wobble=0)
        k.box('timber', (0, -f * (depth + 0.02), 0.02), (width, 0.04, 0.04), wobble=0)
    turn = rotation('Z', 90) if side else np.eye(3)
    for i in range(start, len(k.parts)):
        material, vertices, faces, uvs = k.parts[i]
        k.parts[i] = (material, vertices @ turn.T + [x, y, z], faces, uvs)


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
