"""住人の頭の載せ替えに使う寸法と、体から外す範囲。Blender を使わず numpy だけで動く。

座標は Blender のまま (Z が上、正面は -Y、単位は m)。glb の中の座標は、骨の逆行列に畳み込まれた縮尺を含む"""
import numpy as np

from gltf_motion import COMPONENTS, Rig, TYPES, quat_to_matrix

# 体と頭の材質の名前。画面の側では、これで部品を見分ける
BODY_MATERIAL, HEAD_MATERIAL = 'Material_0', 'Head_0'

# 首の軸の位置、襟の中へ下ろす首の下端 (前, 後ろ)、体の首の形を写すか、頭とみなす骨の重み、体から外す物の通り道 (x, y, z, 太さ)。
# skin は、新しい首からはみ出す元の肌。keep は体に残す襟で、正面からの角度 (度) ごとの、内側の半径と上端の高さ
BODIES = {
    # 背に垂れた頭巾の上端は、頭の骨に結び付いていても残す
    'merchant': {'axis': (-0.008, 0.0), 'bottom': (1.375, 1.41), 'tube': True, 'weight': 0.5, 'strip': [], 'lining': (1.382, 1.42),
        'keep': ((110, 130, 150, 180), (0.105, 0.12, 0.125, 0.125), (1.452, 1.46, 1.464, 1.464))
    },
    # 編んだ顎髭を外す。立ち襟は、頭の骨に結び付いていても残す
    'smith': {'axis': (0.0, 0.03), 'bottom': (1.452, 1.5), 'tube': True, 'weight': 0.5, 'reach': (0.1, 0.085),
        'strip': [[(0, -0.055, 1.6, 0.055), (0, -0.05, 1.49, 0.038)]], 'skin': [[(0, -0.035, 1.56, 0.055), (0, -0.035, 1.505, 0.052)]],
        'keep': ((60, 90, 120, 150, 180), (0.085, 0.095, 0.118, 0.13, 0.135), (1.565, 1.578, 1.592, 1.598, 1.598))
    },
    'keeper': {'axis': (-0.004, 0.02), 'bottom': (1.42, 1.43), 'tube': False, 'weight': 0.3, 'strip': []},
    'herbalist': {
        'axis': (-0.002, 0.03), 'bottom': (1.345, 1.4), 'tube': True, 'weight': 0.3,
        # 胸の右側へ垂れた編み髪
        'strip': [[(-0.09, 0.06, 1.5, 0.07), (-0.09, 0.03, 1.43, 0.06), (-0.1, -0.035, 1.36, 0.044), (-0.112, -0.09, 1.28, 0.038), (-0.117, -0.12, 1.19, 0.034)]]
    }
}

# plain_collar は仕事着の襟を使う人。頭に襟の縁、裏地、肩掛けを付けない。
# drop は、切った後に残る元の服の範囲 (端, 端)。
# brim は、切る面より下まで残す帽子の後ろの縁 (中心の y, 下端の高さ, 内側と外側の半径) と、それより下に写った元の服の色を塗り直す高さ。
# tuck は、首の筒が髪の上へ出るときに、うなじで筒の上端を下げ、髪の裏の段を奥へ引く長さ。
# neck は、体の首が頭に対して細すぎるときの、首の太さの半分 (横, 前, 後ろ)。裾は肩掛けの内側まで広げる。
# 体、素材、目の中心 (左の x, 右の x, z) と幅と高さの半分、切る面 (y=0 での高さ, 後ろへの傾き)、大きさの倍率
HEADS = {
    'farmer': {'plain_collar': True, 'body': 'smith', 'source': 'beekeeper', 'eyes': (-0.034, 0.035, 1.6445), 'half': (0.013, 0.006), 'cut': (1.586, 0.68), 'size': 1.0, 'drop': ((-0.13, -0.075, 1.54), (-0.05, 0.03, 1.572)), 'edge': 0x4a3a2a},
    'sawyer': {'body': 'smith', 'source': 'man-base-character', 'eyes': (-0.03, 0.0325, 1.663), 'half': (0.014, 0.006), 'cut': (1.51, 0.25), 'size': 1.12, 'edge': 0x5e4229},
    'wheelwright': {'plain_collar': True, 'body': 'smith', 'source': 'mechanic', 'eyes': (-0.0325, 0.036, 1.6825), 'half': (0.014, 0.006), 'cut': (1.555, 0.37), 'size': 1.06, 'edge': 0x51371f},
    'shepherd': {'plain_collar': True, 'body': 'merchant', 'source': 'man', 'eyes': (-0.031, 0.031, 1.66), 'half': (0.0145, 0.0075), 'cut': (1.546, 0.32), 'size': 1.08},
    'baker': {'body': 'merchant', 'source': 'fisherman', 'eyes': (-0.0375, 0.039, 1.5965), 'half': (0.014, 0.0055), 'cut': (1.505, 0.434), 'size': 0.98, 'brim': (0.02, 1.54, 0.068, 0.1105, 1.572), 'tuck': 0.003},
    'woodcutter': {'body': 'merchant', 'source': 'hiker', 'eyes': (-0.035, 0.033, 1.663), 'half': (0.0135, 0.0065), 'cut': (1.614, 0.65), 'size': 1.04},
    'drover': {'body': 'merchant', 'source': 'farmer', 'eyes': (-0.0405, 0.04, 1.716), 'half': (0.0175, 0.0125), 'cut': (1.59, 0.3), 'size': 0.9},
    'cowherd': {'body': 'keeper', 'source': 'woman-base-character', 'eyes': (-0.025, 0.0405, 1.5365), 'half': (0.0148, 0.0078), 'cut': (1.395, 0.15), 'size': 1.12, 'shawl': 0x5a4030},
    'charcoalBurner': {'body': 'keeper', 'source': 'jungle-explorer', 'eyes': (-0.035, 0.035, 1.5325), 'half': (0.016, 0.0072), 'cut': (1.425, 0.445), 'size': 1.015, 'shawl': 0x454b52},
    'maid': {'body': 'keeper', 'source': 'nurse', 'eyes': (-0.046, 0.045, 1.4555), 'half': (0.023, 0.016), 'cut': (1.345, 0.1), 'size': 0.98, 'lift': -0.014, 'shawl': 0x54687a},
    'gardener': {'plain_collar': True, 'body': 'herbalist', 'source': 'judge', 'eyes': (-0.035, 0.034, 1.5425), 'half': (0.0145, 0.0065), 'cut': (1.443, 0.46), 'size': 1.04, 'neck': (0.053, 0.047, 0.05), 'shawl': 0x6e5a3e},
    'washer': {'body': 'herbalist', 'source': 'farmer-woman', 'eyes': (-0.04, 0.039, 1.546), 'half': (0.02, 0.0125), 'cut': (1.432, 0.1), 'size': 0.96, 'neck': (0.04, 0.042, 0.043), 'shawl': 0x56646e, 'hair_below': 1.33},
    'goatherd': {'body': 'herbalist', 'source': 'teen-girl', 'eyes': (-0.0335, 0.031, 1.4595), 'half': (0.0147, 0.0073), 'cut': (1.344, 0.27), 'size': 1.06, 'neck': (0.042, 0.044, 0.046), 'shawl': 0x7d4b30, 'hair': 0xc8622a},
    'innkeeper': {'plain_collar': True, 'body': 'herbalist', 'source': 'woman-in-sweater', 'eyes': (-0.0275, 0.042, 1.445), 'half': (0.0147, 0.0072), 'cut': (1.313, 0.27), 'size': 1.08, 'neck': (0.055, 0.054, 0.05), 'shawl': 0x6a3c42, 'triangles': 10000}
}


# 肩掛けの形。測る中心、襟元と裾の仰角 (度。後ろ、斜め後ろ、横、斜め前、正面)、襟元を丸める太さ
SHAWLS = {
    'herbalist': {'heart': (0, 0.035, 1.27), 'start': (62, 60, 58, 54, 47), 'end': (-14, 0, 12, -8, -24), 'roll': 0.009},
    'keeper': {'heart': (0, 0.045, 1.36), 'start': (66, 66, 68, 68, 66), 'end': (2, 10, 28, 28, 16), 'roll': 0.02}
}


class Body:
    """村人の glb から読んだ体。points は画面と同じ大きさの、骨を動かす前の位置"""

    def __init__(self, path):
        self.rig = Rig(path)
        skin = self.rig.json['skins'][0]
        self.joints = [self.rig.nodes[j]['name'] for j in skin['joints']]
        inverse = self.read(skin['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1)
        index = self.joints.index('Head')
        self.to_world = self.world(skin['joints'][index]) @ inverse[index]
        self.primitives = self.rig.json['meshes'][0]['primitives']
        first = self.primitives[0]['attributes']
        self.local = self.read(first['POSITION'])
        self.uv = self.read(first['TEXCOORD_0'])
        joints, weights = self.read(first['JOINTS_0'], raw=True), self.read(first['WEIGHTS_0'])
        self.weights = np.zeros((len(self.local), len(self.joints)))
        np.add.at(self.weights, (np.arange(len(self.local))[:, None], joints), weights)
        self.points = self.to_blender(self.local)

    def to_blender(self, local):
        x, y, z = (local @ self.to_world[:3, :3].T + self.to_world[:3, 3]).T
        return np.stack([x, -z, y], 1)

    def to_local(self, points):
        x, y, z = np.asarray(points, float).T
        inverse = np.linalg.inv(self.to_world)
        return np.stack([x, z, -y], 1) @ inverse[:3, :3].T + inverse[:3, 3]

    def triangles(self):
        """体と頭の面。手に持つ道具は含めない"""
        own = [p for p in self.primitives if self.rig.json['materials'][p['material']]['name'] in (BODY_MATERIAL, HEAD_MATERIAL)]
        return np.concatenate([self.read(p['indices'], raw=True).reshape(-1, 3).astype(int) for p in own])

    def read(self, number, raw=False):
        accessor = self.rig.json['accessors'][number]
        view = self.rig.json['bufferViews'][accessor['bufferView']]
        kind, width = TYPES[accessor['componentType']], COMPONENTS.get(accessor['type'], 2)
        size = np.dtype(kind).itemsize * width
        start, stride = view.get('byteOffset', 0) + accessor.get('byteOffset', 0), view.get('byteStride') or size
        rows = np.lib.stride_tricks.as_strided(np.frombuffer(self.rig.binary, np.uint8, offset=start), (accessor['count'], size), (stride, 1))
        out = np.frombuffer(rows.tobytes(), kind).reshape(accessor['count'], width)
        if raw:
            return out[:, 0] if width == 1 else out
        return np.maximum(out / np.iinfo(kind).max, -1) if accessor.get('normalized') else out.astype(float)

    def world(self, index):
        out = np.eye(4)
        while index != -1:
            node = self.rig.nodes[index]
            local = np.eye(4)
            if 'matrix' in node:
                local = np.array(node['matrix'], float).reshape(4, 4).T
            else:
                local[:3, :3] = quat_to_matrix(node.get('rotation', [0, 0, 0, 1])) * np.array(node.get('scale', [1, 1, 1]))
                local[:3, 3] = node.get('translation', [0, 0, 0])
            out = local @ out
            index = self.rig.parent[index]
        return out


def beyond(points, paths):
    """通り道の太さの内側にある点"""
    inside = np.zeros(len(points), bool)
    for a, b in ((np.array(a, float), np.array(b, float)) for path in paths for a, b in zip(path[:-1], path[1:])):
        along = b[:3] - a[:3]
        t = np.clip((points - a[:3]) @ along / (along @ along), 0, 1)
        inside |= np.linalg.norm(points - a[:3] - t[:, None] * along, axis=1) < a[3] + (b[3] - a[3]) * t
    return inside


def head_faces(body, kind, triangles):
    """頭を載せ替えるときに、体から外す面"""
    spec = BODIES[kind]
    head = body.weights[:, body.joints.index('Head')] > spec['weight']
    if 'keep' in spec:
        angles, inner, top = spec['keep']
        away = body.points[:, :2] - spec['axis']
        turn = np.degrees(np.abs(np.arctan2(away[:, 0], -away[:, 1])))
        head &= ~((turn >= angles[0]) & (np.hypot(*away.T) > np.interp(turn, angles, inner)) & (body.points[:, 2] < np.interp(turn, angles, top)))
    head |= beyond(body.points, spec['strip'])
    # 肌は、襟の端の面を巻き込まないよう、半分より多く入った面だけを外す
    gone = head[triangles].any(1) | (beyond(body.points, spec.get('skin', []))[triangles].sum(1) > 1)
    # 体から離れて宙に残る、葉や髪の切れ端も外す
    _, same = np.unique(body.points.round(5), axis=0, return_inverse=True)
    corners = same.ravel()[triangles]
    label = np.arange(corners.max() + 1)
    while True:
        lowest = label[corners[~gone]].min(1)
        before = label.copy()
        for k in range(3):
            np.minimum.at(label, corners[~gone][:, k], lowest)
        label = label[label]
        if (label == before).all():
            break
    part = label[corners[:, 0]]
    sizes = np.bincount(part[~gone], minlength=len(label))
    return gone | (sizes[part] < 200)
