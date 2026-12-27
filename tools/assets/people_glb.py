"""住人の GLB の書き出し。頭の頂点属性は体の骨へそのまま結び付けられる形で保存する。"""
import json
import struct

import numpy as np

from people_heads import HEAD_MATERIAL


def write_glb(path, document, binary):
    binary += b'\0' * (-len(binary) % 4)
    document['buffers'][0]['byteLength'] = len(binary)
    text = json.dumps(document, separators=(',', ':')).encode()
    text += b' ' * (-len(text) % 4)
    with open(path, 'wb') as file:
        file.write(struct.pack('<4sII', b'glTF', 2, 28 + len(text) + len(binary)))
        file.write(struct.pack('<I4s', len(text), b'JSON') + text)
        file.write(struct.pack('<I4s', len(binary), b'BIN\0') + binary)


def compact(attributes, faces):
    """首の裏当てと頭巾の裏地は、幅がなくなる所で段が重なる。
    量子化後も法線、UV、骨と重みまで同じ点だけをまとめ、つぶれた面と孤立点を除く。
    """
    columns = [np.ascontiguousarray(data).view(np.uint8) for data, *_ in attributes.values()]
    _, first, index = np.unique(np.concatenate(columns, axis=1), axis=0, return_index=True, return_inverse=True)
    mapped = first[index.ravel()[faces]]
    keep = (mapped != np.roll(mapped, 1, axis=1)).all(axis=1)
    vertices, indices = np.unique(mapped[keep], return_inverse=True)
    if len(vertices) >= 65536 or not len(vertices):
        raise ValueError(f'頭の頂点数が範囲外です: {len(vertices)}')
    return vertices, indices.reshape(-1, 3)


def write_head(path, person, attributes, faces, color, normal):
    return write_part(path, person, attributes, faces, color, HEAD_MATERIAL, normal)


def write_part(path, person, attributes, faces, color, material, normal=None):
    """頭と仕事着は同じ体の骨番号と座標で書く。骨格自体は体だけが持つ。"""
    vertices, faces = compact(attributes, faces)
    binary, views, accessors = b'', [], []

    def store(data, **view):
        nonlocal binary
        binary += b'\0' * (-len(binary) % 4)
        views.append({'buffer': 0, 'byteOffset': len(binary), 'byteLength': len(data), **view})
        binary += data
        return len(views) - 1

    numbers = {}
    for name, (data, kind, normalized, shape) in attributes.items():
        data = data[vertices]
        stride = data.dtype.itemsize * data.shape[1]
        accessors.append({'bufferView': store(data.tobytes(), target=34962, byteStride=stride), 'componentType': kind, 'normalized': normalized, 'count': len(data), 'type': shape})
        if name == 'POSITION':
            accessors[-1].update(min=data.min(0).tolist(), max=data.max(0).tolist())
        numbers[name] = len(accessors) - 1
    accessors.append({'bufferView': store(faces.astype('<u2').tobytes(), target=34963), 'componentType': 5123, 'count': faces.size, 'type': 'SCALAR'})
    pictures = [('color', color)]
    if normal is not None:
        pictures.append(('normal', normal))
    images = [{'bufferView': store(image), 'mimeType': 'image/webp', 'name': name} for name, image in pictures]
    document = {
        'asset': {'version': '2.0', 'generator': 'build_heads.py' if material == HEAD_MATERIAL else 'build_outfits.py'}, 'extensionsUsed': ['EXT_texture_webp', 'KHR_mesh_quantization'], 'extensionsRequired': ['EXT_texture_webp', 'KHR_mesh_quantization'],
        'scene': 0, 'scenes': [{'nodes': [0]}], 'nodes': [{'name': person, 'mesh': 0}],
        'meshes': [{'name': person, 'primitives': [{'attributes': numbers, 'indices': len(accessors) - 1, 'material': 0}]}],
        'materials': [{'name': material, 'doubleSided': True, 'pbrMetallicRoughness': {'baseColorTexture': {'index': 0}, 'metallicFactor': 0, 'roughnessFactor': 0.74}}],
        'textures': [{'sampler': 0, 'extensions': {'EXT_texture_webp': {'source': i}}} for i in range(len(images))], 'samplers': [{'magFilter': 9729, 'minFilter': 9987}],
        'images': images, 'accessors': accessors, 'bufferViews': views, 'buffers': [{'byteLength': 0}]
    }
    if normal is not None:
        document['materials'][0]['normalTexture'] = {'index': 1}
    write_glb(path, document, binary)
    return len(faces), len(vertices)
