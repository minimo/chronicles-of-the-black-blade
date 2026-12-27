"""住人のアクションを Blender とゲーム用ファイルの間で変換する。Blender 5.1 用。"""
import math

import bpy
import numpy as np
from mathutils import Matrix, Quaternion, Vector

FPS = 30
UP = Quaternion((1, 0, 0), math.pi / 2)


def quaternion(values):
    x, y, z, w = values
    return Quaternion((w, x, y, z)).normalized()


class BoneSpace:
    """ゲームの親相対の回転と、Blender の基準姿勢からの回転差を相互に変換する。"""

    def __init__(self, rig, motions, bind):
        self.root = bind @ rig.data.bones[motions.bones[0]['name']].matrix_local
        self.root_range = motions.root_range
        self.axes = []
        rest = [UP @ quaternion(b['rotation']) for b in motions.bones]
        for i, bone in enumerate(motions.bones):
            pose = rig.pose.bones[bone['name']]
            basis = (bind @ pose.bone.matrix_local).to_quaternion()
            parent = rest[bone['parent']] if bone['parent'] >= 0 else UP
            # 親の基準軸からこの骨の基準軸へ。各フレームで親をたどり直さずに済む
            self.axes.append((pose, basis.inverted() @ parent, rest[i].inverted() @ basis))

    def decode(self, samples):
        frames = samples.astype(float) / 32767
        inverse = self.root.inverted()
        locations = [inverse @ (UP @ Vector(p * self.root_range)) for p in frames[:, :3]]
        yield self.axes[0][0], 'location', np.array(locations)
        rotations = frames[:, 3:].reshape(len(frames), -1, 4)
        for i, (bone, left, right) in enumerate(self.axes):
            values = [left @ quaternion(q) @ right for q in rotations[:, i]]
            yield bone, 'rotation_quaternion', np.array(values)

    def encode(self, samples, channels):
        """編集したキーだけを再量子化し、読み戻しだけで値がずれるのを避ける。"""
        root = channels[self.axes[0][0].path_from_id('location')]
        points = np.array([UP.inverted() @ (self.root @ Vector(v)) for v in root])
        if not np.isfinite(points).all() or np.abs(points).max() > self.root_range:
            raise ValueError('腰の位置が保存範囲外です')
        samples[:, :3] = np.rint(points / self.root_range * 32767)
        rotations = samples[:, 3:].reshape(len(samples), -1, 4)
        for i, (bone, left, right) in enumerate(self.axes):
            values = channels[bone.path_from_id('rotation_quaternion')]
            if not np.isfinite(values).all() or np.any(np.linalg.norm(values, axis=1) < 1e-6):
                raise ValueError(f'{bone.name} の回転を読み取れません')
            a, b = left.inverted(), right.inverted()
            local = np.array([a @ Quaternion(v).normalized() @ b for v in values])[:, [1, 2, 3, 0]]
            old = rotations[:, i].astype(float)
            unit = old / np.linalg.norm(old, axis=1, keepdims=True)
            local[(unit * local).sum(1) < 0] *= -1
            edited = np.linalg.norm(local - unit, axis=1) > 1e-6
            old[edited] = np.rint(local[edited] * 32767)
            # クォータニオンの符号をそろえ、ゲームでの線形補間を短い回転にする
            flips = np.cumsum((old[1:] * old[:-1]).sum(1) < 0) % 2
            old[1:] *= 1 - 2 * flips[:, None]
            rotations[:, i] = old


def times(clip):
    return np.linspace(1, 1 + FPS * clip['duration'], clip['frames'], dtype=np.float32)


def make_action(rig, space, motions, kind, name):
    clip = motions.clips[name]
    action = bpy.data.actions.new(f'{kind} / {name}')
    action.use_fake_user = True
    slot = action.slots.new('OBJECT', rig.name)
    strip = action.layers.new('Pose').strips.new(type='KEYFRAME')
    bag = strip.channelbag(slot, ensure=True)
    frames = times(clip)
    if 'beat' in clip:
        action.pose_markers.new('beat').frame = round(1 + FPS * clip['beat'])
    for bone, prop, values in space.decode(motions.samples(name)):
        for index, channel in enumerate(values.T):
            curve = bag.fcurves.new(bone.path_from_id(prop), index=index, group_name=bone.name)
            points = np.column_stack([frames, channel]).astype(np.float32)
            if np.all(channel == channel[0]):
                points = points[[0, -1]]
            curve.keyframe_points.add(len(points))
            curve.keyframe_points.foreach_set('co', points.ravel())
            for key in curve.keyframe_points:
                key.interpolation = 'LINEAR'
            if clip['loop']:
                curve.modifiers.new('CYCLES')
            curve.update()
    return action


def read_action(rig, motions, kind, name):
    """元の時刻でアクションの F カーブを採取する。ファイルの尺、接触時刻、握りは変更しない。"""
    action = bpy.data.actions[f'{kind} / {name}']
    layer, = action.layers
    strip, = layer.strips
    bag, = strip.channelbags
    clip = motions.clips[name]
    frames = times(clip)
    space = BoneSpace(rig, motions, Matrix(np.array(rig['bind']).reshape(4, 4)))
    channels = {}
    paths = {space.axes[0][0].path_from_id('location'): 3}
    paths.update({bone.path_from_id('rotation_quaternion'): 4 for bone, _, _ in space.axes})
    for path, size in paths.items():
        curves = [bag.fcurves.find(path, index=i) for i in range(size)]
        if None in curves:
            raise ValueError(f'{path} のキーが不足しています')
        channels[path] = np.array([[curve.evaluate(float(t)) for curve in curves] for t in frames])
    if sum(paths.values()) != len(bag.fcurves):
        raise ValueError('腰の位置と各骨のクォータニオン以外のカーブがあります')
    samples = motions.samples(name)
    space.encode(samples, channels)
    if clip['loop']:
        ends = samples[[0, -1]].astype(float)
        rotations = ends[:, 3:].reshape(2, -1, 4)
        # 符号が逆でも同じ回転。量子化の丸め誤差は許す
        error = np.minimum(np.linalg.norm(rotations[0] - rotations[1], axis=1),
                           np.linalg.norm(rotations[0] + rotations[1], axis=1))
        if np.max(error) > 3 or np.max(np.abs(ends[0, :3] - ends[1, :3])) > 1:
            raise ValueError(f'{action.name} の最初と最後の姿勢がつながっていません')
