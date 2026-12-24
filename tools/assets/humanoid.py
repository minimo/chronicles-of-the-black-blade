"""人型のモデルに共通の加工。主人公、略奪者、亡霊で使う。座標は Blender のまま (Z が上、正面は -Y)"""
import numpy as np

import common as c

SPINE = ('Hips', 'Spine02', 'Spine01', 'Spine')


def unit(v):
    return np.asarray(v, float) / np.linalg.norm(v)


def joint(rig, name):
    return np.array(rig.matrix_world @ rig.data.bones[name].head_local)


def weight_table(obj):
    """頂点ごと、頂点グループごとの重み"""
    table = np.zeros((len(obj.data.vertices), len(obj.vertex_groups)), np.float32)
    for v in obj.data.vertices:
        for g in v.groups:
            table[v.index, g.group] = g.weight
    return table


def segment_distance(points, a, b):
    t = np.clip((points - a) @ (b - a) / ((b - a) @ (b - a)), 0, 1)
    return np.linalg.norm(points - a - np.outer(t, b - a), axis=1)


def rebuild_torso(obj, rig, points, spine_heights, scale=1.0, waist=None):
    """胴の点を背骨へ付け替える。

    元のモデルは脇腹が上腕に、胸当てが肩に、腰の上側が太ももに結び付いていて、手足を動かすと腰が絞られる。
    spine_heights は背骨の4つの骨が受け持つ高さ (m)、scale は身長 1.74m の人物に対する大きさ。
    waist は (高さの列, 幅の倍率, 奥行きの倍率) で、細すぎる腰を広げる。
    """
    names = [g.name for g in obj.vertex_groups]
    table = weight_table(obj)
    table /= np.maximum(table.sum(1, keepdims=True), 1e-6)
    before = table.copy()
    height = points[:, 2]
    moved = np.zeros(len(points))
    s = scale

    def release(name, keep):
        column = table[:, names.index(name)]
        moved[:] += column * (1 - keep)
        column *= keep

    for side in ('Left', 'Right'):
        arm = segment_distance(points, joint(rig, side + 'Arm'), joint(rig, side + 'ForeArm'))
        release(side + 'Arm', 1 - c.smoothstep(0.07 * s, 0.1 * s, arm))
        fore = segment_distance(points, joint(rig, side + 'ForeArm'), joint(rig, side + 'Hand'))
        release(side + 'ForeArm', 1 - c.smoothstep(0.1 * s, 0.14 * s, fore))
        release(side + 'Shoulder', c.smoothstep(0.09 * s, 0.16 * s, np.abs(points[:, 0])) * c.smoothstep(1.24 * s, 1.33 * s, height))
        release(side + 'UpLeg', 1 - c.smoothstep(0.95 * s, 1.08 * s, height))
    # 首から下の胴は、高さに応じて背骨の4つの骨へなめらかに割り振る
    below = 1 - c.smoothstep(1.36 * s, 1.42 * s, height)
    for name in SPINE:
        column = table[:, names.index(name)]
        moved += column * below
        column *= 1 - below
    for i, name in enumerate(SPINE):
        table[:, names.index(name)] += moved * np.interp(height, spine_heights, np.eye(len(SPINE))[i])

    if waist:
        torso = table[:, [names.index(n) for n in (*SPINE, 'LeftUpLeg', 'RightUpLeg', 'LeftShoulder', 'RightShoulder')]].sum(1)
        center = joint(rig, 'Spine02')
        heights, width, depth = waist
        for axis, factor in ((0, width), (1, depth)):
            wide = 1 + (np.interp(height, heights, factor) - 1) * torso
            points[:, axis] = center[axis] + (points[:, axis] - center[axis]) * wide

    changed = np.where(np.abs(table - before).max(1) > 1e-4)[0]
    for i, group in enumerate(obj.vertex_groups):
        for v in changed[(table[changed, i] > 1e-3) | (before[changed, i] > 0)]:
            group.add([int(v)], float(table[v, i]), 'REPLACE')
    print('胴の結び付けを直した点', len(changed))


def close_hand(rig, points, weights, side, fingers, size=1.0):
    """開いた手を、柄を握る形へ曲げる。fingers は指の向き、size は手の大きさ。握りの中心と、手のひらの向きを返す"""
    sign = -1 if side == 'Left' else 1
    knuckle, radius = 0.082 * size, 0.031 * size
    wrist = joint(rig, side + 'Hand')
    f = unit(fingers)
    n = np.array([sign, 0, 0], float)
    n = unit(n - f * n.dot(f))
    chosen = np.where(weights > 0.35)[0]
    d = points[chosen] - wrist
    t, h = d @ f, d @ n
    side_axis = np.cross(f, n)
    s = d @ side_axis
    middle = (t > 0.06 * size) & (t < 0.1 * size)
    base = np.median(h[middle & (h < np.percentile(h[middle], 70))])
    h = h - base
    thumb = c.smoothstep(0.012 * size, 0.02 * size, h - 0.1 * np.maximum(0, t - 0.06 * size)) * c.smoothstep(0.035 * size, 0.06 * size, t)
    angle = np.maximum(0, t - knuckle) / radius
    bent = t > knuckle
    r = np.maximum(radius - h, 0.004)
    nt = np.where(bent, knuckle + r * np.sin(angle), t)
    nh = np.where(bent, radius - r * np.cos(angle), h)
    tt = np.minimum(t, 0.05 * size + (t - 0.05 * size) * 0.72)
    th = h + 0.024 * size * c.smoothstep(0.05 * size, 0.1 * size, t)
    nt, nh = nt * (1 - thumb) + tt * thumb, nh * (1 - thumb) + th * thumb
    points[chosen] = wrist + np.outer(nt, f) + np.outer(nh + base, n) + np.outer(s, side_axis)
    return wrist + f * knuckle + n * (radius + base), n
