"""大型の獣「青銅喰い」の動きを作る。

使い方: python build_beast_motions.py 熊.glb beast.glb 出力.bin 部位の位置.json
歩き、駆け足、立ち姿は熊の動きを下地にする。攻撃、咆哮、転倒は、立ち姿から体の各部を時刻ごとに動かして作り、
足は地面に残したまま脚を曲げ直す。当たり判定に使う部位の位置も、同じ動きから書き出す。
"""
import json
import sys

import numpy as np
from scipy.interpolate import PchipInterpolator

import motion_file
from gltf_motion import Rig, matrix_to_quat, quat_to_matrix, rotation_of

SIDES = ('L', 'R')
SPINE = ['hips', 'spine2', 'spine_03', 'spine_04', 'chest', 'neck_01', 'neck1', 'head', 'jaw_01', 'jaw']
LEGS = {f'{end}{side}': [f'{end}{part}{side}' for part in ('Upr', 'Lwr', 'Horselink', 'Foot', 'Toe')] for end in ('front', 'rear') for side in SIDES}
TAIL = [f'tail_{i}' for i in range(9)]
NAMES = [*SPINE, *(bone for leg in LEGS.values() for bone in leg), *TAIL]
AT = {name: i for i, name in enumerate(NAMES)}
# 描画側の名前と、熊の元の名前の違い
ORIGINAL = {'frontUprL': 'clavicle.L', 'frontUprR': 'clavicle.R', 'rearHorselinkR': 'rearLeg.R_03'}
STEP, LOOP_STEP, PART_STEP = 60, 30, 20
X, Y, Z = np.eye(3)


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


class Beast:
    def __init__(self, bear_path, beast_path):
        self.bear = Rig(bear_path)
        model = Rig(beast_path)
        world = model.sample(None, 0)[0]
        self.rest_position = np.array([world[model.index[n], :3, 3] for n in NAMES])
        self.rest_rotation = np.array([rotation_of(world[model.index[n]]) for n in NAMES])
        self.parents = [AT.get(model.nodes[model.parent[model.index[n]]].get('name'), -1) for n in NAMES]
        self.offsets = [
            None if p < 0 else self.rest_rotation[p].T @ (self.rest_position[i] - self.rest_position[p]) for i, p in enumerate(self.parents)
        ]
        self.branches = [[i] for i in range(len(NAMES))]
        for i in range(len(NAMES) - 1, 0, -1):
            self.branches[self.parents[i]] += self.branches[i]
        self.scale = self.rest_position[AT['hips'], 1] / 0.869
        self.bones = {n: self.bear.index[self.original(n)] for n in NAMES if not n.startswith('tail_')}

    def original(self, name):
        if name in ORIGINAL:
            return ORIGINAL[name]
        return name if name in self.bear.index else name[:-1] + '.' + name[-1]

    def pose(self, clip, times):
        """熊の動きを、根元の位置と全身の向き (モデル座標) で返す"""
        world = self.bear.sample(clip, times)
        reference = self.bear.sample(None, 0)[0]
        R = np.tile(self.rest_rotation, (len(times), 1, 1, 1))
        for name, node in self.bones.items():
            R[:, AT[name]] = rotation_of(world[:, node]) @ rotation_of(reference[node]).T @ self.rest_rotation[AT[name]]
        root = world[:, self.bones['hips'], :3, 3] * self.scale
        for name in TAIL:
            parent = self.parents[AT[name]]
            R[:, AT[name]] = R[:, parent] @ self.rest_rotation[parent].T @ self.rest_rotation[AT[name]]
        return root, R

    def forward(self, root, R):
        P = np.zeros(R.shape[:3])
        P[:, 0] = root
        for i, parent in enumerate(self.parents):
            if parent >= 0:
                P[:, i] = P[:, parent] + R[:, parent] @ self.offsets[i]
        return P

    def rotate(self, R, name, rotation):
        """骨を、付いている物ごとモデル座標の軸で回す。相対値へ換算し直すと誤差が積もるので、子孫を直接回す"""
        for i in self.branches[AT[name]]:
            R[:, i] = rotation @ R[:, i]

    def plant(self, root, R, leg, wrist, foot, weight=1.0):
        """手首 (後ろ脚は踵) を wrist へ届かせ、足の向きを foot にする。weight は従う割合"""
        upper, lower, end, paw, toe = (AT[n] for n in LEGS[leg])
        P = self.forward(root, R)
        weight = np.broadcast_to(np.asarray(weight, float), (len(R),))[:, None]
        goal = P[:, end] * (1 - weight) + wrist * weight
        a, b = np.linalg.norm(self.offsets[lower]), np.linalg.norm(self.offsets[end])
        start = P[:, upper]
        reach = goal - start
        distance = np.clip(np.linalg.norm(reach, axis=-1, keepdims=True), abs(a - b) + 0.05, (a + b) * 0.998)
        reach = unit(reach)
        # 前脚の肘は後ろへ、後ろ脚の膝は前へ曲がる
        side = -1 if leg.startswith('front') else 1
        forward = unit(R[:, AT['hips']] @ self.rest_rotation[0].T @ Z) * side
        pole = P[:, lower] - start
        pole = unit(pole - reach * (pole * reach).sum(-1, keepdims=True)) + forward * 0.35
        pole = unit(pole - reach * (pole * reach).sum(-1, keepdims=True))
        along = (a * a - b * b + distance ** 2) / (2 * distance)
        knee = start + reach * along + pole * np.sqrt(np.maximum(0, a * a - along ** 2))
        tip = start + reach * distance
        before = R[:, [end, paw, toe]].copy()
        for index, old, new in ((upper, P[:, lower] - start, knee - start), (lower, P[:, end] - P[:, lower], tip - knee)):
            old, new = unit(old), unit(new)
            axis = np.cross(old, new)
            angle = np.degrees(np.arctan2(np.linalg.norm(axis, axis=-1), (old * new).sum(-1)))
            R[:, index] = turn(unit(axis), angle) @ R[:, index]
        for k, index in enumerate((end, paw, toe)):
            q, g = matrix_to_quat(before[:, k]), matrix_to_quat(np.broadcast_to(foot[k], before[:, k].shape))
            g = g * np.where((q * g).sum(-1, keepdims=True) < 0, -1, 1)
            R[:, index] = quat_to_matrix(unit(q * (1 - weight) + g * weight))

    def sway(self, R, yaw, pitch):
        """尾を曲げる。yaw と pitch は (時刻, 骨) の角度 (度) で、付け根から順に積み重なる"""
        for i, name in enumerate(TAIL):
            self.rotate(R, name, turn(Y, yaw[:, i]) @ turn(X, pitch[:, i]))


def tail_wave(time, period, amount, lag=0.075, drop=2.2):
    """付け根の揺れが先へ遅れて伝わる"""
    phase = (time[:, None] / period - np.arange(len(TAIL)) * lag) * 2 * np.pi
    return np.sin(phase) * amount, np.full((len(time), len(TAIL)), drop) * np.linspace(1.4, -1.0, len(TAIL)) + np.sin(phase * 2) * amount * 0.18


def stand(beast):
    """足をそろえて立つ基準の姿勢"""
    root, R = beast.pose('idle', np.array([0.0]))
    P = beast.forward(root, R)
    feet = {}
    for leg, bones in LEGS.items():
        wrist = P[0, AT[bones[2]]].copy()
        rest = beast.rest_position[AT[bones[2]]]
        side = 1 if leg.endswith('L') else -1
        feet[leg] = (np.array([side * max(abs(rest[0]), 0.6), rest[1], wrist[2]]), beast.rest_rotation[[AT[b] for b in bones[2:]]])
    return root[0], R[0], feet


def gait(beast, name, clip, duration, amount):
    """熊の歩きと駆け足。歩く速さは、接地している足が後ろへ送られる速さから求める"""
    length = beast.bear.duration(clip)
    count = round(duration * LOOP_STEP)
    ratio = np.arange(count + 1) / count
    root, R = beast.pose(clip, ratio * length)
    root[:, 0] -= root[:-1, 0].mean()
    time = ratio * duration
    beast.sway(R, *tail_wave(time, duration, amount))
    P = beast.forward(root, R)
    # 最も低い足が地面の高さに来るよう、体の高さを合わせる
    toes = np.array([P[:, AT[bones[4]], 1] - beast.rest_position[AT[bones[4]], 1] for bones in LEGS.values()])
    root[:, 1] -= np.median(np.sort(toes, 0)[0])
    for leg, bones in LEGS.items():
        P = beast.forward(root, R)
        low = np.minimum(0, P[:, AT[bones[4]], 1] - beast.rest_position[AT[bones[4]], 1])
        beast.plant(root, R, leg, P[:, AT[bones[2]]] - np.outer(low, Y), np.swapaxes(R[:, [AT[b] for b in bones[2:]]], 0, 1))
    P = beast.forward(root, R)
    speeds = []
    for bones in LEGS.values():
        paw = P[:, AT[bones[3]]]
        speed = -np.gradient(paw[:, 2], time)
        speeds.append(np.median(speed[(paw[:, 1] < np.percentile(paw[:, 1], 45)) & (speed > 0)]))
    root[-1], R[-1] = root[0], R[0]
    return {'name': name, 'loop': True, 'duration': duration, 'speed': round(float(np.median(speeds)), 2), 'root': root, 'rotation': R}


def authored(beast, name, duration, build, loop=False, base=None):
    """立ち姿から始める動き。build(時刻, 体を動かす道具) が、各部の動きを決める"""
    rate = LOOP_STEP if loop else STEP
    count = round(duration * rate)
    time = np.arange(count + 1) / rate
    root0, R0, feet = base or stand(beast)
    root = np.tile(root0, (count + 1, 1))
    R = np.tile(R0, (count + 1, 1, 1, 1))
    plan = build(time)
    root = root + np.stack([np.broadcast_to(np.asarray(v, float), time.shape) for v in plan.get('root', (0, 0, 0))], 1)
    for bone, axis, angle in plan.get('turns', ()):
        beast.rotate(R, bone, turn(axis, np.broadcast_to(np.asarray(angle, float), time.shape)))
    beast.sway(R, *plan['tail'])
    for leg, (home, foot) in feet.items():
        move = plan.get('feet', {}).get(leg, {})
        shift = np.stack([np.broadcast_to(np.asarray(v, float), time.shape) for v in move.get('shift', (0, 0, 0))], 1)
        pitch = np.broadcast_to(np.asarray(move.get('pitch', 0.0), float), time.shape)
        roll = np.broadcast_to(np.asarray(move.get('roll', 0.0), float), time.shape)
        placed = [turn(X, pitch) @ turn(Z, roll) @ f for f in foot]
        beast.plant(root, R, leg, home + shift, placed, move.get('weight', plan.get('grip', 1.0)))
    if loop:
        root[-1], R[-1] = root[0], R[0]
    return {'name': name, 'loop': loop, 'duration': duration, 'root': root, 'rotation': R}


def idle(time):
    breath = np.sin(time / 4.2 * 2 * np.pi)
    look = np.sin(time / 4.2 * 2 * np.pi + 0.8)
    return {
        'root': (look * 0.02, breath * 0.022, 0),
        'turns': [('chest', X, breath * 1.1), ('neck_01', Y, look * 3.5), ('head', X, 3 + breath * 1.6), ('head', Y, look * 4), ('jaw_01', X, 2 + breath * 1.5)],
        'tail': tail_wave(time, 4.2, 4.2)
    }


def swipe(side):
    """片方の前脚を外へ引き、体をひねりながら前を薙ぐ。side が 1 なら左の前脚"""
    leg, other = ('frontL', 'frontR') if side > 0 else ('frontR', 'frontL')

    def build(time):
        body = keys(time, (0, 0), (0.62, 1), (0.8, 0.9), (1.02, -0.85), (1.2, -1), (1.95, 0))
        lift = keys(time, (0, 0), (0.22, 0.4), (0.62, 1.5), (0.8, 1.46), (0.9, 0.95), (1.02, 0.5), (1.14, 0.34), (1.42, 0.1), (1.6, 0), (1.95, 0))
        rear = keys(time, (0, 0), (0.3, 0.2), (0.62, 1), (0.8, 0.95), (1.0, -0.45), (1.25, -0.3), (1.95, 0))
        across = keys(time, (0, 0), (0.3, 0.22), (0.62, 0.72), (0.8, 0.78), (0.91, 0.1), (1.02, -1.0), (1.14, -1.28), (1.42, -0.62), (1.6, -0.1), (1.95, 0))
        ahead = keys(time, (0, 0), (0.3, -0.1), (0.62, -0.18), (0.8, 0.12), (0.91, 0.92), (1.02, 0.86), (1.14, 0.55), (1.42, 0.2), (1.6, 0), (1.95, 0))
        tail = np.outer(-body * side, np.linspace(1.5, 5.5, len(TAIL)))
        return {
            'root': (-body * side * 0.2, keys(time, (0, 0), (0.62, -0.12), (0.95, -0.2), (1.2, -0.16), (1.95, 0)), keys(time, (0, 0), (0.62, -0.26), (0.95, 0.24), (1.25, 0.2), (1.95, 0))),
            'turns': [
                ('hips', X, -9 * rear), ('spine_03', X, -9 * rear), ('hips', Y, body * side * 9), ('spine_03', Y, body * side * 11), ('spine_03', Z, -body * side * 5), ('chest', Y, body * side * 9),
                ('neck_01', Y, -body * side * 10), ('neck1', X, keys(time, (0, 0), (0.62, 10), (0.95, 10), (1.95, 0))), ('head', Y, -body * side * 10),
                ('jaw_01', X, keys(time, (0, 2), (0.6, 14), (0.95, 26), (1.3, 10), (1.95, 2)))
            ],
            'feet': {
                leg: {'shift': (across * side, lift, ahead), 'pitch': keys(time, (0, 0), (0.62, 38), (0.86, -12), (1.14, 12), (1.6, 0), (1.95, 0)), 'roll': keys(time, (0, 0), (0.62, 26), (0.95, 4), (1.6, 0), (1.95, 0)) * side},
            },
            'tail': (tail, tail_wave(time, 4.2, 0)[1])
        }
    return build


def paw_ground(time):
    """頭を低く構え、右の前脚で地面を掻いてから突進する"""
    crouch = keys(time, (0, 0), (0.45, 1), (1.0, 1), (1.15, 1.25))
    scrape = keys(time, (0, 0), (0.2, 0.25), (0.4, 0.42), (0.62, -0.42), (0.8, 0.1), (1.0, -0.05), (1.15, 0))
    return {
        'root': (0, -0.24 * crouch, -0.2 * crouch),
        'turns': [
            ('spine_03', X, 5 * crouch), ('chest', X, 4 * crouch), ('neck_01', X, 16 * crouch), ('neck1', X, 10 * crouch), ('head', X, -16 * crouch),
            ('head', Z, keys(time, (0, 0), (0.45, -5), (0.75, 6), (1.15, 0))), ('jaw_01', X, 2 + 10 * crouch)
        ],
        'feet': {'frontR': {'shift': (0, keys(time, (0, 0), (0.2, 0.3), (0.4, 0.14), (0.5, 0.02), (0.62, 0.02), (0.72, 0.16), (0.85, 0), (1.15, 0)), scrape), 'pitch': keys(time, (0, 0), (0.3, -22), (0.62, 30), (0.85, 0), (1.15, 0))}},
        'tail': (tail_wave(time, 0.9, 5)[0], tail_wave(time, 0.9, 0)[1] + np.outer(crouch, np.linspace(4, -1, len(TAIL))))
    }


def skid(time):
    """前脚を突っ張って止まり、体勢を戻す"""
    brace = keys(time, (0, 0.7), (0.22, 1), (0.6, 0.8), (1.25, 0))
    front = keys(time, (0, 0.35), (0.25, 0.55), (0.7, 0.4), (0.95, 0.1), (1.25, 0))
    lift = lambda a, b: keys(time, (0, 0), (a, 0), ((a + b) / 2, 0.14), (b, 0), (1.25, 0))
    return {
        'root': (0, -0.26 * brace, keys(time, (0, 0.1), (0.25, -0.2), (0.7, -0.12), (1.25, 0))),
        'turns': [('hips', X, 5 * brace), ('chest', X, -6 * brace), ('neck_01', X, 10 * brace), ('head', X, -8 * brace), ('jaw_01', X, 2 + 16 * brace)],
        'feet': {'frontL': {'shift': (0, lift(0.62, 0.95), front)}, 'frontR': {'shift': (0, lift(0.8, 1.2), front)}, 'rearL': {'shift': (0, 0, 0.12 * brace)}, 'rearR': {'shift': (0, 0, 0.12 * brace)}},
        'tail': (tail_wave(time, 1.25, 5)[0], tail_wave(time, 1.25, 0)[1] + np.outer(brace, np.linspace(3, -1, len(TAIL))))
    }


def tail_sweep(time):
    """尾を右へ引いてから、体の後ろを左まで大きく薙ぐ。付け根から先へ勢いが遅れて伝わる"""
    base = lambda t: keys(t, (-1, 0), (0, 0), (0.68, -1), (0.84, -1), (1.16, 1.15), (1.3, 1.2), (2.1, 0), (3, 0))
    yaw = np.stack([base(time - i * 0.022) * (9 + i * 1.7) for i in range(len(TAIL))], 1)
    raised = keys(time, (0, 0), (0.6, 1), (0.85, 0.55), (1.2, 0.35), (2.1, 0))
    twist = keys(time, (0, 0), (0.68, -1), (0.84, -0.9), (1.16, 1), (1.35, 0.9), (2.1, 0))
    return {
        'root': (twist * 0.16, keys(time, (0, 0), (0.68, -0.2), (1.1, -0.26), (2.1, 0)), keys(time, (0, 0), (0.68, 0.1), (1.16, -0.08), (2.1, 0))),
        'turns': [
            ('hips', Y, twist * 11), ('hips', Z, twist * 4), ('spine_03', Y, -twist * 6), ('chest', Y, -twist * 5),
            ('neck_01', Y, keys(time, (0, 0), (0.6, 26), (0.95, 10), (1.3, -16), (2.1, 0))), ('head', Y, keys(time, (0, 0), (0.6, 24), (0.95, 8), (1.3, -14), (2.1, 0))),
            ('jaw_01', X, keys(time, (0, 2), (0.9, 18), (2.1, 2)))
        ],
        'tail': (yaw, tail_wave(time, 4.2, 0)[1] - np.outer(raised, np.linspace(5, -1.5, len(TAIL))))
    }


def roar(time):
    """息を吸って身を沈め、首を突き出して吼える"""
    inhale = keys(time, (0, 0), (0.62, 1), (0.8, 0.2), (1.0, 0), (2.9, 0))
    out = keys(time, (0, 0), (0.62, 0), (0.86, 1), (2.05, 0.92), (2.9, 0))
    shake = np.sin(time * 2 * np.pi * 5.2) * out
    return {
        'root': (0, -0.2 * inhale + 0.06 * out, -0.3 * inhale + 0.14 * out),
        'turns': [
            ('spine_03', X, 6 * inhale - 6 * out), ('chest', X, 5 * inhale - 9 * out), ('neck_01', X, 20 * inhale - 18 * out), ('neck1', X, 12 * inhale - 12 * out),
            ('head', X, 14 * inhale - 2 * out), ('head', Y, shake * 3.2), ('head', Z, shake * 4), ('jaw_01', X, 2 + 40 * out + shake * 2)
        ],
        'tail': (tail_wave(time, 2.9, 6)[0], tail_wave(time, 2.9, 0)[1] + np.outer(out, np.linspace(5, -2, len(TAIL))))
    }


def flinch(time):
    hit = keys(time, (0, 0), (0.12, 1), (0.3, 0.7), (0.75, 0))
    return {
        'root': (0.12 * hit, -0.14 * hit, -0.16 * hit),
        'turns': [('chest', Y, -7 * hit), ('chest', Z, -4 * hit), ('neck_01', X, -10 * hit), ('head', Y, -14 * hit), ('head', Z, 10 * hit), ('jaw_01', X, 2 + 24 * hit)],
        'tail': (np.outer(hit, np.linspace(2, 6, len(TAIL))), tail_wave(time, 4.2, 0)[1])
    }


def fall(time, down, rise=None):
    """左へ横倒しになる。rise を渡すと、もがいてから起き上がる"""
    lying = keys(time, (0, 0), (0.28, 0.1), (down, 1), (9, 1)) if rise is None else keys(time, (0, 0), (0.28, 0.1), (down, 1), (rise[0], 1), (rise[1], 0))
    bounce = keys(time, (0, 0), (down, 0), (down + 0.09, 0.06), (down + 0.22, 0), (9, 0))
    effort = np.zeros_like(time) if rise is None else keys(time, (0, 0), (down + 0.15, 0), (down + 0.5, 1), (rise[0], 1), (rise[0] + 0.3, 0), (9, 0))
    struggle = effort * np.sin(time * 2 * np.pi * 1.1)
    settle = keys(time, (0, 0), (down, 0), (down + 0.5, 1), (9, 1)) if rise is None else keys(time, (0, 0), (down, 0), (down + 0.4, 0.5), (rise[0], 0.4), (rise[1], 0))
    grip = 1 - keys(time, (0, 0), (0.3, 0), (down, 1), (9, 1)) if rise is None else 1 - keys(time, (0, 0), (0.3, 0), (down, 1), (rise[0] + 0.15, 1), (rise[1] - 0.1, 0), (9, 0))
    fold = lying * 1.0
    legs = []
    # 上になった右の脚は大きく、下敷きの左の脚は小さく、時期をずらして宙を掻く
    for leg, k, phase in (('frontL', 0.45, 0.35), ('frontR', 1.0, 0.0), ('rearL', 0.4, 0.8), ('rearR', 0.95, 0.5)):
        front = leg.startswith('front')
        kick = effort * k * np.sin((time * 1.15 + phase) * 2 * np.pi)
        bend = effort * k * np.sin((time * 1.15 + phase - 0.2) * 2 * np.pi)
        legs += [(LEGS[leg][0], X, (-32 if front else 26) * fold + kick * 25), (LEGS[leg][1], X, (38 if front else -20) * fold + bend * (22 if front else -22)), (LEGS[leg][0], Z, (14 if leg.endswith('R') else -6) * fold)]
    return {
        'root': (0.75 * lying, -0.92 * lying + bounce + effort * 0.018 * np.sin(time * 2 * np.pi * 0.9), -0.1 * lying),
        'turns': [
            ('hips', Z, -80 * lying), ('spine_03', Y, 5 * lying), ('neck_01', Z, -4 * settle + struggle * 5), ('neck_01', Y, 8 * lying + struggle * 6), ('head', Z, -7 * settle), ('head', Y, struggle * 7),
            ('jaw_01', X, 2 + 16 * lying), *legs
        ],
        'grip': grip,
        'tail': (np.outer(lying, np.linspace(0, 2, len(TAIL))) + np.outer(np.broadcast_to(struggle, time.shape), np.linspace(1, 5, len(TAIL))), tail_wave(time, 4.2, 0)[1] * (1 - lying)[:, None])
    }


def beast_tip(beast, clip):
    """尾の先に付いた錘の中心"""
    last = AT[TAIL[-1]]
    P = beast.forward(clip['root'], clip['rotation'])
    return P[:, last] + (clip['rotation'][:, last] @ beast.rest_rotation[last].T) @ np.array([0, 0, -0.75])


def parts(beast, clip):
    """当たり判定に使う部位の位置。鼻先、首、胸、腰、脚ごとに肘 (膝) と足先、尾の5か所"""
    count = max(2, round(clip['duration'] * PART_STEP) + 1)
    source = np.linspace(0, 1, len(clip['root']))
    P = beast.forward(clip['root'], clip['rotation'])
    head = AT['head']
    turned = clip['rotation'][:, head] @ beast.rest_rotation[head].T
    snout = P[:, head] + turned @ np.array([0, -0.12, 0.42])
    points = [snout, P[:, AT['neck1']], P[:, AT['spine_04']] - [0, 0.18, 0], P[:, AT['hips']]]
    for bones in LEGS.values():
        points += [P[:, AT[bones[1]]], P[:, AT[bones[3]]]]
    tip = beast_tip(beast, clip)
    points += [P[:, AT[TAIL[i]]] for i in (0, 3, 5, 7)] + [tip]
    track = np.stack(points, 1)
    at = np.linspace(0, 1, count)
    out = np.stack([np.interp(at, source, track[:, i, k]) for i in range(track.shape[1]) for k in range(3)], 1)
    return {'duration': clip['duration'], 'points': np.round(out, 2).tolist()}


def main():
    bear, model, output, parts_output = sys.argv[1:]
    beast = Beast(bear, model)
    base = stand(beast)
    clips = [
        authored(beast, 'idle', 4.2, idle, True, base),
        gait(beast, 'walk', 'walk', 1.7, 5), gait(beast, 'run', 'run', 0.72, 3.5),
        authored(beast, 'swipeL', 1.95, swipe(1), base=base), authored(beast, 'swipeR', 1.95, swipe(-1), base=base),
        authored(beast, 'chargeReady', 1.15, paw_ground, base=base), authored(beast, 'chargeStop', 1.25, skid, base=base),
        authored(beast, 'tailSweep', 2.1, tail_sweep, base=base), authored(beast, 'roar', 2.9, roar, base=base),
        authored(beast, 'flinch', 0.75, flinch, base=base),
        authored(beast, 'topple', 5.2, lambda t: fall(t, 0.85, (3.7, 5.1)), base=base), authored(beast, 'dead', 2.4, lambda t: fall(t, 0.95), base=base)
    ]
    table = {}
    for clip in clips:
        P = beast.forward(clip['root'], clip['rotation'])
        low = P[:, [AT[b[4]] for b in LEGS.values()], 1]
        tip = P[:, AT[TAIL[-1]]]
        speed = np.linalg.norm(np.gradient(tip, axis=0), axis=-1) * (len(tip) - 1) / clip['duration']
        weight = beast_tip(beast, clip)
        print(f'尾の錘 {weight[:, 1].min():.2f}〜{weight[:, 1].max():.2f}', end=' ')
        print(f'{clip["name"]}: {clip["duration"]:.2f}s 速さ {clip.get("speed", "-")} つま先 {low.min():.2f}〜{low.max():.2f} 腰 {clip["root"][:, 1].min():.2f}〜{clip["root"][:, 1].max():.2f} 最も低い骨 {P[..., 1].min():.2f} 尾の先 最高 {speed.max():.0f}m/s')
        if not clip['loop'] or clip['name'] == 'idle':
            table[clip['name']] = parts(beast, clip)
    motion_file.write(output, NAMES, beast.parents, beast.rest_position, beast.rest_rotation, clips)
    with open(parts_output, 'w') as file:
        json.dump(table, file, separators=(',', ':'))


if __name__ == '__main__':
    main()
