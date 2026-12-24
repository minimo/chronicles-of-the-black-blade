"""狼の動きを作る。

使い方: python build_wolf_motions.py arctic-wolf.glb quaternius-wolf.glb wolf.glb 出力.bin

Grab3D の Arctic Wolf (速歩、駆け足、転倒) と、Quaternius の Wolf (待機、歩き、飛びかかり、被弾) を、
ゲームの狼の骨格へ移し替える。胴は基準姿勢からの回転を写し、脚は足先の位置が合うように曲げる。
"""
import sys

import numpy as np
from scipy.interpolate import PchipInterpolator
from scipy.ndimage import gaussian_filter1d, maximum_filter1d

import motion_file
from gltf_motion import Rig, matrix_to_quat, quat_to_matrix, rotation_of

LEGS = ('frontL', 'frontR', 'hindL', 'hindR')
PARTS = ('upper', 'lower', 'cannon', 'paw')
NAMES = ['body', 'chest', 'neck', 'head']
NAMES += [f'{leg}_{part}' for leg in LEGS[:2] for part in PARTS]
NAMES += ['pelvis', 'tail0', 'tail1', 'tail2']
NAMES += [f'{leg}_{part}' for leg in LEGS[2:] for part in PARTS]
AT = {name: i for i, name in enumerate(NAMES)}

ARCTIC = {
    'pelvis': 'hips', 'spine': 'spine2', 'chest': 'chest', 'neck': 'neck1', 'head': 'head',
    'tail0': 'tail1', 'tail1': 'tail3', 'tail2': 'tail_05',
    **{f'front{s}_{p}': f'{b}.{s}' for s in 'LR' for p, b in zip(PARTS, ('frontUpr', 'frontLwr', 'frontHorselink', 'frontToe'))},
    **{f'hind{s}_{p}': f'{b}.{s}' for s in 'LR' for p, b in zip(PARTS, ('rearUpr', 'rearLwr', 'rearHorselink', 'rearFoot'))}
}
QUATERNIUS = {
    'pelvis': 'Back', 'spine': 'Torso', 'chest': 'Torso2', 'neck': 'Neck1', 'head': 'Head',
    'tail0': 'Tail1', 'tail1': 'Tail4', 'tail2': 'Tail7',
    **{f'front{s}_{p}': f'{b}.{s}' for s in 'LR' for p, b in zip(('upper', 'lower'), ('FrontUpperLeg', 'FrontLowerLeg'))},
    **{f'hind{s}_{p}': f'{b}.{s}' for s in 'LR' for p, b in zip(('upper', 'lower', 'cannon'), ('BackLeg', 'BackUpperLeg', 'BackLowerLeg'))}
}
# 足首から先が別の骨組みになっている元データで、足先の位置を基準姿勢から読むための骨
QUATERNIUS_FEET = {f'{leg}{s}': f'IK{bone}Leg.{s}' for leg, bone in (('front', 'Front'), ('hind', 'Back')) for s in 'LR'}
STEP = 60
JOIN = 0.16
# 身を沈める間、前足を置く位置 (基準姿勢からのずれ)
PLANT_AT = np.array([0, 0, 0.05])


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)


def transpose(m):
    return np.swapaxes(m, -1, -2)


def axis_angle(axis, angle):
    half = np.asarray(angle)[..., None] / 2
    return quat_to_matrix(np.concatenate([axis * np.sin(half), np.cos(half)], -1))


def between(a, b):
    """a の向きを b の向きへ重ねる、ひねりのない回転"""
    a, b = np.broadcast_arrays(unit(a), unit(b))
    axis = np.cross(a, b)
    length = np.linalg.norm(axis, axis=-1)
    return axis_angle(unit(axis), np.arctan2(length, (a * b).sum(-1)))


def soften(R, ratio):
    """回転の角度を ratio 倍にする"""
    q = matrix_to_quat(R)
    q[q[..., 3] < 0] *= -1
    return axis_angle(unit(q[..., :3]), 2 * np.arctan2(np.linalg.norm(q[..., :3], axis=-1), q[..., 3]) * ratio)


class Source:
    def __init__(self, path, bones, feet=None):
        self.rig = Rig(path)
        self.bones = {name: self.rig.index[bone] for name, bone in bones.items()}
        self.feet = {}
        rest = self.rig.sample(None, 0)[0]
        for leg, bone in (feet or {}).items():
            last = f'{leg}_cannon' if f'{leg}_cannon' in self.bones else f'{leg}_lower'
            self.feet[leg] = last, (np.linalg.inv(rest[self.bones[last]]) @ rest[self.rig.index[bone]])[:3, 3]
        self.reference = self.pose(None, 0)

    def name(self, clip):
        return next(c for c in self.rig.clips if c.split('|')[-1] == clip)

    def duration(self, clip):
        return self.rig.duration(self.name(clip))

    def pose(self, clip, times):
        world = self.rig.sample(clip and self.name(clip), times)
        P = {name: world[:, i, :3, 3] for name, i in self.bones.items()}
        R = {name: rotation_of(world[:, i]) for name, i in self.bones.items()}
        for leg, (last, offset) in self.feet.items():
            P[f'{leg}_paw'] = (world[:, self.bones[last]] @ np.append(offset, 1))[:, :3]
            if last.endswith('lower'):
                P[f'{leg}_cannon'] = P[f'{leg}_lower'] * 0.26 + P[f'{leg}_paw'] * 0.74
        return P, R


class Target:
    def __init__(self, path):
        rig = Rig(path)
        world = rig.sample(None, 0)[0]
        self.position = np.array([world[rig.index[n], :3, 3] for n in NAMES])
        self.rotation = np.array([rotation_of(world[rig.index[n]]) for n in NAMES])
        self.parents = [AT.get(rig.nodes[rig.parent[rig.index[n]]].get('name'), -1) for n in NAMES]

    def offset(self, name):
        i = AT[name]
        return self.rotation[self.parents[i]].T @ (self.position[i] - self.position[self.parents[i]])


def retarget(source, target, clip, times, height=1.0, plant=None, strides=None):
    """height は胴が基準より高く上がる量の倍率、plant は前足を地面に固定する割合、strides は脚ごとの歩幅の倍率"""
    P, R = source.pose(clip, times)
    P0, R0 = source.reference
    count = len(P['chest'])
    rest = {name: target.position[i] for name, i in AT.items()}
    turn = {name: R[name] @ transpose(R0[name]) for name in R}

    def middle(points, parts):
        return sum(points[p] for p in parts) / len(parts)

    roots = [f'{leg}_upper' for leg in LEGS]
    paws = [f'{leg}_paw' for leg in LEGS]
    scale = (middle(rest, roots) - middle(rest, paws))[1] / (middle(P0, roots) - middle(P0, paws))[0, 1]
    Q = np.zeros((count, len(NAMES), 3, 3))
    X = np.zeros((count, len(NAMES), 3))

    def place(name):
        parent = target.parents[AT[name]]
        X[:, AT[name]] = X[:, parent] + Q[:, parent] @ target.offset(name)

    def follow(name, rotation):
        Q[:, AT[name]] = rotation @ target.rotation[AT[name]]

    shift = (middle(P, roots) - middle(P0, roots)) * scale
    shift[:, 1] = np.where(shift[:, 1] > 0, shift[:, 1] * height, shift[:, 1])
    lift = np.maximum(0, np.min([P[p][:, 1] - P0[p][:, 1] for p in paws], 0)) * scale * (1 - height)
    # 胴の骨は腰と胸の中間の向きにし、その差を腰と胸の骨に受け持たせる
    follow('body', soften(turn['chest'] @ transpose(turn['pelvis']), 0.5) @ turn['pelvis'])
    X[:, 0] = rest['body'] + shift
    for name in ('chest', 'pelvis'):
        place(name)
        follow(name, turn[name])
    for name in ('neck', 'head', 'tail0', 'tail1', 'tail2'):
        place(name)
        follow(name, turn[name])

    for leg in LEGS:
        upper, lower, cannon, paw = (f'{leg}_{part}' for part in PARTS)
        place(upper)
        foot = rest[paw] + (P[paw] - P0[paw]) * scale - np.outer(lift, [0, 1, 0])
        if strides is not None:
            foot[:, 2] += (foot[:, 2] - foot[:-1, 2].mean()) * (strides[LEGS.index(leg)] - 1)
        if plant is not None and leg.startswith('front'):
            foot += (rest[paw] + PLANT_AT - foot) * plant[:, None]
        # 元の骨格との寸法の違いで足先が地面に埋まるのを防ぐ
        foot[:, 1] = np.maximum(foot[:, 1], rest[paw][1])
        shank = between(P0[cannon] - P0[paw], P[cannon] - P[paw])
        heel = foot + shank @ (rest[cannon] - rest[paw])
        # 膝と肘は、元の関節が曲がっている側へ出す
        start = X[:, AT[upper]]
        a, b = (np.linalg.norm(target.offset(n)) for n in (lower, cannon))
        reach = heel - start
        distance = np.clip(np.linalg.norm(reach, axis=-1, keepdims=True), abs(a - b) + 0.01, (a + b) * 0.997)
        reach = unit(reach)
        base = between(rest[cannon] - rest[upper], reach)
        pole = base @ (rest[lower] - rest[upper])
        pole = unit(pole - reach * (pole * reach).sum(-1, keepdims=True))
        along = (a * a - b * b + distance ** 2) / (2 * distance)
        knee = start + reach * along + pole * np.sqrt(np.maximum(0, a * a - along ** 2))
        end = start + reach * distance
        follow(upper, between(base @ (rest[lower] - rest[upper]), knee - start) @ base)
        follow(lower, between(base @ (rest[cannon] - rest[lower]), end - knee) @ base)
        follow(cannon, between(rest[paw] - rest[cannon], foot - end))
        # 接地中は足裏を地面に付け、浮いている間は足先を畳む
        raised = np.clip((foot[:, 1] - rest[paw][1]) / 0.06, 0, 1)
        follow(paw, soften(between(rest[paw] - rest[cannon], foot - end), raised * 0.9))
    return X[:, 0].copy(), Q


def forward(target, root, Q):
    X = np.zeros(Q.shape[:3])
    X[:, 0] = root
    for i, name in enumerate(NAMES):
        if i:
            X[:, i] = X[:, target.parents[i]] + Q[:, target.parents[i]] @ target.offset(name)
    return X


def ground_speeds(target, root, Q, duration):
    """脚ごとの、接地している足が後ろへ流れる速さ (m/s)"""
    X = forward(target, root, Q)[:-1]
    speeds = []
    for leg in LEGS:
        paw = X[:, AT[f'{leg}_paw']]
        speed = -(np.roll(paw[:, 2], -1) - np.roll(paw[:, 2], 1)) * len(paw) / (2 * duration)
        speeds.append(np.median(speed[(paw[:, 1] < paw[:, 1].min() + 0.02) & (speed > 0)]))
    return np.array(speeds)


def loop(source, target, clip, name, begin=0.0, moving=True):
    end = source.duration(clip)
    frames = max(12, round((end - begin) * STEP))
    times = np.linspace(begin, end, frames + 1)
    root, Q = retarget(source, target, clip, times)
    result = {'name': name, 'loop': True, 'duration': end - begin}
    if moving:
        # 前脚と後ろ脚の歩幅が違うと必ずどちらかが滑るため、接地中の速さをそろえる
        strides = np.ones(len(LEGS))
        for _ in range(4):
            speeds = ground_speeds(target, root, Q, result['duration'])
            strides *= np.median(speeds) / speeds
            root, Q = retarget(source, target, clip, times, strides=strides)
    root = root - [1, 0, 1] * (root[:-1].mean(0) - target.position[0])
    if moving:
        speeds = ground_speeds(target, root, Q, result['duration'])
        start = int(np.argmax(forward(target, root, Q)[:-1, AT['frontL_paw'], 2]))
        order = [(start + i) % frames for i in range(frames)] + [start]
        root, Q = root[order], Q[order]
        result['speed'] = round(float(np.median(speeds)), 3)
        print(f'{name}: 接地中の足の速さ {np.round(speeds, 2)} m/s, 1周期 {result["duration"]:.3f}s')
    return {**result, 'root': root, 'rotation': Q}


def action(target, name, parts, height=1.0, plant=None):
    root, Q = None, None
    for source, clip, warp in parts:
        game, origin = np.array(warp, float).T
        times = np.arange(round(game[0] * STEP), round(game[-1] * STEP) + 1) / STEP
        held = None if plant is None else np.clip((plant[1] - times) / (plant[1] - plant[0]), 0, 1)
        r, q = retarget(source, target, clip, PchipInterpolator(game, origin)(np.clip(times, game[0], game[-1])), height, held)
        if root is None:
            root, Q = r, q
            continue
        # 前の部分の終わりとの差を、短い時間で 0 にする
        remain = np.clip(1 - np.arange(len(r)) / STEP / JOIN, 0, 1)
        remain = remain * remain * (3 - 2 * remain)
        r = r + np.outer(remain, root[-1] - r[0])
        gap = Q[-1:] @ transpose(q[:1])
        q = np.stack([soften(np.repeat(gap, len(q), 0)[:, i], remain) for i in range(len(NAMES))], 1) @ q
        root, Q = np.concatenate([root, r[1:]]), np.concatenate([Q, q[1:]])
    # つなぎ目で足先が地面に埋まる分だけ、胴を持ち上げる
    paws = [AT[f'{leg}_paw'] for leg in LEGS]
    sunk = np.max(target.position[paws, 1] - 0.002 - forward(target, root, Q)[:, paws, 1], 1)
    root = root + np.outer(gaussian_filter1d(maximum_filter1d(np.maximum(0, sunk), 5), 1.2, mode='nearest'), [0, 1, 0])
    return {'name': name, 'loop': False, 'duration': (len(root) - 1) / STEP, 'root': root, 'rotation': Q}


def main():
    first, second, wolf, output = sys.argv[1:]
    arctic, low, target = Source(first, ARCTIC), Source(second, QUATERNIUS, QUATERNIUS_FEET), Target(wolf)
    clips = [
        loop(low, target, 'Idle', 'idle', moving=False),
        loop(low, target, 'Walk', 'walk'),
        loop(arctic, target, 'walk', 'trot'),
        loop(arctic, target, 'run', 'run'),
        # 身を沈め (0.5秒まで)、踏み切って (0.62秒)、着地する (0.94秒)。時刻は data/hound.ts に合わせる
        action(target, 'attack', [
            (low, 'Attack', [(0, 0), (0.3, 0.2), (0.5, 0.26)]),
            (low, 'Jump_ToIdle', [(0.5, 0.33), (0.62, 0.42), (0.94, 0.88), (1.25, 1.05), (1.8, 1.33)])
        ], height=0.7, plant=(0.46, 0.56)),
        action(target, 'hitLeft', [(low, 'Idle_HitReact_Left', [(0, 0.02), (0.6, 0.66)])]),
        action(target, 'hitRight', [(low, 'Idle_HitReact_Right', [(0, 0.02), (0.6, 0.66)])]),
        action(target, 'dead', [(arctic, 'death', [(0, 0.05), (1.2, 1.24)])], height=0.45)
    ]
    for clip in clips:
        X = forward(target, clip['root'], clip['rotation'])
        paws = X[:, [AT[f'{leg}_paw'] for leg in LEGS], 1]
        print(f'{clip["name"]}: {clip["duration"]:.2f}s 足先の最低 {paws.min():.3f}m 胴 {clip["root"][:, 1].min():.2f}〜{clip["root"][:, 1].max():.2f}m')
    motion_file.write(output, NAMES, target.parents, target.position, target.rotation, clips)


if __name__ == '__main__':
    main()
