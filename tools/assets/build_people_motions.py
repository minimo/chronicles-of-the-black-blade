"""村人の動きを作る。移し方は主人公と同じ (build_hero_motions.py)。

使い方: python build_people_motions.py 名前 Mixamoのglbフォルダ UALのglbフォルダ 村人.glb 手の寸法.json 出力.bin
手の寸法は build_people.py がモデルと一緒に書き出す。
"""
import json
import os
import sys

import motion_file
from build_hero_motions import NAMES, Library, Source, Target, loop

# 名前、取り出す素材、元の動き、歩きとして向きと位相をそろえるか、速さの倍率
COMMON = (
    ('idle', 'mixamo', ['breathing_idle'], False, 1), ('walk', 'mixamo', ['walking'], True, 1),
    ('talk', 'ual1.glb', ['Idle_Talking_Loop'], False, 0.8)
)
OWN = {
    'merchant': (('wait', 'ual2.glb', ['Idle_FoldArms_Loop'], False, 0.7),),
    # 振り下ろす動きを、金床を打つ速さに落とす
    'smith': (('work', 'ual2.glb', ['TreeChopping_Loop'], False, 0.62),),
    'keeper': (),
    'herbalist': ()
}


def main():
    name, folder, library, model, hands_path, output = sys.argv[1:]
    size = json.load(open(hands_path))
    hands = {part: {side: size[side][part] for side in ('Left', 'Right')} for part in ('handle', 'finger')}
    target = Target(model, {**hands, 'grip': size['Right']['grip']})
    sources = {'mixamo': Source(folder)}
    clips = []
    for clip, origin, parts, align, rate in (*COMMON, *OWN[name]):
        if origin not in sources:
            sources[origin] = Library(os.path.join(library, origin))
        made = loop(sources[origin], target, clip, parts, align)
        made['duration'] /= rate
        clips.append(made)
        print(f'{name} {clip}: {made["duration"]:.2f}s 速さ {made.get("speed", "-")} 腰 {made["root"][:, 1].min():.2f}〜{made["root"][:, 1].max():.2f}m')
    motion_file.write(output, NAMES, target.parents, target.position, target.rotation, clips)


if __name__ == '__main__':
    main()
