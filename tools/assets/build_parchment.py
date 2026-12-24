"""序文を書き出す羊皮紙を計算で描く。縁は不揃いで、裂け目、焼け、染みがあり、外側は透ける。Pillow と numpy が必要。
使い方: python build_parchment.py 出力.webp"""
import sys

import numpy as np
from PIL import Image

WIDTH, HEIGHT = 1800, 1125
RATIO = HEIGHT / WIDTH
# むらは端が反対側へつながる。向かい合う縁が同じ形にならないよう、大きめに作って切り取る
SPARE = 500
random = np.random.default_rng(5)

# 長さはすべて、幅を 1 とした値
u, v = np.meshgrid((np.arange(WIDTH) + 0.5) / WIDTH, (np.arange(HEIGHT) + 0.5) / WIDTH)
fy, fx = np.meshgrid(np.fft.fftfreq(HEIGHT + SPARE, 1 / WIDTH), np.fft.rfftfreq(WIDTH + SPARE, 1 / WIDTH), indexing='ij')


def smooth(low, high, value):
    t = np.clip((value - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


def noise(size):
    """size の大きさのむらを持つ、平均 0、標準偏差 1 のノイズ"""
    shape = (HEIGHT + SPARE, WIDTH + SPARE)
    spectrum = np.fft.rfft2(random.standard_normal(shape))
    field = np.fft.irfft2(spectrum * np.exp(-(fx ** 2 + fy ** 2) * size ** 2 * 2.6), s=shape)
    return (field / field.std())[:HEIGHT, :WIDTH]


def cloud(size, octaves=5):
    """大きなむらに細かいむらを重ねる"""
    return sum(noise(size / 2 ** i) * 0.6 ** i for i in range(octaves)) / sum(0.36 ** i for i in range(octaves)) ** 0.5


def blend(color, tint, amount):
    return color + (np.array(tint) - color) * np.clip(amount, 0, 1)[..., None]


# ---- 縁の形。margin は縁から内側への距離で、負なら紙の外 ----

INSET, ROUND = 0.034, 0.045
px = np.abs(u - 0.5) - (0.5 - INSET - ROUND)
py = np.abs(v - RATIO / 2) - (RATIO / 2 - INSET - ROUND)
margin = ROUND - np.hypot(np.maximum(px, 0), np.maximum(py, 0)) - np.minimum(np.maximum(px, py), 0)
margin += 0.0075 * noise(0.2) + 0.0048 * noise(0.055) + 0.0022 * noise(0.018) + 0.0008 * noise(0.005)
# ところどころ大きく欠ける
margin -= 0.02 * smooth(1.3, 2.6, noise(0.045))
# 裂け目: 辺、辺に沿った位置、深さ、幅、傾き。縁の焼けは、裂け目には回り込ませない
outline = margin.copy()
wobble = 0.0016 * noise(0.014)
for side, place, depth, width, skew in (
    ('top', 0.27, 0.085, 0.0075, 0.35), ('top', 0.81, 0.055, 0.005, -0.5), ('bottom', 0.64, 0.095, 0.008, -0.3),
    ('bottom', 0.16, 0.055, 0.006, 0.45), ('left', 0.24, 0.075, 0.006, 0.3), ('right', 0.22, 0.08, 0.007, -0.35)
):
    along, inward = {'top': (u, v), 'bottom': (u, RATIO - v), 'left': (v, u), 'right': (v, 1 - u)}[side]
    offset = along - place - skew * inward + wobble
    opening = np.hypot(offset, np.maximum(inward - depth, 0)) - width * np.clip(1 - inward / depth, 0, 1) ** 0.8
    margin = np.minimum(margin, opening)
alpha = smooth(-0.0007, 0.0007, margin)

# ---- 皮の波打ちと、反り返った縁に、左上から光を当てる ----

relief = 0.0045 * noise(0.26) + 0.0011 * noise(0.09) + 0.00006 * noise(0.016) + 0.00002 * noise(0.004)
relief += 0.0065 * np.exp(-np.maximum(margin, 0) / 0.016) * smooth(-1.4, 1.2, noise(0.12))
down, across = np.gradient(relief, 1 / WIDTH)
light = np.clip(1 - (across * 0.75 + down * 0.65) * 1.35, 0.45, 1.32)

# ---- 色 ----

color = np.ones((HEIGHT, WIDTH, 3)) * (218, 195, 151)
color = blend(color, (188, 155, 104), 0.4 + 0.3 * cloud(0.4))
color = blend(color, (233, 215, 177), 0.35 * smooth(0.1, 1.8, cloud(0.3)))
color *= (1 + 0.018 * noise(0.0022) + 0.016 * noise(0.006))[..., None]
veins = np.exp(-(cloud(0.13, 3) / 0.035) ** 2) * smooth(0.3, 1.6, noise(0.18))
color = blend(color, (150, 112, 66), veins * 0.2)
# 水の染み。縁だけが濃く残る
for size, level, strength in ((0.34, 1.25, 0.24), (0.24, 1.65, 0.2)):
    field = cloud(size, 4)
    rim = np.exp(-((field - level) / 0.045) ** 2) * (0.5 + 0.5 * smooth(-1, 1, noise(0.04)))
    color = blend(color, (128, 88, 46), rim * strength + smooth(level, level + 0.3, field) * strength * 0.35)
# 褐色の斑点
spots = smooth(3.0, 3.9, noise(0.005) + 0.55 * cloud(0.24, 3)) + 0.7 * smooth(3.3, 4.2, noise(0.011) + 0.5 * cloud(0.24, 3))
color = blend(color, (112, 70, 34), spots * 0.55)
# 縁ほど焼けて黒ずむ
scorch = outline + 0.016 * cloud(0.1, 5)
color = blend(color, (146, 103, 56), 0.72 * (1 - smooth(0.0, 0.12, scorch)))
color = blend(color, (82, 50, 25), 0.82 * (1 - smooth(-0.01, 0.034, scorch)))
color = blend(color, (40, 23, 11), 0.8 * (1 - smooth(0.0, 0.005, margin)))

pixels = np.dstack([np.clip(color * light[..., None], 0, 255), alpha * 255]).astype(np.uint8)
Image.fromarray(pixels).save(sys.argv[1], quality=86, method=6)
