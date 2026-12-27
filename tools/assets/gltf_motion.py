"""glb から骨の姿勢と動きを読み取る。Blender を使わず numpy だけで動く。"""
import json
import os
import struct

import numpy as np

COMPONENTS = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}
TYPES = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}


def quat_to_matrix(q):
    x, y, z, w = np.moveaxis(np.asarray(q, float), -1, 0)
    return np.stack([
        np.stack([1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], -1),
        np.stack([2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], -1),
        np.stack([2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)], -1)
    ], -2)


def matrix_to_quat(m):
    """正規直交行列の配列 (..., 3, 3) を (x, y, z, w) へ直す"""
    m = np.asarray(m, float)
    shape = m.shape[:-2]
    m = m.reshape(-1, 3, 3)
    trace = np.trace(m, axis1=1, axis2=2)
    # 4通りの式のうち、最も桁落ちしないものを選ぶ
    candidates = np.stack([
        np.stack([1 + 2 * m[:, 0, 0] - trace, m[:, 0, 1] + m[:, 1, 0], m[:, 0, 2] + m[:, 2, 0], m[:, 2, 1] - m[:, 1, 2]], -1),
        np.stack([m[:, 0, 1] + m[:, 1, 0], 1 + 2 * m[:, 1, 1] - trace, m[:, 1, 2] + m[:, 2, 1], m[:, 0, 2] - m[:, 2, 0]], -1),
        np.stack([m[:, 0, 2] + m[:, 2, 0], m[:, 1, 2] + m[:, 2, 1], 1 + 2 * m[:, 2, 2] - trace, m[:, 1, 0] - m[:, 0, 1]], -1),
        np.stack([m[:, 2, 1] - m[:, 1, 2], m[:, 0, 2] - m[:, 2, 0], m[:, 1, 0] - m[:, 0, 1], 1 + trace], -1)
    ], 1)
    scores = np.stack([candidates[:, i, i] for i in range(4)], -1)
    chosen = candidates[np.arange(len(m)), scores.argmax(-1)]
    return (chosen / np.linalg.norm(chosen, axis=-1, keepdims=True)).reshape(*shape, 4)


class Rig:
    """glb の骨組みと動き。座標は glTF のまま (Y 上、正面 +Z)"""

    def __init__(self, path):
        with open(path, 'rb') as file:
            magic, version, size = struct.unpack('<4sII', file.read(12))
            if magic != b'glTF' or version != 2 or size != os.fstat(file.fileno()).st_size:
                raise ValueError('GLB のヘッダーまたは長さが不正です')
            length, tag = struct.unpack('<I4s', file.read(8))
            if tag != b'JSON':
                raise ValueError('GLB に JSON がありません')
            self.json = json.loads(file.read(length))
            length, tag = struct.unpack('<I4s', file.read(8))
            if tag != b'BIN\0' or length > size - file.tell():
                raise ValueError('GLB のバイナリデータが不正です')
            self.binary = file.read(length)
        self.nodes = self.json['nodes']
        self.parent = [-1] * len(self.nodes)
        for index, node in enumerate(self.nodes):
            for child in node.get('children', []):
                self.parent[child] = index
        self.order = []
        for index in range(len(self.nodes)):
            chain = []
            while index != -1 and index not in self.order:
                if index in chain:
                    raise ValueError('ノードの親子関係が循環しています')
                chain.append(index)
                index = self.parent[index]
            self.order.extend(reversed(chain))
        self.index = {node['name']: i for i, node in enumerate(self.nodes) if 'name' in node}
        self.clips = {a['name']: a for a in self.json.get('animations', [])}

    def accessor(self, index, raw=False):
        """頂点属性を交互に詰めた GLB では、同じ属性の次の値まで byteStride だけ進む"""
        a = self.json['accessors'][index]
        if 'sparse' in a:
            raise ValueError('疎なアクセサには対応していません')
        view = self.json['bufferViews'][a['bufferView']]
        kind = np.dtype(TYPES[a['componentType']]).newbyteorder('<')
        width = COMPONENTS[a['type']]
        start = view.get('byteOffset', 0)
        data = memoryview(self.binary)[start:start + view['byteLength']]
        stride = view.get('byteStride', width * kind.itemsize)
        if stride < width * kind.itemsize:
            raise ValueError('頂点属性の間隔が狭すぎます')
        values = np.ndarray((a['count'], width), kind, buffer=data, offset=a.get('byteOffset', 0),
                            strides=(stride, kind.itemsize))
        if raw:
            return values[:, 0] if width == 1 else values
        if a.get('normalized'):
            return np.maximum(values / np.iinfo(kind).max, -1)
        return values.astype(float)

    def world(self, index):
        out = np.eye(4)
        while index != -1:
            node = self.nodes[index]
            local = np.eye(4)
            if 'matrix' in node:
                local = np.array(node['matrix'], float).reshape(4, 4).T
            else:
                local[:3, :3] = quat_to_matrix(node.get('rotation', [0, 0, 0, 1])) * np.array(node.get('scale', [1, 1, 1]))
                local[:3, 3] = node.get('translation', [0, 0, 0])
            out = local @ out
            index = self.parent[index]
        return out

    def duration(self, clip):
        return max(self.accessor(s['input'])[-1, 0] for s in self.clips[clip]['samplers'])

    def sample(self, clip, times):
        """各時刻の全ノードのワールド行列 (時刻, ノード, 4, 4)。clip が None なら基準姿勢"""
        times = np.atleast_1d(np.asarray(times, float))
        count = len(times)
        t = np.zeros((count, len(self.nodes), 3))
        r = np.tile([0.0, 0, 0, 1], (count, len(self.nodes), 1))
        s = np.ones((count, len(self.nodes), 3))
        for i, node in enumerate(self.nodes):
            t[:, i] = node.get('translation', [0, 0, 0])
            r[:, i] = node.get('rotation', [0, 0, 0, 1])
            s[:, i] = node.get('scale', [1, 1, 1])
        if clip is not None:
            animation = self.clips[clip]
            for channel in animation['channels']:
                sampler = animation['samplers'][channel['sampler']]
                keys = self.accessor(sampler['input'])[:, 0]
                values = self.accessor(sampler['output'])
                if sampler.get('interpolation') == 'CUBICSPLINE':
                    values = values.reshape(len(keys), 3, -1)[:, 1]
                target = {'translation': t, 'rotation': r, 'scale': s}[channel['target']['path']]
                target[:, channel['target']['node']] = self._interpolate(keys, values, times, channel['target']['path'] == 'rotation')
        world = np.zeros((count, len(self.nodes), 4, 4))
        for i in self.order:
            local = np.zeros((count, 4, 4))
            local[:, :3, :3] = quat_to_matrix(r[:, i]) * s[:, i][:, None, :]
            local[:, :3, 3] = t[:, i]
            local[:, 3, 3] = 1
            world[:, i] = local if self.parent[i] == -1 else world[:, self.parent[i]] @ local
        return world

    @staticmethod
    def _interpolate(keys, values, times, rotation):
        if len(keys) == 1:
            return np.repeat(values, len(times), 0)
        i = np.clip(np.searchsorted(keys, times, 'right') - 1, 0, len(keys) - 2)
        f = np.clip((times - keys[i]) / (keys[i + 1] - keys[i]), 0, 1)[:, None]
        a, b = values[i], values[i + 1]
        if rotation:
            b = np.where((a * b).sum(-1, keepdims=True) < 0, -b, b)
        mixed = a * (1 - f) + b * f
        return mixed / np.linalg.norm(mixed, axis=-1, keepdims=True) if rotation else mixed


def rotation_of(world):
    """縮尺を除いた向き"""
    m = world[..., :3, :3]
    return m / np.linalg.norm(m, axis=-2, keepdims=True)
