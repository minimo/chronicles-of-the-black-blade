"""スキャンした樅の木を主枝ごとに分ける。Blender の外で実行する (numpy, scipy が必要)。
使い方: python split_tree.py 素材フォルダ 出力フォルダ"""
import json
import sys

import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree

folder, output = sys.argv[1:]
document = json.load(open(f'{folder}/fir_tree_01.gltf'))
buffers = [open(f'{folder}/{b["uri"]}', 'rb').read() for b in document['buffers']]


def accessor(index):
    a = document['accessors'][index]
    view = document['bufferViews'][a['bufferView']]
    kind = {5126: np.float32, 5123: np.uint16, 5125: np.uint32}[a['componentType']]
    width = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3}[a['type']]
    start = view.get('byteOffset', 0) + a.get('byteOffset', 0)
    return np.frombuffer(buffers[view['buffer']], kind, a['count'] * width, start).reshape(-1, width)


def islands(count, triangles):
    ones = np.ones(len(triangles) * 2, np.int8)
    edges = (np.r_[triangles[:, 0], triangles[:, 1]], np.r_[triangles[:, 1], triangles[:, 2]])
    return connected_components(coo_matrix((ones, edges), (count, count)), False)


layout = {}
for tree, m in zip('abc', document['meshes']):
    parts = {}
    for p in m['primitives']:
        name = document['materials'][p['material']]['name'].replace('fir_tree_01_', '')
        parts[name] = (accessor(p['attributes']['POSITION']), accessor(p['attributes']['TEXCOORD_0']) if 'TEXCOORD_0' in p['attributes'] else None,
                       accessor(p['indices']).ravel().astype(np.int64).reshape(-1, 3))
    trunk = parts[next(n for n in parts if n.startswith('trunk'))][0]
    heights = np.linspace(0, trunk[:, 1].max(), 24)
    axis = np.array([np.median(trunk[np.abs(trunk[:, 1] - h) < 0.5], 0) if (np.abs(trunk[:, 1] - h) < 0.5).any() else [0, h, 0] for h in heights])
    axis_at = lambda y: np.stack([np.interp(y, heights, axis[:, 0]), np.interp(y, heights, axis[:, 2])], 1)

    pos, uv, tri = parts['bark']
    count, label = islands(len(pos), tri)
    radial = np.linalg.norm(pos[:, [0, 2]] - axis_at(pos[:, 1]), axis=1)
    root = np.full(count, 9.0)
    np.minimum.at(root, label, radial)
    size = np.zeros(count)
    np.maximum.at(size, label, radial)
    primary = (root < 0.22) & (size - root > 0.35)
    ids = np.where(primary)[0]
    owned = np.isin(label, ids)
    owner = label.copy()
    nearest = cKDTree(pos[owned]).query(pos[~owned])[1]
    # 孫枝は、最も近い主枝に属させる
    vote = label[owned][nearest]
    for k in np.unique(label[~owned]):
        chosen = label[~owned] == k
        owner[label == k] = np.bincount(vote[chosen]).argmax()
    twig, twig_uv, twig_tri = parts['twig']
    twig_owner = owner[cKDTree(pos).query(twig, workers=-1)[1]]
    print(tree, 'primary', len(ids), 'height', round(float(trunk[:, 1].max()), 2))

    branches = []
    for k in ids:
        own = pos[owner == k]
        needles = twig[twig_owner == k]
        if len(needles) < 300:
            continue
        near = radial[owner == k]
        base = own[near.argmin()]
        outward = needles.mean(0) - base
        forward = outward * [1, 0.35, 1]
        forward /= np.linalg.norm(forward)
        side = np.cross([0, 1, 0], forward)
        side /= np.linalg.norm(side)
        up = np.cross(forward, side)
        local = (needles - base) @ np.stack([forward, side, up], 1)
        reach = np.percentile(local[:, 0], 99.5)
        width = np.percentile(np.abs(local[:, 1]), 98) * 2
        bins = np.linspace(0, reach, 6)
        sag = [float(np.median(local[np.abs(local[:, 0] - b) < reach / 6, 2])) if (np.abs(local[:, 0] - b) < reach / 6).any() else 0.0 for b in bins]
        branches.append(dict(id=int(k), needles=len(needles), base=base.tolist(), forward=forward.tolist(), side=side.tolist(), up=up.tolist(), reach=float(reach), width=float(width), sag=sag))
    layout[tree] = branches
    if tree == 'a':
        # 葉のよく付いた、大きさの違う枝を手本に選ぶ
        ranked = sorted((b for b in branches if b['reach'] > 1.2), key=lambda b: -b['needles'] / (b['reach'] * b['width']))[:24]
        picks = sorted(ranked, key=lambda b: b['reach'] / b['width'])[::6][:4]
        for i, b in enumerate(picks):
            frame = np.stack([b['forward'], b['side'], b['up']], 1)
            data = {}
            for name, (p, u, t, own) in dict(bark=(pos, uv, tri, owner), twig=(twig, twig_uv, twig_tri, twig_owner)).items():
                chosen = own[t[:, 0]] == b['id']
                used, flat = np.unique(t[chosen].ravel(), return_inverse=True)
                data[name + '_p'] = (p[used] - b['base']) @ frame
                data[name + '_u'] = u[used]
                data[name + '_t'] = flat.reshape(-1, 3)
            np.savez(f'{output}/branch{i}.npz', reach=b['reach'], width=b['width'], **data)
            print('pick', i, b['needles'], round(b['reach'], 2), round(b['width'], 2))
json.dump(layout, open(f'{output}/branches.json', 'w'))
print({k: len(v) for k, v in layout.items()})
