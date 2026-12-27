"""村人の動きを作る。移し方は主人公と同じ (build_hero_motions.py)。

使い方: python build_people_motions.py 名前 Mixamoのglbフォルダ UALのglbフォルダ 村人.glb 手の寸法.json 出力.bin
手の寸法は build_people.py がモデルと一緒に書き出す。

道具を両手で握る仕事 (鍬、斧、井戸の縄、餌まき、洗濯) は素材に合う演技がないため、立ち姿か膝をついた姿から計算で作る。
道具の通り道を決め、手がそこへ届くように腕と脚を曲げる。
"""
import json
import os
import sys

import numpy as np
from scipy.interpolate import PchipInterpolator

import motion_file
from people_motion import close_twist
from villager_stances import add_stances
from build_hero_motions import AT, LOOP_STEP, NAMES, SIDES, Library, Source, Target, axis_angle, bend_leg, forward, frame, loop, retarget, share_twist, toward, unit

# 名前、取り出す素材、元の動き、歩きとして向きと位相をそろえるか、速さの倍率
COMMON = (
    ('idle', 'mixamo', ['breathing_idle'], False, 1), ('walk', 'mixamo', ['walking'], True, 1),
    ('talk', 'ual1.glb', ['Idle_Talking_Loop'], False, 0.8), ('wait', 'ual2.glb', ['Idle_FoldArms_Loop'], False, 0.7),
    ('pick', 'ual2.glb', ['Farm_Harvest'], False, 0.72), ('pour', 'ual2.glb', ['Farm_Watering'], False, 0.9),
    ('lean', 'ual2.glb', ['Idle_Rail_Loop'], False, 0.7),
    ('sit', 'ual1.glb', ['Sitting_Idle_Loop'], False, 0.6), ('chat', 'ual1.glb', ['Sitting_Talking_Loop'], False, 0.7)
)
# 振り下ろす動きを、金床を打つ速さに落とす
OWN = {'smith': (('work', 'ual2.glb', ['TreeChopping_Loop'], False, 0.62),)}
# 握った物の中心までの、手首からの距離 (m)
GRIP = 0.085
# ひざまずき終えた時刻 (秒)
KNELT = 1.35
X, Y = np.array([1.0, 0, 0]), np.array([0, 1.0, 0])
# 上体を倒す角度を、骨ごとに受け持つ割合。頭は手元を見る分だけ残す
LEAN = {'Hips': 0.4, 'Spine02': 0.6, 'Spine01': 0.8, 'Spine': 1, 'neck': 0.95, 'Head': 0.8}


def cycle(keys, period):
    """(時刻, 値...) の並びを、繰り返しの継ぎ目までなめらかにつなぐ"""
    keys = np.array([[k[0], *np.hstack(k[1:])] for k in keys], float)
    around = np.concatenate([keys + [shift * period, *[0] * (keys.shape[1] - 1)] for shift in (-1, 0, 1)])
    curve = PchipInterpolator(around[:, 0], around[:, 1:])
    return curve(np.arange(round(period * LOOP_STEP) + 1) / LOOP_STEP)


# 肘を逃がす向き。外、上、前
ELBOW = (0.75, -1.0, -0.35)


def bend_arm(P, R, target, side, wrist, elbow):
    """手首が wrist に届くよう腕を曲げる。肘は elbow の向きへ逃がす"""
    upper, lower, hand = (AT[side + part] for part in ('Arm', 'ForeArm', 'Hand'))
    a, b = (np.linalg.norm(target.offset(side + part)) for part in ('ForeArm', 'Hand'))
    start = P[:, upper]
    reach = wrist - start
    distance = np.clip(np.linalg.norm(reach, axis=-1, keepdims=True), abs(a - b) + 0.02, (a + b) * 0.995)
    reach = unit(reach)
    out, *rest = elbow
    pole = np.broadcast_to(np.array([out if side == 'Left' else -out, *rest]), reach.shape)
    pole = unit(pole - reach * (pole * reach).sum(-1, keepdims=True))
    along = (a * a - b * b + distance ** 2) / (2 * distance)
    joint = start + reach * along + pole * np.sqrt(np.maximum(0, a * a - along ** 2))
    end = start + reach * distance
    for index, before, after in ((upper, R[:, upper] @ target.offset(side + 'ForeArm'), joint - start), (lower, R[:, lower] @ target.offset(side + 'Hand'), end - joint)):
        before, after = unit(before), unit(after)
        axis = np.cross(before, after)
        R[:, index] = axis_angle(unit(axis), np.arctan2(np.linalg.norm(axis, axis=-1), (before * after).sum(-1))) @ R[:, index]


def labour(target, stand, name, period, lean, sink, grips, beat=None, elbow=ELBOW, raised=0):
    """手の通り道から、体全体の動きを作る。

    lean は上体を倒す角度 (度) と左右へひねる角度 (度)、sink は腰の高さと前後の動き (m)。
    grips は左右それぞれの、握る点と握る軸の向き。beat は道具が当たる時刻 (秒)、elbow は肘を逃がす向き、raised は顔を上げる角度 (度)。
    """
    P0, R0 = stand
    count = round(period * LOOP_STEP) + 1
    R = np.repeat(R0, count, 0)
    root = np.repeat(P0[:, 0], count, 0) + np.stack([sink[:, 0] * 0, sink[:, 0], sink[:, 1]], -1)
    pitch, twist = np.radians(lean).T
    for part, share in {**LEAN, **{side + 'Shoulder': 1 for side in SIDES}}.items():
        turn = axis_angle(X, pitch * share) @ axis_angle(Y, twist * share)
        R[:, AT[part]] = turn @ R[:, AT[part]]
    for part, share in (('neck', 0.5), ('Head', 1)):
        R[:, AT[part]] = axis_angle(X, np.full(count, -np.radians(raised) * share)) @ R[:, AT[part]]
    for side in SIDES:
        for part in ('Arm', 'ForeArm', 'Hand'):
            R[:, AT[side + part]] = axis_angle(X, pitch) @ axis_angle(Y, twist) @ R[:, AT[side + part]]
    ankles = {side: np.repeat(P0[:, AT[side + 'Foot']], count, 0) for side in SIDES}
    for side in SIDES:
        P = forward(target, root, R)
        bend_leg(P, R, target, side, ankles[side])
        point, axis = grips[side]
        axis = unit(axis)
        away = unit(point - P[:, AT[side + 'Arm']])
        finger = unit(away - axis * (away * axis).sum(-1, keepdims=True))
        bend_arm(P, R, target, side, point - finger * GRIP, elbow)
        hand = AT[side + 'Hand']
        R[:, hand] = frame(axis, finger) @ frame(target.handle[side], unit(target.finger[side])).T @ target.rotation[hand]
        share_twist(R, target, side)
        lower = AT[side + 'ForeArm']
        R[:, lower] = close_twist(R[:, lower], target.offset(side + 'Hand'))
    clip = {'name': name, 'loop': True, 'duration': period, 'root': root, 'rotation': R}
    return clip if beat is None else {**clip, 'beat': beat}


def shaft(keys, period, near, far):
    """keys は (時刻, 刃の位置, 刃から柄の先への向き)。両手の握る点と柄の向きを返す"""
    path = cycle(keys, period)
    head, along = path[:, :3], unit(path[:, 3:6])
    return (head + along * near, along), (head + along * far, along)


def till(target, stand):
    """鍬を振り上げ、土へ打ち込んで手前へ引く"""
    period = 2.3
    left, right = shaft([
        (0, (0.0, 1.5, 0.84), (-0.13, -0.5, -0.6)), (0.42, (0.02, 0.0, 1.0), (-0.2, 0.92, -0.86)), (0.62, (0.02, 0.0, 0.98), (-0.2, 0.92, -0.84)),
        (1.12, (0.0, 0.03, 0.74), (-0.2, 0.95, -0.64)), (1.5, (0.0, 0.5, 0.86), (-0.17, 0.5, -0.8)), (2.05, (0.0, 1.46, 0.84), (-0.13, -0.46, -0.6))
    ], period, 0.74, 1.27)
    lean = cycle([(0, 7, -9), (0.42, 33, 2), (0.62, 34, 2), (1.12, 29, -3), (2.05, 8, -9)], period)
    sink = cycle([(0, -0.02, -0.02), (0.42, -0.09, 0.03), (1.12, -0.08, -0.05), (2.05, -0.02, -0.02)], period)
    return labour(target, stand, 'till', period, lean, sink, {'Left': left, 'Right': right}, beat=0.42)


def chop(target, stand):
    """斧を頭の上から、薪割り台へ振り下ろす"""
    period = 2.6
    right, left = shaft([
        (0, (-0.06, 1.86, -0.06), (0.02, -0.6, 0.5)), (0.34, (0.0, 0.6, 0.88), (0.0, 0.36, -0.75)), (0.8, (0.0, 0.6, 0.87), (0.0, 0.38, -0.74)),
        (1.35, (-0.04, 0.86, 0.72), (0.03, 0.1, -0.8)), (1.85, (-0.08, 1.5, 0.62), (0.04, -0.6, -0.42)), (2.3, (-0.07, 1.88, -0.02), (0.02, -0.66, 0.46))
    ], period, 0.36, 0.7)
    lean = cycle([(0, -7, 0), (0.34, 36, 0), (0.8, 36, 0), (1.35, 18, -4), (2.3, -7, 0)], period)
    sink = cycle([(0, 0, 0), (0.34, -0.1, -0.05), (0.8, -0.1, -0.05), (1.35, -0.05, -0.02), (2.3, 0, 0)], period)
    return labour(target, stand, 'chop', period, lean, sink, {'Left': left, 'Right': right}, beat=0.34)


def draw(target, stand):
    """井戸の縄を、左右の手で交互に手繰る。縄は井戸の軸木を越えて下りている"""
    period = 1.9
    high, low, back = (1.4, 0.56), (0.86, 0.27), (1.1, 0.36)
    grips = {}
    for side, sign, shift in (('Left', 1, 0), ('Right', -1, period / 2)):
        keys = [(0, 0.025 * sign, *high), (period * 0.5, 0.035 * sign, *low), (period * 0.62, 0.1 * sign, *low), (period * 0.8, 0.13 * sign, *back), (period * 0.93, 0.05 * sign, *high)]
        path = cycle(sorted(((t + shift) % period, *rest) for t, *rest in keys), period)
        rope = np.array([0, 1.5, 1.2]) - path
        grips[side] = path, rope
    lean = cycle([(0, 9, 5), (period / 2, 9, -5)], period)
    sink = cycle([(0, -0.03, 0), (period / 4, -0.045, -0.02), (period / 2, -0.03, 0), (period * 0.75, -0.045, -0.02)], period)
    return labour(target, stand, 'draw', period, lean, sink, grips)


def scatter(target, stand):
    """左腕に抱えた籠から餌をつかみ、前へまく"""
    period = 2.5
    right = cycle([
        (0, 0.06, 1.04, 0.33), (0.35, 0.05, 1.03, 0.34), (0.75, -0.12, 1.16, 0.3), (1.1, -0.3, 1.12, 0.55), (1.35, -0.45, 1.02, 0.5), (1.9, -0.22, 1.06, 0.36)
    ], period)
    left = cycle([(0, 0.2, 0.95, 0.3), (1.1, 0.21, 0.96, 0.29)], period)
    lean = cycle([(0, 12, 8), (0.35, 13, 9), (1.1, 8, -14), (1.35, 7, -18), (1.9, 9, -4)], period)
    sink = cycle([(0, -0.02, 0), (1.1, -0.03, 0.03), (1.9, -0.02, 0)], period)
    forwards = lambda path, turn: np.broadcast_to(np.array(turn, float), path.shape)
    return labour(target, stand, 'scatter', period, lean, sink, {'Left': (left, forwards(left, (0.25, 0, 1))), 'Right': (right, forwards(right, (0.5, 0.15, 1)))}, beat=1.1)


def scrub(target, kneeling):
    """桶の前にひざまずき、縁に掛けた洗い板の上で、両手の布を押しこする。板の位置は homestead.py の washtub と合わせる"""
    period = 1.4
    grips = {}
    for side, sign, shift in (('Left', 1, 0), ('Right', -1, 0.06)):
        path = cycle([(shift, 0.085 * sign, 0.583, 0.553), (shift + 0.6, 0.075 * sign, 0.495, 0.665)], period)
        grips[side] = path, np.broadcast_to(np.array((-sign, -0.15, -0.35), float), path.shape)
    lean = cycle([(0, 6, 2), (0.6, 19, -2)], period)
    return labour(target, kneeling, 'scrub', period, lean, np.zeros((len(lean), 2)), grips, elbow=(1, 0.25, -0.2), raised=24)


def kneel(source, target):
    """ひざまずいて両手を動かす部分だけを取り出し、継ぎ目を消して繰り返す"""
    begin, end, join = KNELT, 4.15, 0.5
    times = np.arange(round((end - begin) * LOOP_STEP) + 1) / LOOP_STEP
    P, R = retarget(source, target, 'Fixing_Kneeling', begin + times)
    P2, R2 = retarget(source, target, 'Fixing_Kneeling', begin + times - (end - begin))
    share = np.clip((times - times[-1]) / join + 1, 0, 1)
    share = share * share * (3 - 2 * share)
    root = P[:, 0] * (1 - share[:, None]) + P2[:, 0] * share[:, None]
    late = share > 0
    for i in range(len(NAMES)):
        blended = [toward(R[k:k + 1, i], R2[k, i], share[k])[0] for k in np.flatnonzero(late)]
        R[late, i] = blended
    return {'name': 'tend', 'loop': True, 'duration': (end - begin) / 0.8, 'root': root, 'rotation': R}


def sleep(source, target):
    """仰向けに横になり、ゆっくり息をする。頭は後ろ、足は前"""
    period = 4.4
    count = round(period * LOOP_STEP / 3) + 1
    P, R = retarget(source, target, 'LayToIdle', np.zeros(count))
    breath = np.radians(1.6) * (0.5 - 0.5 * np.cos(np.linspace(0, 2 * np.pi, count)))
    for part in ('Spine01', 'Spine', 'LeftShoulder', 'RightShoulder'):
        R[:, AT[part]] = axis_angle(X, -breath) @ R[:, AT[part]]
    return {'name': 'sleep', 'loop': True, 'duration': period, 'root': P[:, 0], 'rotation': R}


def bear(source, target):
    """荷を胸の前に抱える腕の形。ゲームでは腕だけを、歩きや立ち姿に重ねる"""
    P, R = retarget(source, target, 'Walk_Carry_Loop', np.full(2, 0.5))
    return {'name': 'bear', 'loop': True, 'duration': 1.0, 'root': P[:, 0], 'rotation': R}


def main():
    name, folder, library, model, hands_path, output = sys.argv[1:]
    size = json.load(open(hands_path))
    hands = {part: {side: size[side][part] for side in ('Left', 'Right')} for part in ('handle', 'finger')}
    target = Target(model, {**hands, 'grip': size['Right']['grip']})
    sources = {'mixamo': Source(folder), **{file: Library(os.path.join(library, file)) for file in ('ual1.glb', 'ual2.glb')}}
    clips = []
    for clip, origin, parts, align, rate in (*COMMON, *OWN.get(name, ())):
        made = loop(sources[origin], target, clip, parts, align)
        made['duration'] /= rate
        clips.append(made)
    first, second = sources['ual1.glb'], sources['ual2.glb']
    stand = retarget(second, target, 'Farm_PlantSeed', np.zeros(1))
    kneeling = retarget(first, target, 'Fixing_Kneeling', np.full(1, KNELT))
    clips += [make(target, stand) for make in (till, chop, draw, scatter)] + [scrub(target, kneeling), kneel(first, target), sleep(second, target), bear(second, target)]
    for made in clips:
        print(f'{name} {made["name"]}: {made["duration"]:.2f}s 速さ {made.get("speed", "-")} 腰 {made["root"][:, 1].min():.2f}〜{made["root"][:, 1].max():.2f}m')
    # 道具を持たせるため、握りの中心と握る軸を手首から見た値で添える
    held = {side: {'grip': np.round(unit(target.finger[side]) * GRIP, 4).tolist(), 'axis': np.round(unit(target.handle[side]), 4).tolist()} for side in SIDES}
    motion_file.write(output, NAMES, target.parents, target.position, target.rotation, clips, {'hands': held})
    add_stances(name, output, align=True)


if __name__ == '__main__':
    main()
