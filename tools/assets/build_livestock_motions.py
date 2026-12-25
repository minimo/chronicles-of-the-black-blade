"""家畜の動きを作る。立つ、草を食べる (鶏はついばむ)、歩く、走るの4つを、基準姿勢から計算で組み立てる。

使い方: python build_livestock_motions.py 種類 モデル.glb 出力.bin
足は地面に着いている間、進む速さと同じ速さで後ろへ送る。歩いたときに足が滑らない。
"""
import sys

import numpy as np
from scipy.interpolate import PchipInterpolator

import motion_file
from gltf_motion import Rig, matrix_to_quat, quat_to_matrix, rotation_of

X, Y, Z = np.eye(3)
RATE = 30
# muzzle: 口先の位置 (上下、前後。m)。graze: 草を食べるときに口先を下ろす高さと、前脚を沈める深さ
# walk と run: 1周期の時間 (秒)、速さ (m/s)、足が着いている割合、足を上げる高さ、体の上下、脚ごとの位相
SPECIES = {
    'cow': {
        'muzzle': (0.92, 1.16), 'graze': (0.1, 0.26), 'breath': 3.6, 'tail': 13,
        'walk': (1.5, 0.78, 0.62, 0.1, 0.012, (0.25, 0.75, 0.0, 0.5)), 'run': (0.58, 3.6, 0.34, 0.2, 0.07, (0.5, 0.62, 0.0, 0.12))
    },
    'sheep': {
        'muzzle': (0.66, 0.62), 'graze': (0.05, 0.11), 'breath': 2.4, 'tail': 9,
        'walk': (0.9, 0.62, 0.6, 0.06, 0.01, (0.25, 0.75, 0.0, 0.5)), 'run': (0.42, 3.2, 0.32, 0.12, 0.06, (0.5, 0.62, 0.0, 0.12))
    },
    'goat': {
        'muzzle': (0.64, 0.56), 'graze': (0.05, 0.12), 'breath': 2.4, 'tail': 16,
        'walk': (0.86, 0.64, 0.6, 0.065, 0.01, (0.25, 0.75, 0.0, 0.5)), 'run': (0.42, 3.2, 0.32, 0.13, 0.06, (0.5, 0.62, 0.0, 0.12))
    },
    'chicken': {
        'muzzle': (0.375, 0.19), 'graze': (0.012, 0.012), 'breath': 1.6, 'tail': 3,
        'walk': (0.56, 0.42, 0.62, 0.045, 0.006, (0.0, 0.5)), 'run': (0.27, 2.1, 0.4, 0.05, 0.012, (0.0, 0.5))
    }
}


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)


def turn(axis, angle):
    """axis まわりの回転。angle は角度 (度) で、時刻の列でもよい"""
    half = np.radians(np.asarray(angle, float))[..., None] / 2
    return quat_to_matrix(np.concatenate([np.broadcast_to(axis, half.shape[:-1] + (3,)) * np.sin(half), np.cos(half)], -1))


def keys(time, *points):
    """(時刻, 値) を通る、行き過ぎない曲線"""
    t, v = zip(*points)
    return PchipInterpolator(t, np.array(v, float))(np.clip(time, t[0], t[-1]))


class Animal:
    def __init__(self, kind, path):
        self.kind = kind
        self.settings = SPECIES[kind]
        rig = Rig(path)
        world = rig.sample(None, 0)[0]
        joints = [i for i in rig.json['skins'][0]['joints']]
        self.names = [rig.nodes[i]['name'] for i in joints]
        at = {node: i for i, node in enumerate(joints)}
        parents = [at.get(rig.parent[i], -1) for i in joints]
        # 親が必ず子より前に来るように並べ直す
        order = []
        while len(order) < len(joints):
            order += [i for i in range(len(joints)) if i not in order and (parents[i] == -1 or parents[i] in order)]
        self.names = [self.names[i] for i in order]
        self.parents = [-1 if parents[i] == -1 else order.index(parents[i]) for i in order]
        self.at = {name: i for i, name in enumerate(self.names)}
        self.rest = np.array([world[joints[i], :3, 3] for i in order])
        self.turned = np.array([rotation_of(world[joints[i]]) for i in order])
        self.branches = [[i] for i in range(len(order))]
        for i in range(len(order) - 1, 0, -1):
            self.branches[self.parents[i]] += self.branches[i]
        if kind == 'chicken':
            self.legs = [[f'leg{side}_{part}' for part in ('upper', 'lower', 'foot')] for side in 'LR']
        else:
            self.legs = [[f'{end}{side}_{part}' for part in ('upper', 'lower', 'cannon', 'hoof')] for end in ('front', 'hind') for side in 'LR']

    def start(self, count):
        return np.tile(self.rest[0], (count, 1)), np.tile(self.turned, (count, 1, 1, 1))

    def forward(self, root, R):
        P = np.zeros(R.shape[:3])
        P[:, 0] = root
        for i, parent in enumerate(self.parents):
            if parent >= 0:
                P[:, i] = P[:, parent] + (R[:, parent] @ self.turned[parent].T) @ (self.rest[i] - self.rest[parent])
        return P

    def rotate(self, R, name, rotation):
        """骨を、付いている物ごとモデル座標の軸で回す"""
        for i in self.branches[self.at[name]]:
            R[:, i] = rotation @ R[:, i]

    def plant(self, root, R, leg, shift, bend=0.0):
        """足先を、基準の位置から shift だけ動かした所へ届かせる。bend は足首から先を後ろへ折る角度 (度)"""
        bones = [self.at[n] for n in leg]
        upper, lower, ankle = bones[:3]
        bend = np.broadcast_to(np.asarray(bend, float), (len(R),))
        toe = self.rest[bones[-1]] + shift
        # 足首から先は、付け根から見た脚の振れに合わせて傾ける
        line = toe - self.forward(root, R)[:, upper]
        rest = self.rest[bones[-1]] - self.rest[upper]
        sweep = np.degrees(np.arctan2(-line[:, 2], -line[:, 1]) - np.arctan2(-rest[2], -rest[1])) if len(bones) > 3 else 0
        folded = turn(X, bend + sweep)
        # 蹄は足首よりさらに少し折る
        tip = self.rest[bones[-1]] - self.rest[ankle]
        goal = toe - folded @ tip
        P = self.forward(root, R)
        a, b = np.linalg.norm(self.rest[lower] - self.rest[upper]), np.linalg.norm(self.rest[ankle] - self.rest[lower])
        first = P[:, upper]
        reach = goal - first
        distance = np.clip(np.linalg.norm(reach, axis=-1, keepdims=True), abs(a - b) + 0.004, (a + b) * 0.9985)
        reach = unit(reach)
        # 基準姿勢で膝の出ている側へ曲げる
        ahead = np.sign(np.cross(self.rest[lower] - self.rest[upper], self.rest[ankle] - self.rest[lower])[0]) * -1
        pole = np.broadcast_to(Z * ahead, reach.shape)
        pole = unit(pole - reach * (pole * reach).sum(-1, keepdims=True))
        along = (a * a - b * b + distance ** 2) / (2 * distance)
        knee = first + reach * along + pole * np.sqrt(np.maximum(0, a * a - along ** 2))
        end = first + reach * distance
        for index, old, new in ((upper, P[:, lower] - first, knee - first), (lower, P[:, ankle] - P[:, lower], end - knee)):
            old, new = unit(old), unit(new)
            axis = np.cross(old, new)
            angle = np.degrees(np.arctan2(np.linalg.norm(axis, axis=-1), (old * new).sum(-1)))
            R[:, index] = turn(unit(axis), angle) @ R[:, index]
        R[:, ankle] = folded @ self.turned[ankle]
        if len(bones) > 3:
            R[:, bones[3]] = turn(X, bend * 1.35) @ self.turned[bones[3]]
        return np.linalg.norm(goal - first, axis=-1) / (a + b)

    def muzzle(self, root, R):
        height, ahead = self.settings['muzzle']
        head = self.at['head']
        return self.forward(root, R)[:, head] + (R[:, head] @ self.turned[head].T) @ (np.array([0, height, ahead]) - self.rest[head])

    def clip(self, name, duration, root, R, **more):
        root[-1], R[-1] = root[0], R[0]
        return {'name': name, 'loop': True, 'duration': duration, 'root': root, 'rotation': R, **more}


def wave(time, period, lag=0.0):
    return np.sin((time / period + lag) * 2 * np.pi)


def idle(animal):
    """息をし、ときどき辺りを見て、尾を振る。鶏は首を素早く動かして止める"""
    breath_time = animal.settings['breath']
    duration = breath_time * 2
    time = np.arange(round(duration * RATE) + 1) / RATE
    root, R = animal.start(len(time))
    breath = wave(time, breath_time)
    size = animal.rest[0][1]
    root[:, 1] += breath * size * 0.006
    if animal.kind == 'chicken':
        look = keys(time, (0, 0), (0.4, 0), (0.5, 34), (1.2, 34), (1.3, -8), (1.9, -8), (2.0, -38), (2.6, -38), (2.72, 0), (duration, 0))
        tilt = keys(time, (0, 0), (0.7, 0), (0.8, 14), (1.2, 14), (1.3, 0), (duration, 0))
        animal.rotate(R, 'neck', turn(Y, look * 0.35))
        animal.rotate(R, 'head', turn(Y, look * 0.65) @ turn(Z, tilt))
    else:
        look = wave(time, duration)
        animal.rotate(R, 'neck', turn(Y, look * 5) @ turn(X, 3 + breath * 1.2))
        animal.rotate(R, 'head', turn(Y, look * 7) @ turn(X, 2 + breath * 1.5))
    swish = keys(time, (0, 0), (duration * 0.3, 0), (duration * 0.4, 1), (duration * 0.5, -0.9), (duration * 0.6, 0.7), (duration * 0.72, 0), (duration, 0)) * animal.settings['tail']
    lagged = np.roll(swish, 4)
    if animal.kind == 'cow':
        # 牛の尾は垂れているので、前後の軸で左右へ振る
        animal.rotate(R, 'tail', turn(Z, swish))
        animal.rotate(R, 'tail1', turn(Z, lagged * 1.6))
    else:
        animal.rotate(R, 'tail', turn(Y, swish))
        animal.rotate(R, 'tail1', turn(Y, lagged))
    for leg in animal.legs:
        animal.plant(root, R, leg, np.zeros(3))
    return animal.clip('idle', duration, root, R)


def lowered(animal, root, R, amount, bow, sink):
    """首を amount (度) だけ下げる。胸から頭まで分けて曲げる。前の脚を沈める"""
    root[:, 1] -= sink * bow * 0.5
    if animal.kind == 'chicken':
        animal.rotate(R, 'body', turn(X, 46 * bow))
        animal.rotate(R, 'neck', turn(X, amount * 0.5))
        animal.rotate(R, 'neck1', turn(X, amount * 0.35))
        animal.rotate(R, 'head', turn(X, amount * -0.1))
        animal.rotate(R, 'tail', turn(X, -10 * bow))
        return
    animal.rotate(R, 'chest', turn(X, 22 * bow))
    animal.rotate(R, 'neck', turn(X, amount * 0.52))
    animal.rotate(R, 'neck1', turn(X, amount * 0.3))
    animal.rotate(R, 'head', turn(X, amount * -0.12))


def reach_down(animal, height, sink):
    """口先が height に届く首の角度"""
    best = None
    for amount in np.linspace(0, 150, 301):
        root, R = animal.start(1)
        lowered(animal, root, R, np.array([amount]), np.ones(1), sink)
        level = animal.muzzle(root, R)[0, 1]
        if best is None or abs(level - height) < best[0]:
            best = (abs(level - height), amount, level)
    return best[1], best[2]


def graze(animal):
    """頭を下ろしたまま、草をむしる。鶏は続けざまに地面をつつく"""
    height, sink = animal.settings['graze']
    amount, level = reach_down(animal, height, sink)
    if animal.kind == 'chicken':
        duration = 3.2
        time = np.arange(round(duration * RATE) + 1) / RATE
        root, R = animal.start(len(time))
        down = keys(time, (0, 0.55), (0.12, 1), (0.24, 0.55), (0.42, 0.55), (0.52, 1), (0.64, 0.6), (0.74, 1), (0.88, 0.5), (1.3, 0.5), (1.42, 0.08), (2.0, 0.08), (2.2, 0.55), (2.6, 0.55), (2.7, 1), (2.84, 0.55), (duration, 0.55))
        lowered(animal, root, R, amount * down, down * 0.7 + 0.3, sink)
        side = keys(time, (0, 0), (0.3, 0), (0.42, 10), (0.9, 10), (1.3, -8), (1.5, -26), (1.95, -26), (2.2, -6), (duration, 0))
        animal.rotate(R, 'neck', turn(Y, side))
    else:
        duration = animal.settings['breath'] * 1.8
        time = np.arange(round(duration * RATE) + 1) / RATE
        root, R = animal.start(len(time))
        tear = np.maximum(0, wave(time, duration / 5)) ** 2
        lowered(animal, root, R, amount - tear * 5, np.ones(len(time)), sink)
        animal.rotate(R, 'neck', turn(Y, wave(time, duration) * 9))
        animal.rotate(R, 'head', turn(X, tear * -7 + wave(time, duration / 10) * 1.2))
        swish = keys(time, (0, 0), (duration * 0.2, 1), (duration * 0.32, -1), (duration * 0.44, 0.5), (duration * 0.55, 0), (duration, 0)) * animal.settings['tail']
        axis = Z if animal.kind == 'cow' else Y
        animal.rotate(R, 'tail', turn(axis, swish))
        animal.rotate(R, 'tail1', turn(axis, np.roll(swish, 4)))
    for i, leg in enumerate(animal.legs):
        # 前脚は前後に少し開いて踏ん張る
        spread = 0.0 if animal.kind == 'chicken' or i > 1 else animal.rest[0][1] * (0.13 if i == 0 else -0.06)
        animal.plant(root, R, leg, Z * spread)
    print(f'  口先 {level:.3f} (狙い {height}) 首 {amount:.0f}度')
    return animal.clip('graze', duration, root, R)


def gait(animal, name):
    duration, speed, duty, lift, bounce, phases = animal.settings[name]
    count = max(12, round(duration * RATE * 1.4))
    phase = np.arange(count + 1) / count
    root, R = animal.start(count + 1)
    running = name == 'run'
    length = speed * duration * duty
    bird = animal.kind == 'chicken'
    swing = np.sin(phase * 4 * np.pi) if not running or bird else np.sin(phase * 2 * np.pi)
    root[:, 1] += swing * bounce - (animal.rest[0][1] * (0.07 if running else 0.045))
    if running and not bird:
        # 前後の脚を交互に使い、背を反らせて跳ねる
        rock = np.sin(phase * 2 * np.pi + 1.1)
        animal.rotate(R, 'body', turn(X, rock * 4.5))
        animal.rotate(R, 'pelvis', turn(X, rock * -7))
        animal.rotate(R, 'neck', turn(X, 10 - rock * 7))
        animal.rotate(R, 'tail', turn(X, 26 if animal.kind == 'cow' else 0) @ turn(Z, np.sin(phase * 2 * np.pi) * 9))
    elif bird:
        side = np.sin(phase * 2 * np.pi)
        animal.rotate(R, 'body', turn(Z, side * 3.5) @ turn(X, 9 if running else 2))
        # 首を前へ突き出しては止め、体が追いつくのを待つ
        thrust = keys((phase * 2 + 0.2) % 1, (0, -1), (0.28, 1), (1, -1)) * (11 if not running else 7)
        animal.rotate(R, 'neck', turn(X, thrust + (6 if running else 0)))
        animal.rotate(R, 'neck1', turn(X, thrust * 0.4))
        animal.rotate(R, 'head', turn(X, -thrust * 1.4 - (12 if running else 0)))
    else:
        side = np.sin(phase * 2 * np.pi)
        animal.rotate(R, 'body', turn(Z, side * 1.1))
        animal.rotate(R, 'pelvis', turn(Y, side * 2.4))
        nod = np.sin(phase * 4 * np.pi + 0.9)
        animal.rotate(R, 'neck', turn(X, 6 + nod * 2.6))
        animal.rotate(R, 'head', turn(X, 2 - nod * 1.6))
        animal.rotate(R, 'tail', turn(Z, side * 4))
        animal.rotate(R, 'tail1', turn(Z, np.sin(phase * 2 * np.pi - 0.8) * 6))
    stretch = []
    for i, (leg, offset) in enumerate(zip(animal.legs, phases)):
        t = (phase + offset) % 1
        standing = t < duty
        s = np.clip((t - duty) / (1 - duty), 0, 1)
        # 着いている間は同じ速さで後ろへ、離れたら弧を描いて前へ戻す
        z = np.where(standing, length * (0.5 - t / duty), length * (-0.5 + s * s * (3 - 2 * s)))
        roll = lift * 0.3
        y = np.where(standing, keys(t, (0, 0), (duty * 0.6, 0), (duty, roll), (1.01, roll)), np.sin(np.pi * s ** 0.8) * lift + roll * (1 - s) ** 2)
        hind = not bird and i > 1
        fold = 48 if bird else ({True: 42, False: 58} if running else {True: 26, False: 36})[hind]
        bend = np.where(standing, keys(t, (0, -5), (duty * 0.6, 0), (duty, 16), (1.01, 16)), keys(s, (0, 16), (0.35, fold), (0.8, 4), (1, -5)))
        stretch.append(animal.plant(root, R, leg, np.stack([np.zeros_like(z), y, z], 1), bend).max())
    print(f'  {name} 脚の伸び {np.round(stretch, 2)}')
    return animal.clip(name, duration, root, R, speed=speed)


def main():
    kind, model, output = sys.argv[1:]
    animal = Animal(kind, model)
    print(kind, len(animal.names), '本の骨')
    clips = [idle(animal), graze(animal), gait(animal, 'walk'), gait(animal, 'run')]
    for clip in clips:
        P = animal.forward(clip['root'], clip['rotation'])
        toes = P[:, [animal.at[leg[-1]] for leg in animal.legs], 1] - animal.rest[animal.at[animal.legs[0][-1]], 1]
        print(f'  {clip["name"]}: {clip["duration"]:.2f}s 足先の高さ {toes.min():.3f}〜{toes.max():.3f} 最も低い骨 {P[..., 1].min():.3f}')
    motion_file.write(output, animal.names, animal.parents, animal.rest, animal.turned, clips)


if __name__ == '__main__':
    main()
