"""主人公の動きを作る。

使い方: python build_hero_motions.py Mixamoのglbフォルダ UALのglbフォルダ hero.glb 出力.bin 攻撃の軌道.json

convert_fbx.py で直した Mixamo の演技を、主人公の骨格へ移し替える。箱を開ける、触れるなどの日常の動きは
Universal Animation Library (UAL、CC0) から取る。
手足は元の骨の向きを写したうえで、足先が元の接地位置に届くように曲げ直す。
攻撃は判定の時刻に合わせて時間を伸び縮みさせ、剣の軌道と前進量も同じ動きから書き出す。
"""
import json
import os
import sys

import numpy as np
from scipy.interpolate import PchipInterpolator

import motion_file
from gltf_motion import Rig, matrix_to_quat, quat_to_matrix, rotation_of

TORSO = {'Hips': 'Hips', 'Spine02': 'Spine', 'Spine01': 'Spine1', 'Spine': 'Spine2', 'neck': 'Neck', 'Head': 'Head'}
ARM = ('Shoulder', 'Arm', 'ForeArm', 'Hand')
LEG = ('UpLeg', 'Leg', 'Foot', 'ToeBase')
SIDES = ('Left', 'Right')
NAMES = [*TORSO, *(side + part for side in SIDES for part in ARM), *(side + part for side in SIDES for part in LEG)]
AT = {name: i for i, name in enumerate(NAMES)}
# 主人公の骨の名前と、Mixamo の骨の名前の対応。指は手の向きを求めるためだけに使う
SOURCE = {**TORSO, **{name: name for name in NAMES[len(TORSO):]}}
SOURCE.update({f'{side}{finger}': f'{side}Hand{finger}1' for side in SIDES for finger in ('Index', 'Pinky')})

# 握った手の、柄の向き、指の付け根の向き、右手の握りの中心。主人公の基準姿勢で手首から測った値
HERO_HANDS = {
    'handle': {'Left': [0.0, 0, 1], 'Right': [0.0, 0, 1]},
    'finger': {'Left': [0.24, -0.96, 0.12], 'Right': [-0.24, -0.96, 0.12]},
    'grip': [0.0134, -0.0909, 0.0114]
}
# 握りから切っ先まで。data/combat.ts の bladeTo に合わせる
BLADE_LENGTH = 0.83
# 1秒あたりのコマ数。繰り返す動きは緩やかなので粗くてよい
STEP = 60
LOOP_STEP = 30
# 別々の演技をつなぐ時間 (秒)
JOIN = 0.22


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)


def frame(main, hinge):
    """main を Y 軸、hinge に近い方向を X 軸とする向き"""
    x = unit(hinge - main * (hinge * main).sum(-1, keepdims=True))
    return np.stack([x, main, np.cross(x, main)], -1)


def transpose(m):
    return np.swapaxes(m, -1, -2)


def axis_angle(axis, angle):
    half = np.asarray(angle)[..., None] / 2
    return quat_to_matrix(np.concatenate([np.broadcast_to(axis, half.shape[:-1] + (3,)) * np.sin(half), np.cos(half)], -1))


class Source:
    """Mixamo の動き。ファイルごとに1つの動きが入っている。曲がる軸は、実際に曲がっている動きから求める"""

    # 手足がよく曲がる動き。先頭の物を基準の姿勢にも使う
    BENDING = ('walking', 'running', 'sprint', 'stand_to_roll', 'sword_and_shield_slash_2', 'sword_and_shield_block')
    # Blender は1コマ目から書き出すため、先頭に空白がある
    BEGIN = 1 / 60

    def __init__(self, folder):
        self.folder = folder
        self.rigs = {}
        self.hinges = {}
        self.reference = self.pose(self.BENDING[0], None)
        poses = []
        for clip in self.BENDING:
            poses.append(self.pose(clip, np.linspace(0, self.duration(clip), 24)))
        for side in SIDES:
            for upper, lower, end in (ARM[1:], LEG[:3]):
                total = {upper: 0, lower: 0}
                for position, rotation in poses:
                    a = unit(position[side + lower] - position[side + upper])
                    b = unit(position[side + end] - position[side + lower])
                    axis = np.cross(a, b)
                    axis[np.linalg.norm(axis, axis=-1) < 0.35] = 0
                    for part in (upper, lower):
                        total[part] = total[part] + np.einsum('fji,fj->i', rotation[side + part], axis)
                for part in (upper, lower):
                    self.hinges[side + part] = unit(total[part])

    def rig(self, clip):
        if clip not in self.rigs:
            rig = Rig(os.path.join(self.folder, clip + '.glb'))
            names = {name.split(':')[-1]: i for name, i in rig.index.items()}
            self.rigs[clip] = rig, next(iter(rig.clips)), {name: names[bone] for name, bone in SOURCE.items()}
        return self.rigs[clip]

    def duration(self, clip):
        rig, action, _ = self.rig(clip)
        return rig.duration(action)

    def pose(self, clip, times):
        """times が None なら基準の T ポーズ"""
        rig, action, index = self.rig(clip)
        world = rig.sample(None, 0) if times is None else rig.sample(action, times)
        return {n: world[:, i, :3, 3] for n, i in index.items()}, {n: rotation_of(world[:, i]) for n, i in index.items()}


class Library(Source):
    """Universal Animation Library の動き。1つのファイルに多くの動きが入っている。骨の名前は1と2で違う"""

    BENDING = ('Walk_Loop', 'Jog_Fwd_Loop', 'Fixing_Kneeling', 'Walk_Carry_Loop', 'Farm_Harvest', 'TreeChopping_Loop', 'Idle_FoldArms_Loop')
    BEGIN = 0
    TORSOS = (
        ('DEF-hips', 'DEF-spine.001', 'DEF-spine.002', 'DEF-spine.003', 'DEF-neck', 'DEF-head'),
        ('pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'Head')
    )
    LIMBS = {
        'Shoulder': ('DEF-shoulder.L', 'clavicle_l'), 'Arm': ('DEF-upper_arm.L', 'upperarm_l'), 'ForeArm': ('DEF-forearm.L', 'lowerarm_l'),
        'Hand': ('DEF-hand.L', 'hand_l'), 'Index': ('DEF-f_index.01.L', 'index_01_l'), 'Pinky': ('DEF-f_pinky.01.L', 'pinky_01_l'),
        'UpLeg': ('DEF-thigh.L', 'thigh_l'), 'Leg': ('DEF-shin.L', 'calf_l'), 'Foot': ('DEF-foot.L', 'foot_l'), 'ToeBase': ('DEF-toe.L', 'ball_l')
    }

    def __init__(self, path):
        self.file = Rig(path)
        kind = 0 if self.TORSOS[0][0] in self.file.index else 1
        self.bones = dict(zip(TORSO, self.TORSOS[kind]))
        for part, names in self.LIMBS.items():
            left = names[kind]
            self.bones['Left' + part] = left
            self.bones['Right' + part] = left[:-1] + ('R' if kind == 0 else 'r')
        self.BENDING = [clip for clip in self.BENDING if clip in self.file.clips]
        super().__init__(path)

    def rig(self, clip):
        return self.file, clip, {name: self.file.index[bone] for name, bone in self.bones.items()}


class Target:
    """動きを移す先の骨格。hands は手の寸法で、モデルごとに違う"""

    def __init__(self, path, hands=HERO_HANDS):
        self.handle = {side: np.array(v) for side, v in hands['handle'].items()}
        self.finger = {side: np.array(v) for side, v in hands['finger'].items()}
        self.grip = np.array(hands['grip'])
        rig = Rig(path)
        world = rig.sample(None, 0)[0]
        self.position = np.array([world[rig.index[n], :3, 3] for n in NAMES])
        self.rotation = np.array([rotation_of(world[rig.index[n]]) for n in NAMES])
        self.parents = []
        for name in NAMES:
            parent = rig.nodes[rig.parent[rig.index[name]]].get('name')
            self.parents.append(AT.get(parent, -1))

    def offset(self, name):
        i = AT[name]
        return self.rotation[self.parents[i]].T @ (self.position[i] - self.position[self.parents[i]])


def retarget(source, target, clip, times):
    position, rotation = source.pose(clip, times)
    ref_position, ref_rotation = source.reference
    count = len(position['Hips'])
    rest = target.position
    R = np.zeros((count, len(NAMES), 3, 3))
    P = np.zeros((count, len(NAMES), 3))
    scale = rest[AT['LeftUpLeg'], 1] / ref_position['LeftUpLeg'][0, 1]

    def place(name):
        parent = target.parents[AT[name]]
        P[:, AT[name]] = P[:, parent] + (R[:, parent] @ target.offset(name))

    def turned(name):
        return rotation[name] @ transpose(ref_rotation[name]) @ target.rotation[AT[name]]

    R[:, 0] = turned('Hips')
    P[:, 0] = rest[0] * [0, 1, 0] + (position['Hips'] - ref_position['Hips'] * [1, 1, 0]) * scale
    for name in ('Spine02', 'Spine01', 'Spine', 'neck', 'Head', 'LeftShoulder', 'RightShoulder'):
        place(name)
        R[:, AT[name]] = turned(name)

    spread_spine(R, target)
    for name in ('Spine02', 'Spine01', 'Spine', 'neck', 'Head', 'LeftShoulder', 'RightShoulder'):
        place(name)

    for side in ('Left', 'Right'):
        for upper, lower, end, bend in ((side + 'Arm', side + 'ForeArm', side + 'Hand', -1), (side + 'UpLeg', side + 'Leg', side + 'Foot', 1)):
            for name, following in ((upper, lower), (lower, end)):
                place(name)
                direction = unit(position[following] - position[name])
                hinge = rotation[name] @ source.hinges[name]
                rest_direction = unit(rest[AT[following]] - rest[AT[name]])
                rest_hinge = np.cross(np.array([0.0, 0, bend]), rest_direction)
                # 脚は後ろへ、腕は前へ曲がる。符号を取り違えると、手足が付け根から半回転ねじれる
                rest_frame = frame(rest_direction, rest_hinge)
                R[:, AT[name]] = frame(direction, hinge) @ rest_frame.T @ target.rotation[AT[name]]
            place(end)

        # 手。指の付け根の並びから柄の向きを求める
        name = side + 'Hand'
        handle = unit(position[side + 'Index'] - position[side + 'Pinky'])
        finger = unit((position[side + 'Index'] + position[side + 'Pinky']) / 2 - position[name])
        R[:, AT[name]] = frame(handle, finger) @ frame(target.handle[side], unit(target.finger[side])).T @ target.rotation[AT[name]]
        share_twist(R, target, side)

        # 足。つま先の付け根を元の接地位置に合わせ、足首の位置を決めて脚を曲げ直す
        foot, toe = side + 'Foot', side + 'ToeBase'
        R[:, AT[foot]] = turned(foot)
        ball = position[toe] * scale
        ball[:, 1] += rest[AT[toe], 1] - ref_position[toe][0, 1] * scale
        ankle = ball - (R[:, AT[foot]] @ target.offset(toe))
        bend_leg(P, R, target, side, ankle)
        place(foot)
        place(toe)
        R[:, AT[toe]] = turned(toe)
    return P, R


def spread_spine(R, target):
    """腰から胸への曲がりとねじれを、背骨の3つの関節へ均等に分ける。1か所に集まると腰が絞られて見える"""
    whole = matrix_to_quat(transpose(R[:, 0] @ target.rotation[0].T) @ R[:, AT['Spine']] @ target.rotation[AT['Spine']].T)
    whole[whole[:, 3] < 0] *= -1
    axis, angle = unit(whole[:, :3]), 2 * np.arctan2(np.linalg.norm(whole[:, :3], axis=-1), whole[:, 3])
    for name, ratio in (('Spine02', 1 / 3), ('Spine01', 2 / 3)):
        R[:, AT[name]] = R[:, 0] @ target.rotation[0].T @ axis_angle(axis, angle * ratio) @ target.rotation[AT[name]]


def share_twist(R, target, side):
    """手首だけがねじ切れないよう、ひねりの半分を前腕に受け持たせる"""
    lower, hand = AT[side + 'ForeArm'], AT[side + 'Hand']
    axis = unit(R[:, lower] @ target.offset(side + 'Hand'))
    relaxed = R[:, lower] @ target.rotation[lower].T @ target.rotation[hand]
    q = matrix_to_quat(R[:, hand] @ transpose(relaxed))
    angle = 2 * np.arctan2((q[:, :3] * axis).sum(-1), q[:, 3])
    angle = np.unwrap((angle + np.pi) % (2 * np.pi) - np.pi)
    R[:, lower] = axis_angle(axis, np.clip(angle * 0.5, -1.2, 1.2)) @ R[:, lower]


def bend_leg(P, R, target, side, ankle):
    upper, lower, foot = (AT[side + part] for part in ('UpLeg', 'Leg', 'Foot'))
    a = np.linalg.norm(target.offset(side + 'Leg'))
    b = np.linalg.norm(target.offset(side + 'Foot'))
    start = P[:, upper]
    reach = ankle - start
    distance = np.clip(np.linalg.norm(reach, axis=-1, keepdims=True), 0.2, (a + b) * 0.998)
    reach = unit(reach)
    pole = P[:, lower] - start
    pole = unit(pole - reach * (pole * reach).sum(-1, keepdims=True))
    along = (a * a - b * b + distance ** 2) / (2 * distance)
    knee = start + reach * along + pole * np.sqrt(np.maximum(0, a * a - along ** 2))
    end = start + reach * distance
    for index, before, after in ((upper, P[:, lower] - start, knee - start), (lower, P[:, foot] - P[:, lower], end - knee)):
        before, after = unit(before), unit(after)
        axis = np.cross(before, after)
        angle = np.arctan2(np.linalg.norm(axis, axis=-1), (before * after).sum(-1))
        R[:, index] = axis_angle(unit(axis), angle) @ R[:, index]
    P[:, lower] = knee


def forward(target, root, R):
    P = np.zeros(R.shape[:3])
    P[:, 0] = root
    for i, name in enumerate(NAMES):
        if i:
            parent = target.parents[i]
            P[:, i] = P[:, parent] + R[:, parent] @ target.offset(name)
    return P


def loop(source, target, name, parts, align=False):
    """繰り返す動き。parts に並べた動きは、始まりと終わりの姿勢が同じ物同士をつなぐ"""
    P, R, lengths = [], [], []
    for clip in parts:
        begin, end = source.BEGIN, source.duration(clip)
        p, r = retarget(source, target, clip, np.linspace(begin, end, round((end - begin) * LOOP_STEP) + 1))
        lengths.append(end - begin)
        P.append(p[:-1])
        R.append(r[:-1])
    travel = p[-1, 0, 2] - p[0, 0, 2]
    root, R = np.concatenate(P)[:, 0], np.concatenate(R)
    frames = len(root)
    result = {'name': name, 'loop': True, 'duration': sum(lengths)}
    if align:
        speed = travel / result['duration']
        # 一定の速さで進むとみなして前進を除き、残る前後の揺れだけを姿勢に含める
        root = root - np.outer(np.arange(frames) / frames * travel, [0, 0, 1])
        P = forward(target, root, R)
        # 左足が最も前に出る瞬間を周期の始まりにそろえ、速さの違う歩きを同じ位相で混ぜられるようにする
        start = int(np.argmax(P[:, AT['LeftToeBase'], 2] - P[:, AT['RightToeBase'], 2]))
        order = [(start + i) % frames for i in range(frames)]
        root, R = root[order], R[order]
        result['speed'] = round(float(speed), 3)
    root = root - [0, 0, 1] * root.mean(0)
    return {**result, 'root': np.concatenate([root, root[:1]]), 'rotation': np.concatenate([R, R[:1]])}


def toward(R, goal, ratio):
    """向き R を goal へ ratio だけ近づける。ratio は数値か、R の先頭の軸にそろえた配列"""
    a, b = matrix_to_quat(R), matrix_to_quat(np.broadcast_to(goal, R.shape))
    b = b * np.where((a * b).sum(-1, keepdims=True) < 0, -1, 1)
    return quat_to_matrix(unit(a * (1 - ratio) + b * ratio))


def guard_walk(source, target, name, clip, turn, drop, hold):
    """盾を構えたまま歩く動き。足の運びは clip、上半身は構えの姿勢から作る。

    turn は腰を構えの向きへひねる角度 (度)、drop は腰を落とす深さ (m)、hold は胸と頭を構えの向きに保つ割合。
    足は元の接地位置に残し、腰を動かした分だけ脚を曲げ直す。
    """
    begin, end = source.BEGIN, source.duration(clip)
    P, R = retarget(source, target, clip, np.linspace(begin, end, round((end - begin) * LOOP_STEP) + 1))
    _, guard = retarget(source, target, PACK + 'block_idle', np.array([begin]))
    guard = guard[0]
    frames = len(P) - 1
    travel = (P[-1, 0] - P[0, 0]) * [1, 0, 1]
    P = P - (np.linspace(0, 1, frames + 1)[:, None] * travel)[:, None]
    P = P - P[:-1, 0].mean(0) * [1, 0, 1]

    ankles = {side: P[:, AT[side + 'Foot']].copy() for side in SIDES}
    P[:, 0, 1] -= drop
    R[:, 0] = axis_angle(np.array([0.0, 1, 0]), np.full(frames + 1, np.radians(turn))) @ R[:, 0]
    for side in SIDES:
        for part in LEG[:3]:
            parent = target.parents[AT[side + part]]
            P[:, AT[side + part]] = P[:, parent] + R[:, parent] @ target.offset(side + part)
        bend_leg(P, R, target, side, ankles[side])

    for part in ('Spine', 'neck', 'Head'):
        R[:, AT[part]] = toward(R[:, AT[part]], guard[AT[part]], hold)
    spread_spine(R, target)
    chest = AT['Spine']
    for part in (AT[side + part] for side in SIDES for part in ARM):
        R[:, part] = R[:, chest] @ guard[chest].T @ guard[part]

    # 進む向きに左足が最も出る瞬間を周期の始まりにそろえ、どの向き同士を混ぜても左右の足の接地が重なるようにする
    toes = forward(target, P[:, 0], R)[:, [AT['LeftToeBase'], AT['RightToeBase']]]
    start = int(np.argmax((toes[:-1, 0] - toes[:-1, 1]) @ unit(travel)))
    order = [(start + i) % frames for i in range(frames + 1)]
    speed = round(float(np.linalg.norm(travel) / (end - begin)), 3)
    return {'name': name, 'loop': True, 'duration': end - begin, 'speed': speed, 'root': P[order, 0], 'rotation': R[order]}


def join(target, before, after):
    """前の部分の終わりの姿勢との差を JOIN 秒かけて減らし、継ぎ目を消す"""
    (root_a, R_a), (root_b, R_b) = before, after
    remain = np.clip(1 - np.arange(len(root_b)) / STEP / JOIN, 0, 1)
    remain = remain * remain * (3 - 2 * remain)
    root = root_b + (root_a[-1] - root_b[0]) * np.where([[True, True, False]], remain[:, None], 1)
    local_a, local_b = to_local(target, R_a[-1:]), to_local(target, R_b)
    difference = matrix_to_quat(local_a @ transpose(local_b[:1]))[0]
    difference[difference[:, 3] < 0] *= -1
    angle = 2 * np.arctan2(np.linalg.norm(difference[:, :3], axis=-1), difference[:, 3])
    turn = axis_angle(unit(difference[:, :3]), remain[:, None] * angle)
    return root, to_world(target, turn @ local_b)


def to_local(target, R):
    local = R.copy()
    for i, parent in enumerate(target.parents):
        if parent >= 0:
            local[:, i] = transpose(R[:, parent]) @ R[:, i]
    return local


def to_world(target, local):
    R = local.copy()
    for i, parent in enumerate(target.parents):
        if parent >= 0:
            R[:, i] = R[:, parent] @ local[:, i]
    return R


def action(source, target, name, parts, moves=False, step=None, braking=None):
    """1回きりの動き。

    parts は (動き, [(ゲーム内の時刻, 元の時刻), ...]) の列で、隣り合う部分はなめらかにつなぐ。
    moves なら腰の前進を姿勢から除いて advance に出し、当たり判定のある体の移動に使う。
    step は (始まり, 終わり, 距離) で、足が浮いている間に踏み込みを伸ばす。
    braking は (速さ, 減速) で、ゲーム側の減速で進む距離を腰の動きから差し引き、踏ん張った足を滑らせない。
    """
    root, R = None, None
    for clip, warp in parts:
        game, origin = np.array(warp, float).T
        times = np.arange(round(game[0] * STEP), round(game[-1] * STEP) + 1) / STEP
        P, r = retarget(source, target, clip, PchipInterpolator(game, origin)(np.clip(times, game[0], game[-1])))
        if root is None:
            root, R = P[:, 0], r
        else:
            joined, r = join(target, (root, R), (P[:, 0], r))
            root, R = np.concatenate([root, joined[1:]]), np.concatenate([R, r[1:]])
    advance = np.zeros(len(root))
    if moves:
        advance = root[:, 2] - root[0, 2]
        root = root * [1, 1, 0]
        if step:
            begin, end, distance = step
            t = np.clip((np.arange(len(root)) / STEP - begin) / (end - begin), 0, 1)
            advance = advance + t * t * (3 - 2 * t) * distance
    if braking:
        speed, rate = braking
        t = np.minimum(np.arange(len(root)) / STEP, speed / rate)
        travel = root[:, 2] - root[0, 2]
        root = root + np.outer(travel * (speed * speed / (2 * rate) / travel[-1] - 1) - (speed * t - rate * t * t / 2), [0, 0, 1])
    return {'name': name, 'loop': False, 'duration': (len(root) - 1) / STEP, 'root': root, 'rotation': R}, advance


def turn_torso(clip, axis, angle, begin, end):
    """判定の間だけ上体を axis まわりに回し、背の低い敵にも刃が届くようにする。頭は前を見たままにする"""
    time = np.arange(len(clip['root'])) / STEP
    weight = PchipInterpolator([0, begin, end, end + 0.35, 9], [0, 1, 1, 0, 0])(time) * np.radians(angle)
    share = {'Spine02': 0.35, 'Spine01': 0.7, 'neck': 0.7, 'Head': 0.35}
    share.update({name: 1 for name in ('Spine', *(side + part for side in SIDES for part in ARM))})
    for name, ratio in share.items():
        clip['rotation'][:, AT[name]] = axis_angle(np.array(axis), weight * ratio) @ clip['rotation'][:, AT[name]]


def settle(clip, following):
    """踏み込んで終わる動きから前進を除き、続く動きの始まりと腰の位置をそろえる。足の運びはゲーム側で補う"""
    t = np.linspace(0, 1, len(clip['root']))[:, None]
    clip['root'] = clip['root'] - t * t * (3 - 2 * t) * (clip['root'][-1] - following['root'][0])


def unsheathe(source, target, clip, warp):
    """動きの始めの上半身を、鞘から剣を抜く演技に置き換える。warp の2点目で剣を抜き、3点目までに元の動きへ戻す"""
    game, origin = np.array(warp, float).T
    time = np.arange(len(clip['root'])) / STEP
    _, drawing = retarget(source, target, 'withdrawing_sword', PchipInterpolator(game, origin)(np.clip(time, game[0], game[-1])))
    fade = np.clip((game[2] - time) / (game[2] - game[1]), 0, 1)
    fade = (fade * fade * (3 - 2 * fade))[:, None, None]
    parts = [AT[name] for name in ('Spine02', 'Spine01', 'Spine', 'neck', *(side + part for side in SIDES for part in ARM))]
    local, goal = to_local(target, clip['rotation']), to_local(target, drawing)
    local[:, parts] = toward(local[:, parts], goal[:, parts], fade)
    head = clip['rotation'][:, AT['Head']]
    clip['rotation'] = to_world(target, local)
    # 顔は跳ぶ先を見たままにする
    clip['rotation'][:, AT['Head']] = head


def sword_path(target, clip):
    """剣を握る位置と刃の向き"""
    hand = AT['RightHand']
    turn = clip['rotation'][:, hand] @ target.rotation[hand].T
    return forward(target, clip['root'], clip['rotation'])[:, hand] + turn @ target.grip, turn @ target.handle['Right']


PACK = 'sword_and_shield_'
LOOPS = (
    ('idle', ['breathing_idle'], False), ('walk', ['walking'], True), ('run', ['running'], True), ('sprint', ['sprint'], True),
    # 先頭の idle_4 の長さを、data/heroAnimation.ts の armedIdle.calm に合わせる。戦闘中はここだけを繰り返す
    ('armedIdle', [PACK + 'idle_4', PACK + 'idle', PACK + 'idle_4', PACK + 'idle_2'], False),
    ('armedWalk', [PACK + 'walk'], True), ('armedRun', [PACK + 'run'], True),
    ('guard', [PACK + 'block_idle'], False), ('fall', ['falling_idle'], False)
)
# 盾を構えて歩く動き。横歩きの素材は体が構えと同じ横向きなので、ほとんど手を加えない
GUARD_WALKS = (
    ('guardForward', PACK + 'walk', -18, 0.08, 0.6), ('guardBack', PACK + 'walk_2', -18, 0.08, 0.65),
    ('guardRight', PACK + 'strafe', 0, 0.02, 0.75), ('guardLeft', PACK + 'strafe_2', 0, 0.02, 0.75)
)
# 斬撃は判定の始まりと終わりが data/combat.ts の activeFrom と activeTo に来るように、時刻を対応させる
ATTACKS = {
    'light1': (
        [(PACK + 'slash_2', [(0, 0.27), (0.17, 0.6), (0.36, 0.91)]), (PACK + 'slash', [(0.36, 0.78), (1.05, 1.51)])], (0.04, 0.2, 0.35)
    ),
    'light2': (
        [(PACK + 'slash_2', [(0, 0.97), (0.16, 1.16), (0.34, 1.37), (0.4, 1.44)]), (PACK + 'slash_3', [(0.4, 1.02), (1.05, 1.67)])], None
    ),
    'light3': ([(PACK + 'slash_2', [(0, 1.62), (0.42, 2.38), (0.58, 2.55), (1.35, 3.54)])], None),
    'heavy': ([(PACK + 'attack_3', [(0, 0.14), (0.46, 0.69), (0.67, 0.91), (1.45, 1.74)])], None),
    # 駆け込んで両足で踏み切り、頭上から振り下ろして深く沈む
    'leap': (
        [(PACK + 'attack', [(0, 0.02), (0.25, 0.42), (0.3, 0.49), (0.7, 1.05), (0.85, 1.25), (1.05, 1.55), (1.1, 1.68), (1.6, 2.3)])],
        (0.3, 0.82, 1)
    )
}
# 納刀したまま始める攻撃で、鞘から抜く演技の時刻。2点目を data/combat.ts の drawAt に合わせる
UNSHEATHES = {'leap': [(0, 0.22), (0.18, 0.62), (0.45, 1.1)]}
# 走る速さと減速。data/player.ts の runSpeed と deceleration に合わせる
BRAKING = (4.8, 15)
# 上体を回す軸と角度 (度)、判定の始まりと終わり。連続攻撃は前へ倒し、跳躍攻撃は体の右へ流れる刃を正面へ戻す
FORWARD, LEFTWARD = (1.0, 0, 0), (0, 1.0, 0)
TORSO_TURNS = {'light1': (FORWARD, 20, 0.17, 0.36), 'light2': (FORWARD, 15, 0.16, 0.34), 'leap': (LEFTWARD, 24, 0.72, 0.87)}
ACTIONS = (
    ('dodge', [('sprinting_forward_roll', [(0, 0.05), (0.54, 0.95), (0.74, 1.16)])], True),
    ('stop', [('run_to_stop', [(0, 0), (0.9, 0.9)])], False),
    ('guardRaise', [(PACK + 'block', [(0, 0.1), (0.26, 0.57)])], False),
    ('guardHit', [(PACK + 'impact', [(0, 0.03), (0.34, 0.45)])], False),
    ('guardBreak', [(PACK + 'impact_3', [(0, 0.06), (0.95, 0.7)])], False),
    ('hurtArmed', [(PACK + 'impact_2', [(0, 0.04), (0.55, 0.8)])], False),
    ('hurt', [('getting_hit', [(0, 0.95), (0.18, 1.5), (0.7, 2.9)])], False),
    ('dead', [(PACK + 'death', [(0, 0.1), (1.9, 2.29)])], True),
    ('draw', [('withdrawing_sword', [(0, 0.22), (0.2, 0.62), (0.52, 1.2)])], False),
    ('sheathe', [('sheath_sword_1', [(0, 0.12), (0.4, 1.0)]), ('sheath_sword_2', [(0.4, 0.05), (0.66, 0.5)])], False),
    ('drink', [('drinking', [(0, 2.3), (0.45, 3.7), (0.95, 4.9), (1.4, 5.6)])], False),
    ('land', [('landing', [(0, 0.47), (0.7, 1.4)])], False),
    ('hardLand', [('hard_landing', [(0, 0.22), (1.1, 1.75)])], False),
    # 魔術。2点目を data/magic.ts の castTime に合わせる
    ('castBolt', [(PACK + 'casting_2', [(0, 0.02), (0.42, 0.27), (0.62, 0.5), (0.95, 1.0)])], False),
    ('castBarrier', [(PACK + 'power_up', [(0, 0.05), (0.6, 0.62), (0.95, 1.5), (1.3, 2.3)])], False),
    ('castHeal', [(PACK + 'casting', [(0, 0.08), (0.4, 0.5), (1.15, 1.2)]), (PACK + 'power_up', [(1.15, 1.75), (1.6, 2.3)])], False)
)
# 日常の動き。UAL から取る
CHORES = (
    ('ual2.glb', 'open', [('Chest_Open', [(0, 0.05), (0.55, 0.62), (1.3, 1.35)])]),
    ('ual1.glb', 'touch', [('Interact', [(0, 0.1), (0.4, 0.6), (0.85, 1.05), (1.25, 1.8)])])
)


def main():
    folder, library, hero, output, path_output = sys.argv[1:]
    source, target = Source(folder), Target(hero)
    clips = [loop(source, target, name, parts, align) for name, parts, align in LOOPS]
    clips += [guard_walk(source, target, *walk) for walk in GUARD_WALKS]
    paths = {}
    for name, (parts, step) in ATTACKS.items():
        clip, advance = action(source, target, name, parts, True, step)
        if name in TORSO_TURNS:
            turn_torso(clip, *TORSO_TURNS[name])
        if name in UNSHEATHES:
            unsheathe(source, target, clip, UNSHEATHES[name])
        clips.append(clip)
        grip, blade = sword_path(target, clip)
        tip = grip + blade * BLADE_LENGTH + np.outer(advance, [0, 0, 1])
        speed = np.linalg.norm(np.gradient(tip, axis=0), axis=-1) * STEP
        fast = np.where(speed > speed.max() * 0.4)[0] / STEP
        print(f'{name}: 前進 {advance.max():.2f}m (終わり {advance[-1]:.2f}m), 切っ先 最高 {speed.max():.0f}m/s, 速い区間 {fast.min():.2f}〜{fast.max():.2f}s')
        paths[name] = {'step': 1 / STEP, 'grip': rounded(grip), 'blade': rounded(blade), 'advance': rounded(advance)}
        if name == 'leap':
            toes = [AT['LeftToeBase'], AT['RightToeBase']]
            height = forward(target, clip['root'], clip['rotation'])[:, toes, 1] - target.position[toes, 1]
            # 低い方の足の高さ。足首を曲げただけの数cmは跳んだことにしない
            paths[name]['lift'] = rounded(np.maximum(0, height.min(1) - 0.05))
    for name, parts, moves in ACTIONS:
        clip, advance = action(source, target, name, parts, moves, braking=BRAKING if name == 'stop' else None)
        if name == 'guardRaise':
            settle(clip, next(c for c in clips if c['name'] == 'guard'))
        clips.append(clip)
        if moves:
            print(f'{name}: 前進 {advance[-1]:.2f}m')
            paths[name] = {'step': 1 / STEP, 'advance': rounded(advance)}
    clips += [action(Library(os.path.join(library, file)), target, name, parts)[0] for file, name, parts in CHORES]
    for clip in clips:
        P = forward(target, clip['root'], clip['rotation'])
        toes = P[:, [AT['LeftToeBase'], AT['RightToeBase']], 1]
        print(f'{clip["name"]}: {clip["duration"]:.2f}s 速さ {clip.get("speed", "-")} つま先の最低 {toes.min():.3f}m 腰 {clip["root"][:, 1].min():.2f}〜{clip["root"][:, 1].max():.2f}m')
    motion_file.write(output, NAMES, target.parents, target.position, target.rotation, clips)
    with open(path_output, 'w') as file:
        json.dump(paths, file, separators=(',', ':'))


def rounded(values):
    return np.round(values, 4).tolist()


if __name__ == '__main__':
    main()
