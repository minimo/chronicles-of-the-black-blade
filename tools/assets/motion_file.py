"""変換した動きをゲーム用のファイルへ書き出す。形式は game/animation/MotionSet.ts と対になる"""
import json
import struct

import numpy as np

from gltf_motion import matrix_to_quat

ROOT_RANGE = 4.0


def write(path, names, parents, rest_position, rest_rotation, clips, more=None):
    """rest_* は基準姿勢のモデル座標。clips の各要素は name, rotation (時刻, 骨, 3, 3), root (時刻, 3), duration など。more は見出しに添える値"""
    header = {'rootRange': ROOT_RANGE, **(more or {}), 'bones': [], 'clips': []}
    for i, name in enumerate(names):
        header['bones'].append({
            'name': name, 'parent': parents[i],
            'position': np.round(rest_position[i], 5).tolist(),
            'rotation': np.round(matrix_to_quat(rest_rotation[i]), 6).tolist()
        })
    chunks = []
    offset = 0
    for clip in clips:
        rotation = clip['rotation']
        local = rotation.copy()
        for i, parent in enumerate(parents):
            if parent >= 0:
                local[:, i] = np.swapaxes(rotation[:, parent], -1, -2) @ rotation[:, i]
        q = matrix_to_quat(local)
        # 隣り合うコマで符号をそろえ、補間が遠回りしないようにする
        for f in range(1, len(q)):
            q[f][(q[f] * q[f - 1]).sum(-1) < 0] *= -1
        frames = np.concatenate([clip['root'] / ROOT_RANGE, q.reshape(len(q), -1)], 1)
        chunks.append(np.round(np.clip(frames, -1, 1) * 32767).astype('<i2'))
        meta = {key: value for key, value in clip.items() if key not in ('rotation', 'root')}
        header['clips'].append({**meta, 'frames': len(q), 'offset': offset})
        offset += chunks[-1].size
    text = json.dumps(header, separators=(',', ':')).encode()
    text += b' ' * (-len(text) % 4)
    with open(path, 'wb') as file:
        file.write(struct.pack('<I', len(text)) + text)
        for chunk in chunks:
            file.write(chunk.tobytes())


class MotionFile:
    """ゲーム用のファイルを読み、一部の動きだけを編集する。見出しと他の動きはそのまま残す。"""

    def __init__(self, path):
        with open(path, 'rb') as file:
            self.data = bytearray(file.read())
        self.start = 4 + struct.unpack_from('<I', self.data)[0]
        header = json.loads(self.data[4:self.start])
        self.root_range = header['rootRange']
        self.bones = header['bones']
        self.clips = {clip['name']: clip for clip in header['clips']}

    def samples(self, name):
        """各行は腰の位置と、親に対する各骨の回転 (x, y, z, w)。書き換えは data に反映される。"""
        clip = self.clips[name]
        stride = 3 + 4 * len(self.bones)
        offset = self.start + 2 * clip['offset']
        return np.frombuffer(self.data, '<i2', clip['frames'] * stride, offset).reshape(-1, stride)
