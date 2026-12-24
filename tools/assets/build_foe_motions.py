"""人型の敵の動きを作る。移し方は主人公と同じ (build_hero_motions.py)。

使い方: python build_foe_motions.py 種類 Mixamoのglbフォルダ 敵.glb 手の寸法.json 出力.bin [攻撃の軌道.json]
手の寸法は build_foes.py がモデルと一緒に書き出す。
"""
import json
import sys

import numpy as np

import motion_file
from build_hero_motions import (
    AT, NAMES, PACK, STEP, Source, Target, action, forward, guard_walk, loop, rounded, settle, sword_path
)

# 略奪者が剣を握る位置から切っ先まで。data/marauder.ts の bladeTo に合わせる
BLADE_LENGTH = 0.86
# 宙に浮く亡霊の、腰の上下と前後の揺れを残す割合
FLOAT_SWAY = 0.3

MARAUDER = {
    'loops': (
        ('idle', [PACK + 'idle_4', PACK + 'idle', PACK + 'idle_4', PACK + 'idle_3'], False),
        ('walk', [PACK + 'walk'], True), ('run', [PACK + 'run'], True), ('guard', [PACK + 'block_idle'], False)
    ),
    'walks': (
        ('guardForward', PACK + 'walk', -18, 0.08, 0.6), ('guardBack', PACK + 'walk_2', -18, 0.08, 0.65),
        ('guardRight', PACK + 'strafe', 0, 0.02, 0.75), ('guardLeft', PACK + 'strafe_2', 0, 0.02, 0.75)
    ),
    # 予備動作を長めに取り、判定の始まりと終わりを data/marauder.ts の activeFrom と activeTo に合わせる
    'attacks': {
        'slash': ([(PACK + 'slash_5', [(0, 0.02), (0.36, 0.3), (0.6, 0.48), (0.76, 0.66), (1.5, 1.36)])], (0.36, 0.7, 0.7)),
        'cleave': ([(PACK + 'slash_4', [(0, 0.5), (0.5, 0.98), (0.82, 1.32), (1.0, 1.5), (1.95, 2.44)])], (0.5, 0.92, 0.6)),
        'rush': ([(PACK + 'attack_2', [(0, 0.0), (0.42, 0.26), (0.68, 0.5), (0.86, 0.68), (1.65, 1.3)])], None)
    },
    'actions': (
        ('guardRaise', [(PACK + 'block', [(0, 0.1), (0.26, 0.57)])], False),
        ('guardHit', [(PACK + 'impact', [(0, 0.03), (0.34, 0.45)])], False),
        ('guardBreak', [(PACK + 'impact_3', [(0, 0.06), (1.1, 0.7)])], False),
        ('hurt', [(PACK + 'impact_2', [(0, 0.04), (0.6, 0.86)])], False),
        ('dead', [(PACK + 'death_2', [(0, 0.1), (2.6, 3.2)])], True)
    )
}
WRAITH = {
    'loops': (('idle', ['breathing_idle'], False),),
    'walks': (),
    'attacks': {},
    'actions': (
        ('cast', [(PACK + 'casting', [(0, 0.25), (0.62, 1.1), (1.0, 1.62), (1.18, 1.86), (2.1, 2.9)])], False),
        ('burst', [(PACK + 'power_up', [(0, 0.05), (0.7, 0.75), (1.05, 1.35), (1.9, 2.3)])], False),
        ('hurt', [(PACK + 'impact_2', [(0, 0.04), (0.7, 0.9)])], False),
        ('dead', [(PACK + 'impact_3', [(0, 0.05), (1.6, 0.6)])], False)
    )
}


def main():
    kind, folder, model, hands_path, output, *rest = sys.argv[1:]
    recipe = {'marauder': MARAUDER, 'wraith': WRAITH}[kind]
    size = json.load(open(hands_path))
    hands = {
        'handle': {'Left': size['leftHandle'], 'Right': size['handle']},
        'finger': {'Left': size['left'], 'Right': size['finger']}, 'grip': size['grip']
    }
    source, target = Source(folder), Target(model, hands)
    clips = [loop(source, target, name, parts, align) for name, parts, align in recipe['loops']]
    clips += [guard_walk(source, target, *walk) for walk in recipe['walks']]
    paths = {}
    standing = clips[0]['root'][0]
    for name, (parts, step) in recipe['attacks'].items():
        clip, advance = action(source, target, name, parts, True, step)
        clips.append(clip)
        grip, blade = sword_path(target, clip)
        tip = grip + blade * BLADE_LENGTH + np.outer(advance, [0, 0, 1])
        speed = np.linalg.norm(np.gradient(tip, axis=0), axis=-1) * STEP
        fast = np.where(speed > speed.max() * 0.4)[0] / STEP
        print(f'{name}: 前進 {advance[-1]:.2f}m 切っ先 最高 {speed.max():.0f}m/s 速い区間 {fast.min():.2f}〜{fast.max():.2f}s')
        paths[name] = {'step': 1 / STEP, 'grip': rounded(grip), 'blade': rounded(blade), 'advance': rounded(advance)}
    for name, parts, moves in recipe['actions']:
        clip, advance = action(source, target, name, parts, moves)
        if name == 'guardRaise':
            settle(clip, next(c for c in clips if c['name'] == 'guard'))
        clips.append(clip)
        if moves:
            paths[name] = {'step': 1 / STEP, 'advance': rounded(advance)}
    if kind == 'wraith':
        # 踏ん張る脚が無いので、しゃがみ込む動きや前後への揺れは小さくする
        for clip in clips:
            clip['root'][:] = standing + (clip['root'] - standing) * FLOAT_SWAY
    for clip in clips:
        P = forward(target, clip['root'], clip['rotation'])
        toes = P[:, [AT['LeftToeBase'], AT['RightToeBase']], 1]
        print(f'{clip["name"]}: {clip["duration"]:.2f}s 速さ {clip.get("speed", "-")} つま先の最低 {toes.min():.3f}m 腰 {clip["root"][:, 1].min():.2f}〜{clip["root"][:, 1].max():.2f}m')
    motion_file.write(output, NAMES, target.parents, target.position, target.rotation, clips)
    if rest:
        with open(rest[0], 'w') as file:
            json.dump(paths, file, separators=(',', ':'))


if __name__ == '__main__':
    main()
