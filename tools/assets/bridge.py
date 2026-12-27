"""東の谷に架かる吊り橋。嵐で落ちた姿と、直していく途中の3つの姿を作る。
原点は橋板の中央で、手前の岸が正面 (-Y)。どの姿も当たり判定は同じで、形だけを入れ替えて使う"""
import math

import numpy as np
from carpentry import rotation
from kit import Kit

# 中央から柱までの長さ、柱の左右の間隔の半分、柱の上端、橋板の幅の半分 (m)
HALF, SPREAD, TOP, DECK = 9.4, 1.42, 2.9, 1.12
# 綱の中央での高さ。上は手すり、下は橋板を受ける
RAIL, SAG = 0.98, -0.6
# 橋板の並ぶ間隔 (m)
PITCH = 0.36


def rail(y):
    return RAIL + (TOP - 0.12 - RAIL) * (y / HALF) ** 2


def floor(y):
    return SAG * (1 - (y / HALF) ** 2) + 0.04


def rope(k, points, radius=0.035, segments=6):
    k.tube('hide', np.asarray(points, float), radius, segments)


def banks(k):
    """両岸の柱と控えの綱、手前の岸の柵と材木"""
    for side in (-1, 1):
        y = side * HALF
        for x in (-SPREAD, SPREAD):
            k.log((x * 1.04, y, -1.4), (x, y, TOP + 0.3), 0.17, segments=10, taper=0.86)
            k.solid_cylinder((x, y, -1.4), 0.19, TOP + 1.7)
            foot = (x * 1.35, side * (HALF + 3.1), 0.12)
            rope(k, [(x, y, TOP - 0.05), foot], 0.04)
            k.log((x * 1.35, side * (HALF + 3.0), -0.6), (x * 1.38, side * (HALF + 3.3), 0.42), 0.09, segments=8)
            for turn in range(3):
                k.lathe('hide', [(0.2, -0.035), (0.235, 0), (0.2, 0.035)], (x, y, TOP - 0.18 + turn * 0.075), 10)
        k.log((-SPREAD - 0.35, y, TOP - 0.42), (SPREAD + 0.35, y, TOP - 0.42), 0.11, segments=8)
        k.log((-SPREAD - 0.3, y - side * 0.24, 0.0), (SPREAD + 0.3, y - side * 0.24, 0.0), 0.14, segments=8)
    # 渡らないように組んだ柵
    y = -HALF - 1.5
    for x in (-1.3, 1.3):
        k.log((x, y, -0.6), (x, y, 1.2), 0.075, segments=8)
    for a, b in (((-1.55, 0.98), (1.55, 0.92)), ((-1.5, 0.42), (1.5, 0.5)), ((-1.35, 0.28), (1.35, 1.12))):
        k.log((a[0], y - 0.09, a[1]), (b[0], y - 0.09, b[1]), 0.055, segments=7)
    k.solid_box((0, y, 0.5), (3.0, 0.3, 1.5))
    # 直し終えるまで、柱の脇を回っても橋板の上へは入れない
    k.solid_box((0, 0, 1.2), (SPREAD * 2, HALF * 2, 2.6))


def lumber(k, count):
    """岸に積んだ橋板と、巻いた綱"""
    x, y = 3.5, -HALF - 2.6
    for offset in (-0.8, 0.8):
        k.log((x - 0.62, y + offset, 0.05), (x + 0.62, y + offset, 0.05), 0.07, segments=7)
    for i in range(count):
        row, column = divmod(i, 4)
        k.box('planks', (x - 0.45 + column * 0.3 + k.rng.uniform(-0.02, 0.02), y + k.rng.uniform(-0.08, 0.08), 0.16 + row * 0.066), (0.27, 2.24, 0.055), rotation('Z', k.rng.uniform(-2, 2)), wobble=0.003)
    for i in range(5):
        k.lathe('hide', [(0.24, -0.04), (0.29, 0), (0.24, 0.04), (0.19, 0)], (x - 0.1 + (i % 2) * 0.03, y + 1.75, 0.06 + i * 0.07), 14)
    k.solid_box((x, y, 0.25), (1.3, 2.3, 0.7))
    k.solid_cylinder((x - 0.1, y + 1.75, -0.1), 0.3, 0.5)


def strung(k):
    """向こう岸まで張った4本の綱"""
    y = np.linspace(-HALF, HALF, 33)
    for x in (-SPREAD, SPREAD):
        rope(k, np.stack([np.full_like(y, x), y, rail(y)], 1), 0.05)
        rope(k, np.stack([np.full_like(y, x * 0.78), y, floor(y) - 0.05], 1), 0.055)


def decked(k, share, gaps=()):
    """手前から share の割合まで、吊り綱と橋板を取り付ける"""
    count = int(2 * HALF * share / PITCH)
    for i in range(count):
        y = -HALF + 0.42 + i * PITCH
        if y > HALF - 0.3 or i in gaps:
            continue
        slope = math.degrees(math.atan(-2 * SAG * y / HALF ** 2))
        loose = 3.5 if i >= count - 2 else 1.0
        k.box('planks', (k.rng.uniform(-0.04, 0.04), y, floor(y) + 0.02), (DECK * 2, 0.29, 0.055), rotation('X', slope) @ rotation('Z', k.rng.uniform(-1, 1) * loose), wobble=0.004)
    for i in range(int(count * PITCH / 1.08) + 2):
        y = -HALF + 0.7 + i * 1.08
        if y > HALF - 0.4:
            break
        for x in (-1, 1):
            rope(k, [(x * SPREAD, y, rail(y)), (x * SPREAD * 0.9, y, (rail(y) + floor(y)) / 2), (x * SPREAD * 0.78, y, floor(y) - 0.05)], 0.022, 5)


def frame(name, planks):
    k = Kit(name, 83)
    # 谷の上に渡るので、足元に地面があるものとして陰を付けない
    k.aloft = True
    banks(k)
    lumber(k, planks)
    return k


def fallen():
    """嵐の後。手前の綱は切れて垂れ、橋板は向こう岸の崖にぶら下がっている"""
    k = frame('bridge_fallen', 6)
    for x, reach in ((-SPREAD, 3.4), (SPREAD, 1.7)):
        rope(k, [(x, -HALF, TOP - 0.1), (x * 1.02, -HALF + 0.35, TOP - 1.0), (x * 1.04, -HALF + 0.6, 0.5), (x * 1.02, -HALF + 1.2, -0.3), (x, -HALF + 1.9, -reach)], 0.05)
        rope(k, [(x * 0.78, -HALF + 0.1, 0.05), (x * 0.8, -HALF + 1.1, -0.12), (x * 0.84, -HALF + 2.0, -0.6 - reach * 0.5)], 0.055)
    # 崖に沿って垂れた橋板。綱の長さは、谷の幅と同じ
    knots = np.array([(HALF - 0.1, 0.05), (HALF - 1.1, 0.0), (HALF - 2.3, -0.5), (HALF - 3.4, -2.2), (HALF - 4.1, -5.0), (HALF - 4.7, -9.0), (HALF - 5.2, -13.0)])
    along = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(knots, axis=0), axis=1))])
    at = lambda d: np.array([np.interp(d, along, knots[:, 0]), np.interp(d, along, knots[:, 1])])
    steps = np.linspace(0, along[-1], 30)
    for x in (-1, 1):
        sway = 0.1 * np.sin(steps * 0.5 + x)
        rope(k, [(x * SPREAD * 0.78 + s, *(at(d) + [-0.05, -0.05])) for d, s in zip(steps, sway)], 0.055)
        rope(k, [(x * SPREAD, HALF, TOP - 0.1), (x * SPREAD, HALF - 0.6, 1.4), (x * SPREAD * 1.05, HALF - 1.8, 0.15), *((x * SPREAD * 1.05 + s, *(at(d) + [-0.3, 0.1])) for d, s in list(zip(steps, sway))[6::2])], 0.045)
    for i in range(int(along[-1] / PITCH)):
        d = 0.3 + i * PITCH
        if k.rng.uniform() < 0.24 + 0.2 * (d > 9):
            continue
        a, b = at(d - 0.1), at(d + 0.1)
        slope = math.degrees(math.atan2(b[1] - a[1], b[0] - a[0]))
        dangling = k.rng.uniform() < 0.2
        k.box('planks', (0.1 * math.sin(d * 0.5) + k.rng.uniform(-0.06, 0.06), *at(d)), (DECK * 2 * (0.62 if dangling else 1), 0.29, 0.055),
              rotation('Y', k.rng.uniform(-24, 24) if dangling else k.rng.uniform(-3, 3)) @ rotation('X', slope + k.rng.uniform(-9, 9)), wobble=0.004)
    return k


def roped():
    """新しい綱を、向こう岸まで張った"""
    k = frame('bridge_roped', 20)
    strung(k)
    decked(k, 0.06)
    return k


def half():
    """橋板が、谷の半ばまで届いた"""
    k = frame('bridge_half', 14)
    strung(k)
    decked(k, 0.52)
    return k


def planked():
    """橋板が、あと少しで向こう岸に届く"""
    k = frame('bridge_planked', 6)
    strung(k)
    decked(k, 0.9, gaps=(31, 40))
    return k


BUILDERS = {'bridge_fallen': fallen, 'bridge_roped': roped, 'bridge_half': half, 'bridge_planked': planked}
