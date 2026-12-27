"""住人の仕事で、ひねった腕を1周期で元に戻す。"""
import numpy as np

from gltf_motion import matrix_to_quat, quat_to_matrix


def close_twist(forearm, wrist_offset):
    """繰り返しの最後に残ったねじれを、手を戻す後半で滑らかに解く。
    前腕のローカル座標で手首への軸だけを回す。手首の位置と手のワールド回転は変えない。
    """
    axis = wrist_offset / np.linalg.norm(wrist_offset)
    delta = matrix_to_quat(forearm[-1].T @ forearm[0])
    if delta[3] < 0:
        delta = -delta
    half = np.arctan2(delta[:3] @ axis, delta[3])
    if abs(half) < 1e-6:
        return forearm
    t = np.clip(np.linspace(-1, 1, len(forearm)), 0, 1)
    angle = half * t * t * (3 - 2 * t)
    rotation = np.column_stack([np.sin(angle)[:, None] * axis, np.cos(angle)])
    return forearm @ quat_to_matrix(rotation)
