"""村人の体から頭を別の部品に分け、載せ替える頭の、目の位置と肌の色を1つの json にまとめる。

使い方: python split_people.py 村人のglbのフォルダ 頭のjsonのフォルダ data/villagerHeads.json
頂点と画像は変えず、面の並びだけを分ける。何度実行しても結果は同じ"""
import io
import json
import os
import struct
import sys

import numpy as np
from PIL import Image

import people_heads as heads

np.seterr(all='ignore')
models, folder, output = sys.argv[1:]


def split(path, kind):
    body = heads.Body(path)
    document = body.rig.json
    triangles = body.triangles()
    head = heads.head_faces(body, kind, triangles)
    primitives = document['meshes'][0]['primitives']
    first = primitives[0]
    materials = document['materials']
    if not any(m['name'] == heads.HEAD_MATERIAL for m in materials):
        materials.append({**materials[first['material']], 'name': heads.HEAD_MATERIAL})
        accessor = document['accessors'][first['indices']]
        document['accessors'].append(dict(accessor))
        primitives.insert(1, {**first, 'indices': len(document['accessors']) - 1, 'material': len(materials) - 1})
    parts = triangles[~head], triangles[head]
    one, two = (document['accessors'][p['indices']] for p in primitives[:2])
    view = document['bufferViews'][one['bufferView']]
    kind_of = np.dtype(heads.TYPES[one['componentType']])
    one['count'], two['count'] = (part.size for part in parts)
    two['byteOffset'] = one.get('byteOffset', 0) + one['count'] * kind_of.itemsize
    for accessor in (one, two):
        accessor.pop('min', None)
        accessor.pop('max', None)
    data = np.concatenate(parts).astype(kind_of).tobytes()
    binary = bytearray(body.rig.binary)
    start = view.get('byteOffset', 0) + one.get('byteOffset', 0)
    binary[start:start + len(data)] = data
    text = json.dumps(document, separators=(',', ':')).encode()
    text += b' ' * (-len(text) % 4)
    with open(path, 'wb') as file:
        file.write(struct.pack('<4sII', b'glTF', 2, 28 + len(text) + len(binary)) + struct.pack('<I4s', len(text), b'JSON') + text + struct.pack('<I4s', len(binary), b'BIN\0') + binary)
    print(kind, '体', len(parts[0]), '面、頭', len(parts[1]), '面')
    return body


def hand_color(body):
    """手の肌の色 (リニア)。手袋なら None"""
    document = body.rig.json
    material = document['materials'][body.primitives[0]['material']]
    texture = document['textures'][material['pbrMetallicRoughness']['baseColorTexture']['index']]
    view = document['bufferViews'][document['images'][texture['extensions']['EXT_texture_webp']['source']]['bufferView']]
    start = view.get('byteOffset', 0)
    image = np.asarray(Image.open(io.BytesIO(body.rig.binary[start:start + view['byteLength']])).convert('RGB')) / 255
    hands = body.weights[:, [body.joints.index(side + 'Hand') for side in ('Left', 'Right')]].sum(1) > 0.8
    u, v = (np.clip(body.uv[hands], 0, 1) * (np.array(image.shape[1::-1]) - 1)).astype(int).T
    color = np.where(image[v, u] <= 0.04045, image[v, u] / 12.92, ((image[v, u] + 0.055) / 1.055) ** 2.4)
    skin = (color[:, 1] / np.maximum(color[:, 0], 1e-3) < 0.68) & (color @ [0.3, 0.6, 0.1] > 0.12)
    print('  手の肌の割合', round(float(skin.mean()), 2))
    return np.median(color[skin], 0) if skin.mean() > 0.4 else None


hands = {kind: hand_color(split(os.path.join(models, kind + '.glb'), kind)) for kind in heads.BODIES}
out = {}
for person, spec in heads.HEADS.items():
    face = json.load(open(os.path.join(folder, person + '.json')))
    hand = hands[spec['body']]
    # 顔に合わせて、手の肌に掛ける色
    face['skin'] = [1, 1, 1] if hand is None else [round(float(v), 3) for v in np.clip(np.array(face['skin']) / hand, 0.25, 2)]
    out[person] = face
with open(output, 'w') as file:
    file.write('{\n' + ',\n'.join(f'  {json.dumps(person)}: {json.dumps(face)}' for person, face in out.items()) + '\n}\n')
