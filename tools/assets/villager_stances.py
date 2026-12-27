"""住人の立ち姿と歩行を整え、仕事着ごとに重心、肘と手の置き方を決める。"""
import json
from pathlib import Path
import struct
import sys

import numpy as np

from gltf_motion import matrix_to_quat, quat_to_matrix
from motion_file import MotionFile

# 支持脚へ寄せる距離、半歩前へ出す足の前後差、前傾とひねり (度)、左右の手首 (m)
STANCES = {
    'smith': {
        'farm': (.048, .146, 6, -7, (.297, .91, .119), (-.268, .945, .124)),
        'workshop': (-.045, -.125, 2, 6, (.149, 1.116, .186), (-.283, .913, .102))
    },
    'merchant': {'pasture': (-.037, -.115, 3, 8, (.239, .814, .083), (-.122, .95, .194))},
    'herbalist': {
        'garden': (.039, .123, 5, -7, (.227, .875, .113), (-.202, .94, .149)),
        'inn': (-.029, -.085, 1, 4, (.09, .989, .182), (-.074, 1.047, .233))
    },
    'keeper': {'kiln': (-.043, -.155, 5, 6, (.248, .918, .103), (-.232, .948, .155))}
}


def unit(vector):
    return vector / np.linalg.norm(vector)


def turn(axis, degrees):
    half = np.radians(degrees) / 2
    return quat_to_matrix([*(unit(axis) * np.sin(half)), np.cos(half)])


def swing(before, after):
    a, b = unit(before), unit(after)
    return quat_to_matrix(unit(np.array([*np.cross(a, b), 1 + a @ b])))


def reach(rest, start, end, pole):
    """二つの骨を曲げ、長さを変えずに足首や手首を指定位置へ近づける。"""
    a, b = np.diff(rest, axis=0)
    u, v = np.linalg.norm(a), np.linalg.norm(b)
    axis = unit(end - start)
    length = np.clip(np.linalg.norm(end - start), abs(u - v) + .01, (u + v) * .998)
    along = (u*u - v*v + length*length) / (2*length)
    bend = unit(pole - axis * (pole @ axis)) * np.sqrt(max(0, u*u - along*along))
    return swing(a, axis * along + bend), swing(b, axis * (length - along) - bend)


# かかとから靴先までの基準姿勢の向き。足首から指の骨への向きとは異なる
SHOE_ANGLE = {'smith': 6, 'merchant': 14, 'herbalist': 7, 'keeper': 9}
SIDES = [('Left', 1), ('Right', -1)]


def legs(kind, sign, rest, hip, foot, angle, pitch=0):
    """膝は靴の長手方向に曲げる。足首には元から開いている角度を引いた分だけ回転を与える。"""
    forward = turn([0, 1, 0], sign * angle)
    thigh, shin = reach(rest, hip, foot, forward[:, 2])
    shoe = forward @ turn([1, 0, 0], pitch) @ turn([0, 1, 0], -sign * SHOE_ANGLE[kind])
    return thigh, shin, shoe


def write_rotations(out, rotations):
    q = matrix_to_quat(rotations)
    for i in range(1, len(q)):
        q[i][(q[i] * q[i-1]).sum(1) < 0] *= -1
    out[:] = np.rint(32767 * q.reshape(len(out), -1))


def align_legs(kind, motions, name):
    """移し替えた動きの両脚を解き直す。作業の腰、手元、接触の時刻と歩きの前後の歩幅は保つ。"""
    bones = motions.bones
    rest = np.array([b['position'] for b in bones])
    basis = quat_to_matrix([b['rotation'] for b in bones])
    frames = motions.samples(name)
    q = frames[:, 3:].reshape(len(frames), -1, 4).astype(float)
    world = quat_to_matrix(q / np.linalg.norm(q, axis=2, keepdims=True))
    pos = np.zeros((len(frames), *rest.shape))
    pos[:, 0] = frames[:, :3] * (motions.root_range / 32767)
    if name == 'idle':
        pos[:, 0, 0] *= .4
        frames[:, 0] = np.rint(pos[:, 0, 0] * 32767 / motions.root_range)
    elif name == 'lean':
        # 柵にもたれる動きの腰が、脚の届く高さを越えないようにする
        pos[:, 0, 1] -= .032
        frames[:, 1] = np.rint(pos[:, 0, 1] * 32767 / motions.root_range)
    for i, b in enumerate(bones[1:], 1):
        parent = b['parent']
        pos[:, i] = pos[:, parent] + world[:, parent] @ (basis[parent].T @ (rest[i] - rest[parent]))
        world[:, i] = world[:, parent] @ world[:, i]
    common = name in ('idle', 'talk', 'wait', 'lean')
    for side, sign in SIDES:
        leg = next(i for i, b in enumerate(bones) if b['name'] == side + 'UpLeg')
        foot = leg + 2
        width = abs(rest[leg, 0] - rest[0, 0])
        depth = pos[:, foot, 2].mean()
        if name == 'pick':
            # 屈んで拾う瞬間にも前足の裏を地面につける
            depth = .13 if sign == 1 else -.065
        rotations = []
        for f, pose in enumerate(pos):
            if name == 'walk':
                # 歩きではかかとを上げる角度を残す。足を振り出す先は進行方向に合わせる
                sole = world[f, foot] @ basis[foot].T @ turn([0, 1, 0], sign * SHOE_ANGLE[kind])
                pitch = np.degrees(np.arctan2(-sole[1, 2], sole[1, 1]))
                target = pose[foot].copy()
                target[0] = sign * max(.073, abs(target[0]))
                angle = 3
            else:
                # 休むときは腰幅、力を入れるときだけ足を少し開き、前後にずらす
                target = [sign * width * (1 if common else 1.22), rest[foot, 1],
                          .025 + sign * .039 if common else depth]
                angle, pitch = (4 if common else 7), 0
            delta = legs(kind, sign, rest[leg:foot+1], pose[leg], target, angle, pitch)
            new = np.array(delta) @ basis[leg:foot+1]
            rotations.append([world[f, 0].T @ new[0], new[0].T @ new[1], new[1].T @ new[2]])
        write_rotations(frames[:, 3+4*leg:3+4*(foot+1)], rotations)
        if name != 'walk':
            toe = foot + 1
            frames[:, 3+4*toe:3+4*(toe+1)] = np.rint(32767 * matrix_to_quat(basis[foot].T @ basis[toe]))


def stance(kind, motions, settings):
    shift, step, lean, twist, left, right = settings
    bones = motions.bones
    indices = {b['name']: i for i, b in enumerate(bones)}
    rest = np.array([b['position'] for b in bones])
    basis = quat_to_matrix([b['rotation'] for b in bones])
    # 待機中はゆっくり動くので3コマごとに採る。継ぎ目の最後のコマも残す
    original = motions.samples('idle')
    frames = original[np.rint(np.linspace(0, len(original)-1, 101)).astype(int)].copy()
    q = frames[:, 3:].astype(float).reshape(len(frames), -1, 4)
    # 元の大きな重心移動を抑え、胸の上下と顔を振る動きを残す
    weight = np.full((len(bones), 1), .28)
    weight[0] = .12
    weight[indices['Head']] = .65
    q = q[0] + weight * (q - q[0])
    local = quat_to_matrix(q / np.linalg.norm(q, axis=2, keepdims=True))
    spread = abs(rest[indices['LeftUpLeg'], 0] - rest[0, 0]) * .96
    feet = {}
    for side, sign in SIDES:
        leg = indices[side + 'UpLeg']
        feet[leg] = np.array([sign * spread, rest[leg+2, 1], .02 - sign * step/2])
    root = frames[:, :3] * (motions.root_range / 32767)
    result = local.copy()
    for f, sample in enumerate(local):
        world = sample.copy()
        for i, b in enumerate(bones):
            if b['parent'] >= 0:
                world[i] = world[b['parent']] @ sample[i]
        delta = world @ basis.transpose(0, 2, 1)
        pos = rest.copy()
        pos[0] = root[0] + [shift, .022, 0] + (root[f] - root[0]) * [.38, .22, .2]
        # 両足の届く高さまで腰を落とし、支える側の膝を軽くゆるめる
        for leg, foot in feet.items():
            hip = pos[0] + delta[0] @ (rest[leg] - rest[0])
            length = np.linalg.norm(np.diff(rest[leg:leg+3], axis=0), axis=1).sum() - .004
            height = np.sqrt(length**2 - ((hip - foot)[[0, 2]]**2).sum())
            pos[0, 1] -= max(0, hip[1] - foot[1] - height)
        frames[f, :3] = np.rint(pos[0] * 32767 / motions.root_range)
        # 片側の肩を下げ、頭の傾きは上体よりも小さくする
        for name, amount in [('Spine02', .32), ('Spine01', .65), ('Spine', 1), ('neck', .78), ('Head', .42)]:
            i = indices[name]
            delta[i] = turn([0, 1, 0], twist * amount) @ turn([1, 0, 0], lean * amount) @ turn([0, 0, 1], shift * 57 * amount) @ delta[i]
        for side, sign, hand in [('Left', 1, left), ('Right', -1, right)]:
            shoulder = indices[side + 'Shoulder']
            delta[shoulder] = delta[indices['Spine']] @ turn([0, 0, 1], -sign * 6)
            for i in [indices['Spine02'], indices['Spine01'], indices['Spine'], shoulder, shoulder + 1, indices[side + 'UpLeg']]:
                parent = bones[i]['parent']
                pos[i] = pos[parent] + delta[parent] @ (rest[i] - rest[parent])
            leg = indices[side + 'UpLeg']
            delta[leg:leg+3] = legs(kind, sign, rest[leg:leg+3], pos[leg], feet[leg], 4)
            delta[leg+3] = delta[leg+2]
            arm = shoulder + 1
            # 手は腰の横か前。前腕の曲げに合わせて指先の向きも戻す
            wrist = np.array(hand) + [.52*shift, .007, 0] + (pos[0] - root[0] - [shift, .018, 0]) * .8
            delta[arm:arm+2] = reach(rest[arm:arm+3], pos[arm], wrist, np.array([sign*.56, -.24, -1]))
            inward = np.interp(abs(hand[0]), [.09, .16, .24], [72, 58, 32])
            delta[arm+2] = turn([0, 0, 1], -sign * inward) @ turn([1, 0, 0], -12)
        world = delta @ basis
        for i, b in enumerate(bones):
            if b['parent'] >= 0:
                result[f, i] = world[b['parent']].T @ world[i]
    write_rotations(frames[:, 3:], result)
    return frames


def add_stances(kind, path, align=False):
    motions = MotionFile(path)
    if align:
        for name in ('idle', 'talk', 'wait', 'lean', 'walk', 'pick', 'pour', 'work', 'till', 'chop', 'draw', 'scatter'):
            if name in motions.clips:
                align_legs(kind, motions, name)
    header = json.loads(motions.data[4:motions.start])
    generated = {'idle_' + name for name in STANCES[kind]}
    clips = [c for c in header['clips'] if c['name'] not in generated]
    offset = 0
    for clip in clips:
        clip['offset'] = offset
        offset += motions.samples(clip['name']).size
    chunks = [motions.samples(c['name']) for c in clips]
    for name, settings in STANCES[kind].items():
        frames = stance(kind, motions, settings)
        clips.append(dict(motions.clips['idle'], name='idle_' + name, frames=len(frames), offset=sum(c.size for c in chunks)))
        chunks.append(frames)
    header['clips'] = clips
    text = json.dumps(header, separators=(',', ':')).encode()
    text += b' ' * (-len(text) % 4)
    Path(path).write_bytes(struct.pack('<I', len(text)) + text + b''.join(chunk.tobytes() for chunk in chunks))


if __name__ == '__main__':
    for kind in STANCES:
        add_stances(kind, Path(sys.argv[1]) / f'{kind}.bin')
