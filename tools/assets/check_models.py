"""配信用 GLB の三角形数、つぶれた面、基準姿勢の寸法を調べる。元のファイルは書き換えない。"""
import argparse
from pathlib import Path
import struct
import sys

import numpy as np
import trimesh

from gltf_motion import Rig

MODELS = Path(__file__).resolve().parents[2] / 'public/assets/models'


def positions(rig, node_index, attributes):
    """量子化された座標を戻す。骨のあるモデルでは逆バインド行列に入った縮尺も戻す"""
    node = rig.nodes[node_index]
    points = rig.accessor(attributes['POSITION'])
    if points.shape[1] != 3:
        raise ValueError('頂点座標が3次元ではありません')
    if 'skin' not in node:
        return trimesh.transform_points(points, rig.world(node_index))

    skin = rig.json['skins'][node['skin']]
    matrices = np.array([rig.world(j) for j in skin['joints']])
    if 'inverseBindMatrices' in skin:
        inverse = rig.accessor(skin['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1)
        matrices = matrices @ inverse
    if 'JOINTS_1' in attributes:
        raise ValueError('1頂点に5本以上の骨を使うモデルには対応していません')
    joints = rig.accessor(attributes['JOINTS_0'], raw=True)
    weights = rig.accessor(attributes['WEIGHTS_0'])
    totals = weights.sum(axis=1, keepdims=True)
    if joints.dtype.kind != 'u' or np.any(totals <= 0) or np.any(weights < 0) or np.any(joints >= len(matrices)):
        raise ValueError('骨の番号または重みが不正です')
    blended = np.einsum('ij,ijkl->ikl', weights / totals, matrices[joints, :3])
    return np.einsum('ijk,ik->ij', blended[:, :, :3], points) + blended[:, :, 3]


def inspect_model(path):
    rig = Rig(path)
    triangles = collapsed = 0
    bounds = []
    for index, node in enumerate(rig.nodes):
        if 'mesh' not in node:
            continue
        for part in rig.json['meshes'][node['mesh']]['primitives']:
            if part.get('mode', 4) != 4:
                raise ValueError('三角形以外の描画形式です')
            vertices = positions(rig, index, part['attributes'])
            if not np.isfinite(vertices).all():
                raise ValueError('頂点座標に無限大か NaN があります')
            indices = rig.accessor(part['indices'], raw=True) if 'indices' in part else np.arange(len(vertices))
            if 'indices' in part and (indices.dtype.kind != 'u' or indices.ndim != 1):
                raise ValueError('面の頂点番号は符号なし整数で指定してください')
            if not len(indices) or len(indices) % 3 or indices.max() >= len(vertices):
                raise ValueError('面の頂点番号または個数が不正です')
            # 頂点の溶接や面の修復をさせず、配信される状態で数える
            mesh = trimesh.Trimesh(vertices=vertices, faces=indices.reshape(-1, 3), process=False)
            triangles += len(mesh.faces)
            collapsed += int(np.count_nonzero(mesh.area_faces == 0))
            bounds.append(mesh.bounds)
    if not bounds or collapsed == triangles:
        raise ValueError('面積のある三角形がありません')
    return triangles, collapsed, np.ptp(np.vstack(bounds), axis=0)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('paths', type=Path, nargs='*', default=[MODELS], help='GLB またはフォルダ')
    parser.add_argument('--max-triangles', type=int, help='1ファイルごとの三角形数の上限')
    args = parser.parse_args()
    paths = set()
    for path in args.paths:
        if path.is_dir():
            files = list(path.rglob('*.glb'))
            if not files:
                parser.error(f'GLB がありません: {path}')
            paths.update(files)
        else:
            paths.add(path)
    total = failed = 0
    print('三角形数   面積0     X × Y × Z (基準姿勢)     ファイル')
    for path in sorted(paths):
        name = path.relative_to(MODELS) if path.is_relative_to(MODELS) else path
        try:
            count, collapsed, size = inspect_model(path)
            total += count
            dims = ' × '.join(f'{value:.3f}' for value in size)
            print(f'{count:8d} {collapsed:6d}    {dims:26s} {name}')
            if args.max_triangles is not None and count > args.max_triangles:
                raise ValueError(f'三角形数 {count} が上限 {args.max_triangles} を超えています')
        except (ValueError, KeyError, IndexError, TypeError, OSError, struct.error) as error:
            print(f'{name}: {error}', file=sys.stderr)
            failed += 1
    print(f'{len(paths)} ファイル、三角形 {total:,} 枚、エラー {failed} 件')
    return int(failed > 0)


if __name__ == '__main__':
    sys.exit(main())
