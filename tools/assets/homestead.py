"""家の外の暮らしの道具。水、食べ物、火、家畜、洗い物、片付けのための物、手に持つ道具、畑の作物"""
import math

import numpy as np

from carpentry import SUNK, rotation, thatch, wheel
from homes import cask, litter, tool
from kit import Kit, noise3


def garment(k, material, x, top, width, length, seed, sleeves=False):
    """縄に掛けた洗濯物。y が風下"""
    u, v = np.meshgrid(np.linspace(-0.5, 0.5, 12), np.linspace(0, 1, 11))
    pinch = 1 - 0.12 * np.sin(v * np.pi * 0.5)
    fold = np.sin(u * 17 + seed) * 0.03 * v + noise3(np.stack([u * 3, v * 3, u * 0 + seed], -1), 1.0, seed) * 0.06 * v
    grid = np.stack([x + u * width * pinch, 0.02 + fold + 0.1 * v ** 2, top - v * length], -1)
    uv = np.stack([u * width, v * length], -1) / 1.6
    k.surface(material, grid, uv, True)
    k.surface(material, grid + [0, 0.008, 0], uv)
    if sleeves:
        for sign in (-1, 1):
            a, b = np.meshgrid(np.linspace(0, 1, 6), np.linspace(0, 1, 5))
            arm = np.stack([x + sign * (width / 2 - 0.03 + a * 0.2), 0.02 + a * 0.06, top - 0.02 - a * 0.36 - b * 0.17 * (1 - a * 0.3)], -1)
            k.surface(material, arm, np.stack([a, b], -1) * 0.3, sign > 0)
            k.surface(material, arm + [0, 0.008, 0], np.stack([a, b], -1) * 0.3, sign < 0)


def clothesline():
    k = Kit('clothesline', 201)
    top = 1.92
    for sign in (-1, 1):
        k.log((sign * 2.1, 0, -0.5), (sign * 2.14, 0, 2.08), 0.055, segments=8)
        k.log((sign * 2.12, -0.32, 1.95), (sign * 2.12, 0.32, 1.95), 0.03, segments=6)
        k.solid_cylinder((sign * 2.12, 0, 0), 0.08, 2.0)
    t = np.linspace(0, 1, 25)
    rope = lambda q: top - 0.16 * math.sin(q * math.pi)
    k.tube('cloth', np.stack([-2.12 + t * 4.24, t * 0, [rope(q) for q in t]], 1), np.full(25, 0.009), 5)
    for x, width, length, material, sleeves in ((-1.45, 0.74, 0.86, 'linen', True), (-0.55, 0.52, 0.62, 'cloth', False), (0.35, 0.95, 1.15, 'linen', False), (1.32, 0.66, 0.78, 'cloth', True)):
        garment(k, material, x, rope((x + 2.12) / 4.24) + 0.01, width, length, round(x * 10) + 30, sleeves)
    return k


def washtub():
    """洗い桶と、畳んだ布を載せた台。洗い板は、洗う人の立つ -Y の側へもたせる"""
    k = Kit('washtub', 203)
    cask(k, 0, 0, 0, 0.5, 0.5, open_=True)
    k.box('planks', (0.06, -0.28, 0.52), (0.36, 0.04, 0.6), rotation('X', 24), grain=2)
    for i in range(6):
        k.box('timber', (0.06, -0.2 - i * 0.028, 0.36 + i * 0.066), (0.3, 0.022, 0.022), rotation('X', 24), bevel=0.004, wobble=0)
    k.box('linen', (0.05, -0.215, 0.5), (0.25, 0.035, 0.32), rotation('X', 24), bevel=0.012, wobble=0.05, step=0.05)
    k.box('planks', (1.05, 0.05, 0.4), (0.8, 0.4, 0.05), grain=0)
    for sx in (0.75, 1.35):
        k.box('timber', (sx, 0.05, 0.16), (0.06, 0.34, 0.46))
    k.box('linen', (0.98, 0.04, 0.48), (0.44, 0.3, 0.12), rotation('Z', 8), bevel=0.05, wobble=0.04, step=0.08)
    k.solid_box((1.05, 0.05, 0.2), (0.82, 0.42, 0.46))
    return k


def trough(name='trough', hay=False):
    """板を組んだ水桶。hay なら飼い葉を盛る"""
    k = Kit(name, 205 + hay)
    for sign in (-1, 1):
        k.box('planks', (0, sign * 0.24, 0.42), (1.9, 0.055, 0.36), rotation('X', sign * -13), grain=0)
        k.box('planks', (sign * 0.93, 0, 0.42), (0.05, 0.5, 0.34), grain=1)
        for y in (-0.2, 0.2):
            k.log((sign * 0.72, y * 1.35, -0.3), (sign * 0.72, y * 0.9, 0.36), 0.05, segments=7)
    k.box('planks', (0, 0, 0.28), (1.86, 0.42, 0.05), grain=0)
    if hay:
        k.box('thatch', (0, 0, 0.54), (1.78, 0.5, 0.26), bevel=0.09, wobble=0.07, step=0.12)
    else:
        k.box('water', (0, 0, 0.5), (1.82, 0.47, 0.02), bevel=0, wobble=0, step=9)
    k.solid_box((0, 0, 0.3), (1.95, 0.62, 0.66))
    return k


def coop():
    """高床の鶏小屋。猫や獣を避けて脚を付け、渡し板を掛ける"""
    k = Kit('coop', 207)
    w, d, low, high = 1.9, 1.35, 0.62, 1.62
    for sx in (-1, 1):
        for sy in (-1, 1):
            k.box('timber', (sx * w / 2, sy * d / 2, (high - 0.4) / 2), (0.09, 0.09, high + 0.4))
    k.box('planks', (0, 0, low), (w, d, 0.06), grain=0)
    for z in np.arange(low + 0.13, high, 0.2):
        k.box('planks', (0, d / 2, z), (w, 0.04, 0.19), grain=0)
        for sx in (-1, 1):
            k.box('planks', (sx * w / 2, 0, z), (0.04, d, 0.19), grain=1)
        for a, b in ((-w / 2, -0.25), (0.25, w / 2)):
            k.box('planks', ((a + b) / 2, -d / 2, z), (b - a, 0.04, 0.19), grain=0)
    k.box('dark', (0, d / 2 - 0.05, (low + high) / 2), (w - 0.1, 0.02, high - low), bevel=0, wobble=0)
    k.box('thatch', (0, 0, low + 0.08), (w - 0.1, d - 0.1, 0.1), bevel=0.03, wobble=0.04, step=0.14)
    for sx in (-1, 1):
        k.wall('planks', (sx * w / 2, -d / 2 * sx), (sx * w / 2, d / 2 * sx), 1, high, lambda t: 0.62 * (1 - abs(t - 0.5) * 2))
    thatch(k, -w / 2 - 0.24, w / 2 + 0.24, -d / 2 - 0.26, d / 2 + 0.26, 0, high - 0.16, high + 0.62, thick=0.16, sag=0.03)
    # 渡し板
    a, b = np.array([0.0, -d / 2 - 1.15, 0.0]), np.array([0.0, -d / 2 - 0.02, low + 0.03])
    k.beam(a, b, 0.3, 0.035, 'planks')
    for t in np.linspace(0.12, 0.92, 7):
        p = a + (b - a) * t
        k.box('timber', p + [0, 0, 0.03], (0.28, 0.025, 0.025), bevel=0.004, wobble=0)
    k.solid_box((0, 0, high / 2 + 0.2), (w + 0.1, d + 0.1, high + 0.4))
    return k


def shed():
    """家畜が雨をしのぐ差し掛け小屋。正面が開いている"""
    k = Kit('shed', 209)
    w, d, front, back = 4.4, 2.7, 2.35, 1.7
    for px in (-w / 2, 0, w / 2):
        k.log((px, -d / 2, -0.5), (px, -d / 2, front), 0.09, segments=8)
        k.log((px, d / 2, -0.5), (px, d / 2, back), 0.09, segments=8)
        k.beam((px, -d / 2 - 0.4, front + 0.13), (px, d / 2 + 0.3, back + 0.02), 0.1, 0.12)
        k.solid_cylinder((px, -d / 2, 0), 0.12, front)
    for y, z in ((-d / 2, front), (d / 2, back)):
        k.log((-w / 2 - 0.2, y, z), (w / 2 + 0.2, y, z), 0.07, segments=8)
    for z in np.arange(0.14, back - 0.1, 0.24):
        k.box('planks', (0, d / 2 + 0.06, z), (w + 0.1, 0.04, 0.225), grain=0)
        for sx in (-1, 1):
            k.box('planks', (sx * (w / 2 + 0.06), 0, z), (0.04, d, 0.225), grain=1)
    columns, rows = 20, 14
    for lift, flip in ((0.24, False), (0.0, True)):
        u, v = np.meshgrid(np.linspace(-w / 2 - 0.4, w / 2 + 0.4, columns), np.linspace(-d / 2 - 0.55, d / 2 + 0.45, rows))
        z = front + 0.2 + (v + d / 2) / d * (back - front) + lift
        grid = np.stack([u, v, z], -1)
        grid[..., 2] += (noise3(grid, 1.1, 4) * 0.05 + noise3(grid, 4.0, 5) * 0.025) * (lift > 0)
        k.surface('thatch', grid, np.stack([u, v], -1) / 2.2, flip)
        if lift:
            top = grid
        else:
            for a, b, flip_edge in ((top[0], grid[0], True), (top[-1], grid[-1], False), (top[:, 0], grid[:, 0], False), (top[:, -1], grid[:, -1], True)):
                n = np.arange(len(a)) * 0.13
                k.surface('thatch', np.stack([a, b]), np.stack([np.stack([n, n * 0], 1), np.stack([n, n * 0 + 0.12], 1)]), flip_edge)
    litter(k, 15, lambda a, r: (math.sin(a) * r * 1.9, math.cos(a) * r * 1.0 + 0.05))
    k.solid_box((0, d / 2 + 0.06, back / 2), (w + 0.2, 0.12, back))
    for sx in (-1, 1):
        k.solid_box((sx * (w / 2 + 0.06), 0, back / 2), (0.12, d, back))
    k.solid_hull([(sx * (w / 2 + 0.4), y, z + lift) for sx in (-1, 1) for y, z in ((-d / 2 - 0.55, front + 0.33), (d / 2 + 0.45, back + 0.1)) for lift in (0, 0.3)])
    return k


def oven():
    """集落で共に使う、石と粘土のパン焼き窯"""
    k = Kit('oven', 211)
    k.box('masonry', (0, 0, 0.2), (2.0, 2.0, 1.24), bevel=0.06, wobble=0.035, step=0.35, grain=2)
    k.box('masonry', (0, -0.05, 0.86), (2.12, 2.16, 0.1), bevel=0.03, wobble=0.015, step=0.4)
    k.lathe('plaster', [(0.94, 0.0), (0.95, 0.22), (0.86, 0.48), (0.64, 0.7), (0.34, 0.83), (0.01, 0.87)], (0, 0.08, 0.9), 26, 0.04)
    for a in np.linspace(-1.2, 1.2, 7):
        k.box('masonry', (math.sin(a) * 0.4, -0.92, 0.9 + math.cos(a) * 0.4), (0.17, 0.3, 0.2), rotation('Y', math.degrees(a)), bevel=0.03, wobble=0.01)
    k.box('dark', (0, -0.9, 1.08), (0.62, 0.1, 0.36), bevel=0, wobble=0)
    k.box('ember', (0, -0.96, 0.93), (0.5, 0.06, 0.05), bevel=0.01, wobble=0.02, step=0.1)
    k.lathe('masonry', [(0.17, 0.0), (0.16, 0.42), (0.11, 0.42), (0.11, 0.3), (0.01, 0.3)], (0, 0.5, 1.5), 12, 0.05)
    k.log((1.25, -0.3, 0.0), (1.08, 0.1, 1.9), 0.022, segments=6)
    k.box('planks', (1.05, 0.17, 2.05), (0.3, 0.03, 0.44), rotation('X', -12), bevel=0.02, grain=2)
    k.mark('chimney', (0, 0.5, 1.95))
    k.mark('hearth', (0, -1.0, 0.98))
    k.solid_box((0, 0, 0.45), (2.1, 2.1, 1.0))
    k.solid_cylinder((0, 0.08, 0.9), 0.9, 0.8)
    return k


def kiln():
    """炭窯。積んだ薪を土と芝で覆い、何日も燻す"""
    k = Kit('kiln', 213)
    k.lathe('soil', [(2.15, -0.3), (2.08, 0.1), (1.96, 0.7), (1.6, 1.3), (0.98, 1.75), (0.4, 1.92), (0.3, 1.86)], segments=34, rough=0.07)
    k.lathe('dark', [(0.31, 1.84), (0.01, 1.8)], segments=16)
    for i in range(7):
        a = i / 7 * 2 * np.pi + 0.25
        p = np.array([math.sin(a), -math.cos(a), 0])
        k.lathe('dark', [(0.1, 0.0), (0.01, 0.015)], p * 2.13 + [0, 0, 0.26], 10, 0, rotation('Z', math.degrees(a)) @ rotation('X', 84))
        k.log(p * 1.75 + [0, 0, 0.08], p * 2.5 + [0, 0, 0.03], 0.075, segments=7, rows=3)
    # 焚き口
    k.box('ember', (0, -2.06, 0.22), (0.34, 0.12, 0.24), bevel=0.02, wobble=0.03, step=0.1)
    for sign in (-1, 1):
        k.box('rock', (sign * 0.3, -2.12, 0.2), (0.2, 0.3, 0.6), rotation('Z', sign * 8), bevel=0.05, wobble=0.03, step=0.2)
    k.box('rock', (0, -2.1, 0.54), (0.86, 0.32, 0.18), bevel=0.05, wobble=0.03, step=0.2)
    k.mark('chimney', (0, 0, 1.95))
    k.mark('hearth', (0, -2.25, 0.2))
    # 焼き上がった炭
    k.lathe('dark', [(0.8, -0.05), (0.62, 0.2), (0.32, 0.4), (0.01, 0.46)], (2.75, -0.95, 0), 16, 0.18)
    for i in range(22):
        a, r = k.rng.uniform(0, 6.28), 0.95 * math.sqrt(k.rng.uniform(0.05, 1))
        p = np.array([2.75 + math.sin(a) * r, -0.95 + math.cos(a) * r, max(0.03, 0.42 - r * 0.42)])
        e = rotation('Z', k.rng.uniform(0, 360)) @ np.array([0.14, 0, k.rng.uniform(-0.03, 0.05)])
        k.log(p - e, p + e, 0.036, 'coal', 6, rough=0.12, rows=2)
    k.solid_cylinder((0, 0, -0.2), 2.05, 1.1)
    k.solid_cylinder((0, 0, 0.9), 1.45, 0.75)
    k.solid_cylinder((2.75, -0.95, 0), 0.6, 0.36)
    return k


def outhouse():
    """厠。家から離して建てる"""
    k = Kit('outhouse', 217)
    w, d, h = 1.15, 1.25, 2.05
    for sx in (-1, 1):
        for sy, tall in ((-1, h + 0.18), (1, h - 0.12)):
            k.box('timber', (sx * w / 2, sy * d / 2, (tall - 0.4) / 2), (0.1, 0.1, tall + 0.4))
        k.wall('planks', *(((w / 2, -d / 2), (w / 2, d / 2)) if sx > 0 else ((-w / 2, d / 2), (-w / 2, -d / 2))), h - 0.1)
    k.wall('planks', (w / 2, d / 2), (-w / 2, d / 2), h - 0.1)
    k.wall('planks', (-w / 2, -d / 2), (w / 2, -d / 2), h + 0.1)
    for i in range(3):
        k.box('planks', ((i - 1) * 0.255, -d / 2 - 0.05, 1.0), (0.25, 0.05, 1.8), bevel=0.01, grain=2)
    for z in (0.45, 1.55):
        k.box('timber', (0, -d / 2 - 0.09, z), (0.74, 0.04, 0.1))
    k.lathe('dark', [(0.075, 0.0), (0.01, 0.004)], (0, -d / 2 - 0.08, 1.72), 14, 0, rotation('X', 90))
    k.box('thatch', (0, 0, h + 0.14), (w + 0.5, d + 0.6, 0.2), rotation('X', -11), bevel=0.06, wobble=0.04, step=0.2)
    k.box('masonry', (0, -d / 2 - 0.32, 0.02), (0.7, 0.4, 0.14), bevel=0.04, wobble=0.02)
    k.solid_box((0, 0, h / 2), (w + 0.1, d + 0.15, h + 0.3))
    return k


def skeps():
    """藁を巻いた蜂の巣箱。台に三つ並べる"""
    k = Kit('skeps', 219)
    k.box('planks', (0, 0, 0.52), (2.3, 0.55, 0.06), grain=0)
    for x in (-0.95, 0, 0.95):
        k.log((x, 0.1, -0.3), (x, 0.1, 0.5), 0.06, segments=7)
    for x, size in ((-0.76, 1.0), (0.02, 1.1), (0.78, 0.94)):
        profile = [(0.25, 0.0)]
        for i in range(9):
            t = (i + 0.5) / 9
            r = 0.27 * math.sqrt(max(0.0, 1 - t ** 2.6)) * size
            profile += [(r * 0.965, 0.52 * i / 9 * size), (r, 0.52 * t * size)]
        profile.append((0.01, 0.53 * size))
        k.lathe('thatch', profile, (x, 0, 0.55), 20, 0.02)
        k.box('dark', (x, -0.255 * size, 0.585), (0.1, 0.03, 0.05), bevel=0.005, wobble=0)
    k.solid_box((0, 0.02, 0.5), (2.35, 0.6, 1.1))
    return k


def dryrack():
    """肉と魚と皮を干す竿"""
    k = Kit('dryrack', 223)
    for sign in (-1, 1):
        for lean in (-1, 1):
            k.log((sign * 1.3, lean * 0.62, -0.3), (sign * 1.3, -lean * 0.12, 2.05), 0.045, segments=7)
        k.solid_box((sign * 1.3, 0, 0.8), (0.16, 1.1, 1.6))
    for z, y in ((1.78, 0.0), (1.05, -0.34)):
        k.log((-1.55, y, z), (1.55, y, z), 0.035, segments=7)
    for i in range(9):
        x = -1.1 + i * 0.275
        length = k.rng.uniform(0.34, 0.52)
        kind = 'hide' if i % 3 else 'meat'
        k.box(kind, (x, 0, 1.74 - length / 2), (0.12, 0.022, length), rotation('Z', k.rng.uniform(-22, 22)), bevel=0.008, wobble=0.02, step=0.1)
    for i in range(6):
        x = -1.0 + i * 0.4
        k.lathe('fish', [(0.004, -0.38), (0.045, -0.39), (0.02, -0.33), (0.055, -0.2), (0.05, -0.1), (0.012, -0.03), (0.004, 0.0)], (x, -0.34, 1.04), 8, 0.0, squash=0.35)
    k.solid_box((0, -0.1, 1.0), (2.6, 0.5, 1.4))
    return k


def dungheap():
    """藁と糞を積んだ堆肥。畑へ撒く"""
    k = Kit('dungheap', 227)
    k.lathe('soil', [(1.5, -0.2), (1.4, 0.15), (1.0, 0.5), (0.5, 0.72), (0.01, 0.78)], segments=24, rough=0.16)
    for i in range(90):
        a, r = k.rng.uniform(0, 6.28), 1.4 * math.sqrt(k.rng.uniform(0, 1))
        z = np.interp(r, [0, 0.5, 1.0, 1.4], [0.78, 0.72, 0.5, 0.15])
        k.box('thatch', (math.sin(a) * r, math.cos(a) * r, z), (k.rng.uniform(0.25, 0.6), k.rng.uniform(0.03, 0.07), 0.025), rotation('Z', k.rng.uniform(0, 180)) @ rotation('X', k.rng.uniform(-24, 24)), bevel=0.008, wobble=0.03, step=0.12)
    for sign in (-1, 1):
        k.box('planks', (sign * 1.62, 0.1, 0.32), (0.06, 2.6, 0.62), grain=1)
        for y in (-1.0, 1.2):
            k.log((sign * 1.69, y, -0.3), (sign * 1.69, y, 0.72), 0.05, segments=7)
        k.solid_box((sign * 1.64, 0.1, 0.32), (0.14, 2.7, 0.7))
    tool(k, (0.35, -0.75, 0.42), (-0.25, 0.2, 1.3), 'fork')
    k.solid_cylinder((0, 0, -0.1), 1.1, 0.66)
    return k


def sawbuck():
    """木挽き台。伐った丸太を載せて輪切りにする"""
    k = Kit('sawbuck', 229)
    for x in (-0.55, 0.55):
        for sign in (-1, 1):
            k.log((x, sign * 0.42, -0.1), (x, -sign * 0.3, 0.98), 0.05, segments=7)
    k.log((-0.6, 0, 0.32), (0.6, 0, 0.32), 0.035, segments=6)
    k.log((-1.35, 0, 0.78), (1.25, 0.02, 0.8), 0.17, segments=13)
    k.box('iron', (0.86, -0.02, 0.98), (0.012, 1.15, 0.13), rotation('X', 6), bevel=0, wobble=0)
    for sign in (-1, 1):
        k.log((0.86, sign * 0.56, 0.96 - sign * 0.06), (0.86, sign * 0.6, 1.22 - sign * 0.06), 0.02, segments=6, rows=2)
    for i in range(5):
        a = i * 1.35
        k.log((1.5 + math.sin(a) * 0.45, math.cos(a) * 0.5 - 0.2, 0.01), (1.5 + math.sin(a) * 0.45, math.cos(a) * 0.5 - 0.2, 0.33), 0.16, segments=11, rows=2)
    for i in range(12):
        k.box('sawdust', (0.86 + k.rng.uniform(-0.5, 0.5), k.rng.uniform(-0.5, 0.5), 0.012), (k.rng.uniform(0.2, 0.5), k.rng.uniform(0.2, 0.4), 0.02), rotation('Z', k.rng.uniform(0, 180)), bevel=0.006, wobble=0.01, step=0.12)
    k.solid_box((0, 0, 0.5), (2.6, 0.7, 1.0))
    k.solid_cylinder((1.5, -0.2, 0), 0.55, 0.32)
    return k


def chopblock():
    """薪割り台と、割った薪。斧は割る人が持ってくる"""
    k = Kit('chopblock', 231)
    k.log((0, 0, -0.1), (0, 0, 0.46), 0.32, segments=16, rows=4)
    k.beam((0.02, 0.02, 0.45), (0.03, 0.0, 0.74), 0.13, 0.1, 'timber', bevel=0.02)
    for i in range(15):
        a, r = k.rng.uniform(0.4, 5.6), k.rng.uniform(0.55, 1.15)
        p = np.array([math.sin(a) * r, -math.cos(a) * r, 0.06])
        e = rotation('Z', k.rng.uniform(0, 360)) @ np.array([0.17, 0, 0])
        k.beam(p - e, p + e, 0.1, 0.08, 'timber', bevel=0.02)
    k.solid_cylinder((0, 0, 0), 0.34, 0.48)
    return k


def scarecrow():
    k = Kit('scarecrow', 233)
    k.log((0, 0, -0.4), (0.03, 0, 1.75), 0.04, segments=7)
    k.log((-0.68, 0, 1.32), (0.68, 0, 1.38), 0.028, segments=6)
    k.lathe('linen', [(0.02, 0.62), (0.27, 0.68), (0.24, 1.0), (0.2, 1.3), (0.17, 1.42), (0.05, 1.46)], segments=14, rough=0.13, squash=0.6)
    for sign in (-1, 1):
        k.log((sign * 0.14, 0, 1.36), (sign * 0.55, 0.01, 1.3), 0.085, 'linen', 9, taper=1.15, rough=0.15)
        k.log((sign * 0.52, 0, 1.33), (sign * 0.78, 0, 1.31), 0.045, 'thatch', 8, taper=1.5, rough=0.3)
    k.lathe('thatch', [(0.01, 1.44), (0.1, 1.5), (0.13, 1.62), (0.1, 1.74), (0.01, 1.78)], segments=12, rough=0.12)
    k.lathe('hide', [(0.3, 1.71), (0.15, 1.74), (0.13, 1.88), (0.01, 1.93)], (0.03, 0, 0), 16, 0.025)
    k.solid_cylinder((0, 0, 0), 0.12, 1.8)
    return k


def wheels():
    """直した車輪と、これから組む輻や轂を立てかけた架台"""
    k = Kit('wheels', 237)
    for x in (-1.05, 1.05):
        k.log((x, 0.3, -0.3), (x, 0.3, 1.2), 0.055, segments=7)
        k.log((x, -0.42, 0.05), (x, 0.3, 0.75), 0.04, segments=6)
    k.log((-1.2, 0.3, 1.05), (1.2, 0.3, 1.05), 0.05, segments=7)
    tilt = rotation('X', -16)
    for x, r, y in ((-0.62, 0.62, 0.06), (0.14, 0.62, 0.0), (0.72, 0.46, -0.05)):
        wheel(k, (x, y, r + 0.04), r, tilt @ rotation('Z', 90))
    for i in range(6):
        k.log((1.35 + i * 0.07, -0.25, 0.03), (1.3 + i * 0.05, 0.36, 1.05), 0.022, segments=6, rows=3)
    k.log((-1.5, -0.2, 0.0), (-1.5, -0.2, 0.32), 0.13, segments=10)
    k.solid_box((0, 0.1, 0.6), (2.6, 0.75, 1.2))
    return k


def grindstone():
    k = Kit('grindstone', 239)
    turn = rotation('Y', 90)
    k.lathe('rock', [(0.03, -0.055), (0.36, -0.055), (0.375, 0), (0.36, 0.055), (0.03, 0.055)], (0, 0, 0.72), 24, 0.008, turn)
    k.log((-0.34, 0, 0.72), (0.42, 0, 0.72), 0.022, 'iron', 8, rough=0)
    k.log((0.42, 0, 0.72), (0.42, 0.18, 0.62), 0.016, 'iron', 6, rough=0, rows=2)
    for sx in (-1, 1):
        for sy in (-1, 1):
            k.beam((sx * 0.24, sy * 0.42, -0.1), (sx * 0.2, sy * 0.06, 0.74), 0.07, 0.07)
        k.box('timber', (sx * 0.22, 0, 0.3), (0.06, 0.62, 0.07))
    k.box('planks', (0, 0, 0.34), (0.26, 0.7, 0.12), grain=1)
    k.solid_box((0, 0, 0.5), (0.6, 0.9, 1.1))
    return k


def barrow():
    """蕪を積んだ手押し車"""
    k = Kit('barrow', 241)
    wheel(k, (0, -0.85, 0.3), 0.27)
    for sign in (-1, 1):
        k.beam((sign * 0.12, -0.9, 0.32), (sign * 0.34, 1.0, 0.62), 0.05, 0.06)
        k.beam((sign * 0.27, 0.42, 0.5), (sign * 0.3, 0.5, 0.0), 0.05, 0.05)
        k.box('planks', (sign * 0.36, 0.0, 0.66), (0.035, 0.95, 0.3), rotation('Y', sign * 14), grain=1)
    k.box('planks', (0, 0, 0.5), (0.6, 0.95, 0.04), rotation('X', 7), grain=1)
    for sign in (-1, 1):
        k.box('planks', (0, sign * 0.47, 0.64), (0.66, 0.035, 0.28), grain=0)
    for i in range(17):
        x, y = k.rng.uniform(-0.24, 0.24), k.rng.uniform(-0.36, 0.36)
        turnip(k, (x, y, 0.62 + (i % 3) * 0.08), 0.085, k.rng.uniform(0, 360))
    k.solid_box((0, 0.0, 0.42), (0.8, 1.9, 0.84))
    return k


def turnip(k, center, r, spin):
    k.lathe('turnip', [(0.004, -r * 1.35), (r * 0.3, -r * 0.8), (r * 0.9, -r * 0.25), (r, r * 0.15), (r * 0.6, r * 0.6), (0.01, r * 0.7)], center, 9, 0.02, rotation('Z', spin) @ rotation('X', 50))


GATE_LEAF = (1.4, 1.25)


def pen_gate():
    """囲いの出入口。柱2本の間に、内側へ開く編み戸を2枚付ける。幅は柵1枚分"""
    k = Kit('pen_gate', 243)
    for x in (-1.5, 1.5):
        k.log((x, 0, -0.5), (x, 0, 1.42), 0.075, segments=8, point=0.1)
        k.solid_cylinder((x, 0, -0.3), 0.09, 1.7)
    k.door('gate_leaf', (-1.42, 0, 0), 0.0, 1, *GATE_LEAF)
    k.door('gate_leaf', (1.42, 0, 0), 180.0, -1, *GATE_LEAF)
    return k


def gate_leaf():
    """蝶番を原点に、+X へ伸びる編み戸"""
    k = Kit('gate_leaf', 244)
    width, height = GATE_LEAF
    for x in (0.05, width - 0.05):
        k.log((x, 0, 0.12), (x, 0, height), 0.034, segments=7)
    for i in range(5):
        k.log((0.03, 0, 0.22 + i * 0.22), (width - 0.02, 0, 0.24 + i * 0.22), 0.026, segments=6)
    k.box('timber', (width / 2, 0.04, 0.66), (0.06, 0.03, 0.98))
    k.beam((0.08, -0.04, 0.22), (width - 0.08, -0.04, 1.12), 0.03, 0.06, roll=(0, 1, 0))
    return k


def tools():
    """柵や壁の脇に、支えの横木ごと立てた農具"""
    k = Kit('tools', 247)
    for x in (-0.75, 0.75):
        k.log((x, 0.2, -0.4), (x, 0.2, 1.15), 0.05, segments=7)
    k.log((-0.9, 0.2, 1.0), (0.9, 0.2, 1.0), 0.04, segments=7)
    for i, head in enumerate(('hoe', 'rake', 'fork', 'scythe')):
        tool(k, (-0.55 + i * 0.3, -0.22, 0.0), (0.02, 0.36, 1.5), head)
    k.lathe('planks', [(0.01, 0.0), (0.14, 0.0), (0.17, 0.27), (0.15, 0.27), (0.13, 0.06), (0.01, 0.05)], (0.75, -0.25, 0), 14)
    k.solid_box((0, 0.1, 0.5), (1.8, 0.5, 1.2))
    return k


# ---- 手に持つ道具 ----
# 柄のある物は、刃を原点に、柄を +Z へ伸ばす。刃は +Y を向く。提げる物は、持ち手の頂点を原点にする

def hoe():
    k = Kit('hoe', 301)
    k.log((0, 0, 0.02), (0, 0, 1.42), 0.016, segments=7, rows=5, rough=0.1)
    k.box('iron', (0, 0.075, 0.005), (0.17, 0.2, 0.012), rotation('X', -24), bevel=0.004, wobble=0)
    k.lathe('iron', [(0.018, 0.0), (0.026, 0.01), (0.025, 0.07), (0.018, 0.075)], segments=9)
    return k


def axe():
    k = Kit('axe', 303)
    k.log((0, 0, -0.03), (0, -0.01, 0.8), 0.017, segments=7, rows=5, rough=0.08)
    outline = [(-0.045, -0.035), (0.05, -0.028), (0.15, -0.075), (0.165, 0.0), (0.15, 0.07), (0.05, 0.028), (-0.045, 0.035)]
    for x, flip in ((0.02, False), (-0.02, True)):
        # 刃先へ向けて薄くする
        face = [(x * (0.12 if y > 0.1 else 1), y, z) for y, z in outline]
        k.add('iron', face, [tuple(range(7))[::-1] if flip else tuple(range(7))], np.array(outline))
    for i in range(7):
        a, b = outline[i], outline[(i + 1) % 7]
        w = [0.02 * (0.12 if y > 0.1 else 1) for y in (a[0], b[0])]
        k.add('iron', [(w[0], *a), (-w[0], *a), (-w[1], *b), (w[1], *b)], [(0, 1, 2, 3)], np.zeros((4, 2)))
    return k


def handle_arc(k, radius, drop, material, thick):
    """持ち手の弧。頂点が原点で、両端は drop だけ下の、左右 radius の所"""
    a = np.linspace(-np.pi / 2, np.pi / 2, 13)
    k.tube(material, np.stack([np.sin(a) * radius, a * 0, (np.cos(a) - 1) * drop], 1), np.full(13, thick), 6, up=(0, 1, 0))


def pail(name='pail', top=0.19):
    """水を汲む手桶"""
    k = Kit(name, 305)
    handle_arc(k, 0.148, top, 'iron', 0.006)
    low = -top - 0.24
    k.lathe('planks', [(0.01, low), (0.115, low), (0.15, -top + 0.015), (0.134, -top + 0.015), (0.105, low + 0.03), (0.01, low + 0.03)], segments=16)
    for t in (0.2, 0.75):
        r = 0.115 + 0.035 * t + 0.003
        k.lathe('iron', [(r, low + 0.255 * t - 0.012), (r + 0.004, low + 0.255 * t), (r, low + 0.255 * t + 0.012)], segments=16)
    return k


def pail_water():
    k = Kit('pail_water', 306)
    k.lathe('water', [(0.13, -0.235), (0.01, -0.235)], segments=16)
    return k


def basket():
    """枝を編んだ手籠。餌や菜を入れる"""
    k = Kit('basket', 307)
    handle_arc(k, 0.19, 0.27, 'timber', 0.011)
    k.lathe('straw', [(0.01, -0.43), (0.15, -0.43), (0.19, -0.35), (0.2, -0.27), (0.183, -0.27), (0.17, -0.34)], segments=18, rough=0.05)
    for z, r in ((-0.41, 0.166), (-0.36, 0.193), (-0.31, 0.203), (-0.27, 0.202)):
        a = np.linspace(0, 2 * np.pi, 25)
        k.tube('timber', np.stack([np.sin(a) * r, -np.cos(a) * r, z + np.sin(a * 9) * 0.004], 1), np.full(25, 0.009), 5)
    k.lathe('grain', [(0.178, -0.315), (0.1, -0.295), (0.01, -0.285)], segments=16, rough=0.06)
    return k


def hay():
    """胸の前に抱える、ひと抱えの干し草"""
    k = Kit('hay', 309)
    k.lathe('hay', [(0.02, -0.36), (0.16, -0.34), (0.205, -0.15), (0.17, 0.0), (0.21, 0.17), (0.17, 0.35), (0.02, 0.37)], segments=14, rough=0.2, turn=rotation('Y', 90))
    for i in range(230):
        a, x = k.rng.uniform(0, 6.28), k.rng.uniform(-0.38, 0.38)
        out = np.array([0, math.cos(a), math.sin(a)])
        start = np.array([x, 0, 0]) + out * 0.17
        blade(k, ('straw', 'grain', 'sawdust')[i % 3], [start, start + out * 0.04 + [k.rng.uniform(-0.1, 0.1), 0, 0], start + out * k.rng.uniform(0.05, 0.1) + [k.rng.uniform(-0.2, 0.2), 0, -0.02]], 0.008, (0, -math.sin(a), math.cos(a)))
    a = np.linspace(0, 2 * np.pi, 19)
    k.tube('cloth', np.stack([a * 0, np.sin(a) * 0.178, np.cos(a) * 0.178], 1), np.full(19, 0.01), 5, up=(1, 0, 0))
    return k


def blanket():
    """横になった人に掛ける毛布。原点は寝台の面の中央で、頭は +Y の側"""
    k = Kit('blanket', 311)
    u, v = np.meshgrid(np.linspace(-1, 1, 19), np.linspace(0, 1, 21))
    # 肩から腰、膝、つま先へと低くなる山
    ridge = np.interp(v, [0, 0.12, 0.45, 0.8, 0.95, 1], [0.27, 0.32, 0.29, 0.22, 0.26, 0.06])
    side = np.clip(1 - np.abs(u) ** 2.6, 0, 1) ** 0.7
    grid = np.stack([u * (0.5 - 0.03 * v), 0.42 - v * 1.36, 0.01 + ridge * side], -1)
    grid[..., 2] += noise3(grid, 3.2, 7) * 0.02 * side
    k.surface('cloth', grid, np.stack([u * 0.5, v * 1.36], -1) / 1.6, True)
    return k


# ---- 畑 ----

def furrow():
    """畝。長さ 1m を x に沿って並べてつなぐ"""
    k = Kit('furrow', 251)
    u, v = np.meshgrid(np.linspace(0, 1, 9), np.linspace(-1, 1, 9))
    # 両端の凹凸をそろえ、並べても段差が出ないようにする
    lump = (noise3(np.stack([np.sin(u * 2 * np.pi), np.cos(u * 2 * np.pi), v * 2], -1), 1.1, 3) * 0.022 + noise3(np.stack([np.sin(u * 2 * np.pi) * 2, np.cos(u * 2 * np.pi) * 2, v * 5], -1), 1.4, 7) * 0.02)
    grid = np.stack([u - 0.5, v * 0.34, 0.15 * np.cos(v * np.pi / 2) ** 0.8 - 0.03 + lump], -1)
    k.surface('soil', grid, np.stack([u, v * 0.4], -1) / 1.7)
    return k


def blade(k, material, path, width, up, segments=3):
    """path に沿った、先の細い葉。両面の材質で描く"""
    path = np.asarray(path, float)
    t = np.linspace(0, 1, len(path))
    side = np.asarray(up, float)
    half = np.outer(np.interp(t, [0, 0.25, 0.7, 1], [0.35, 0.9, 1.0, 0.06]) * width / 2, side)
    grid = np.stack([path - half, path, path + half], 1)
    grid[:, 1, 2] -= width * 0.16 * np.interp(t, [0, 0.5, 1], [0.6, 1, 0.2])
    k.surface(material, grid, np.stack(np.meshgrid([0, 0.5, 1], t), -1))


def barley():
    """穂の付いた大麦の株"""
    k = Kit('crop_barley', 253)
    for i in range(11):
        a, r = i * 2.4, 0.17 * math.sqrt((i + 0.5) / 11)
        foot = np.array([math.sin(a) * r, math.cos(a) * r, 0.0])
        lean = np.array([math.sin(a), math.cos(a), 0]) * k.rng.uniform(0.02, 0.14) + [0.07, 0.03, 0]
        tall = k.rng.uniform(0.72, 0.92)
        side = np.array([math.cos(a), -math.sin(a), 0])
        tip = foot + lean + [0, 0, tall]
        blade(k, 'grain', [foot, foot + lean * 0.4 + [0, 0, tall * 0.55], tip], 0.016, side)
        # 穂と、長い芒
        droop = lean * 0.9 + [0, 0, 0.1]
        k.tube('grain', [tip, tip + droop * 0.4, tip + droop * 1.05], [0.012, 0.022, 0.006], 4)
        for s in (-1, 1):
            blade(k, 'grain', [tip + droop * 0.3, tip + droop * 1.1 + side * s * 0.03 + [0, 0, 0.09]], 0.007, side)
        if i % 3 == 0:
            blade(k, 'grain', [foot + [0, 0, tall * 0.3], foot + side * 0.13 + [0, 0, tall * 0.52], foot + side * 0.25 + [0, 0, tall * 0.36]], 0.022, np.cross(side, [0, 0, 1]))
    return k


def cabbage():
    k = Kit('crop_cabbage', 257)
    k.lathe('leaf', [(0.05, 0.02), (0.1, 0.05), (0.125, 0.13), (0.1, 0.21), (0.01, 0.245)], segments=10, rough=0.05)
    for ring, (count, length, rise, width) in enumerate(((6, 0.17, 0.2, 0.2), (8, 0.28, 0.15, 0.24))):
        for i in range(count):
            a = (i + ring * 0.5) / count * 2 * np.pi + k.rng.uniform(-0.15, 0.15)
            out, side = np.array([math.sin(a), math.cos(a), 0]), np.array([math.cos(a), -math.sin(a), 0])
            path = [out * 0.05 + [0, 0, 0.03], out * length * 0.5 + [0, 0, rise * 0.55], out * length * 0.85 + [0, 0, rise], out * length * 1.08 + [0, 0, rise * 0.86]]
            blade(k, 'leaf', path, width, side)
    return k


def turnips():
    k = Kit('crop_turnip', 259)
    k.lathe('turnip', [(0.02, -0.05), (0.062, 0.0), (0.066, 0.035), (0.03, 0.07), (0.01, 0.075)], segments=10)
    for i in range(8):
        a = i * 2.4 + k.rng.uniform(-0.2, 0.2)
        out, side = np.array([math.sin(a), math.cos(a), 0]), np.array([math.cos(a), -math.sin(a), 0])
        length, rise = k.rng.uniform(0.15, 0.27), k.rng.uniform(0.2, 0.34)
        blade(k, 'leaf', [out * 0.012 + [0, 0, 0.06], out * length * 0.35 + [0, 0, rise * 0.65], out * length * 0.75 + [0, 0, rise], out * length * 1.2 + [0, 0, rise * 0.82]], 0.105, side)
    return k


def herbs():
    """薬草。細い茎の先に小さな花が付く"""
    k = Kit('crop_herb', 263)
    for i in range(13):
        a, r = i * 2.4, 0.13 * math.sqrt((i + 0.5) / 13)
        foot = np.array([math.sin(a) * r, math.cos(a) * r, 0])
        out, side = np.array([math.sin(a), math.cos(a), 0]), np.array([math.cos(a), -math.sin(a), 0])
        tall = k.rng.uniform(0.22, 0.4)
        tip = foot + out * 0.09 + [0, 0, tall]
        blade(k, 'leaf', [foot, foot + out * 0.03 + [0, 0, tall * 0.6], tip], 0.014, side)
        for t, s in ((0.3, 1), (0.5, -1), (0.7, 1)):
            p = foot + (tip - foot) * t
            blade(k, 'leaf', [p, p + side * s * 0.05 + [0, 0, 0.025], p + side * s * 0.09 + [0, 0, 0.012]], 0.032, out)
        if i % 2 == 0:
            k.lathe('flower', [(0.004, -0.02), (0.017, 0.0), (0.02, 0.035), (0.004, 0.075)], tip, 6)
    return k


BUILDERS = {
    'clothesline': clothesline, 'washtub': washtub, 'trough': trough, 'manger': lambda: trough('manger', True), 'coop': coop, 'shed': shed,
    'oven': oven, 'kiln': kiln, 'outhouse': outhouse, 'skeps': skeps, 'dryrack': dryrack, 'dungheap': dungheap, 'sawbuck': sawbuck,
    'chopblock': chopblock, 'scarecrow': scarecrow, 'wheels': wheels, 'grindstone': grindstone, 'barrow': barrow, 'pen_gate': pen_gate, 'gate_leaf': gate_leaf, 'tools': tools,
    'hoe': hoe, 'axe': axe, 'pail': pail, 'pail_water': pail_water, 'well_pail': lambda: pail('well_pail', 0.24), 'basket': basket, 'hay': hay, 'blanket': blanket,
    'furrow': furrow, 'crop_barley': barley, 'crop_cabbage': cabbage, 'crop_turnip': turnips, 'crop_herb': herbs
}
