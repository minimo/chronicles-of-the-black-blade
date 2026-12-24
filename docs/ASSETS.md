# 素材

主人公の動きを除き、素材はすべて CC0 (著作権を放棄し、商用利用と改変が自由で、帰属表示も不要) として配布されているものを使う。
主人公の動きだけは Mixamo のもので、利用条件が異なる (下の「Mixamo」を参照)。
利用条件は 2026-12-24 に各配布ページで確認した。新しい素材を加えるときも、条件を確認してこの表に追記する。

## 出典

### Poly Haven (https://polyhaven.com)

実物の写真計測を中心とする素材。各ページは `https://polyhaven.com/a/名前`。

| 用途 | 名前 |
| --- | --- |
| 地面 | `forrest_ground_01`, `brown_mud_leaves_01`, `forest_ground_04`, `mossy_rock`, `mossy_cobblestone` |
| 石積み、布 | `medieval_blocks_03`, `rough_linen` |
| 岩 | `rock_moss_set_01`, `rock_moss_set_02` |
| 草木 | `grass_medium_01`, `grass_medium_02`, `fern_02`, `shrub_02`, `fir_tree_01` |
| 倒木、切り株、像、砦 | `dead_tree_trunk_02`, `tree_stump_01`, `gothic_statue`, `modular_fort_01` |
| 剣、盾 | `antique_estoc`, `kite_shield` |
| 空と環境光 | `belfast_sunset_puresky` |

### Grab3D (https://grab3d.com)

| 用途 | ページ |
| --- | --- |
| 主人公 | https://grab3d.com/models/characters/female-knight/ (骨入り) |
| 野犬 | https://grab3d.com/models/animals/wolf/ |
| 野犬の動き (速歩、駆け足、転倒) | https://grab3d.com/models/animals/arctic-wolf/ |

主人公と野犬のモデルは「High Detail」に分類されたモデル。配布元は、AI (Meshy) で生成した下地を Blender で手直ししたものだと説明している。
AI 生成物の申告を求める配信先で公開する場合は、申告の対象になりうる。

### Quaternius (Poly Pizza で配布)

| 用途 | ページ |
| --- | --- |
| 野犬の動き (待機、歩き、飛びかかり、被弾) | https://poly.pizza/m/P1gU3Qkr9r |

### Mixamo (https://www.mixamo.com、Adobe) — CC0 ではない

主人公の動きすべてに使っている。Adobe ID で取得した FBX を、このモデル専用の形式 (`public/assets/motions/hero.bin`) に変換した。

- ゲームへの組み込みは商用を含めて無料で、表示も要らない
- 元のファイルを素材として配布することは禁止。**FBX や変換途中の glb をリポジトリに入れない**
- 機械学習の訓練には使えない
- ブラウザゲームのように、公開したデータを利用者が取り出せる場合の扱いは、Adobe の明確な回答を見つけられなかった。商用で公開する前に確認する

条件は [Adobe の FAQ](https://helpx.adobe.com/creative-cloud/faq/mixamo-faq.html) と公式コミュニティの回答による。FAQ のページは直接開けず、検索結果の抜粋で確認した。

使ったもの: Sword and Shield Pack、Breathing Idle、Walking、Running、Sprint、Run To Stop、Sprinting Forward Roll、Falling Idle、Landing、Hard Landing、Getting Hit、Withdrawing Sword、Drinking。

## 加工

- 主人公: 三角形を減らし、手を握った形に曲げ、胴を背骨に追従するよう骨の重みを付け直し、腰を少し広げ、鎧、布、髪の色を塗り替えた
- 野犬: 姿勢をまっすぐに直し、骨を入れ、毛色を暗くした
- 主人公の動き: 骨の向きを写し、足先が元の接地位置に届くよう脚を曲げ直した。攻撃は判定の時刻に合わせて速さを変え、低い敵に刃が届くよう上体を倒した。剣の軌道と踏み込み (`data/attackPaths.json`) も同じ動きから書き出す。盾を構えて歩く動きは、Sword and Shield Pack の walk と strafe の足に、block idle の上半身を合わせた。跳躍攻撃は同じパックの attack に、Withdrawing Sword の抜く動作を重ね、体の右へ流れる刃が正面を通るよう上体をひねった
- 野犬の動き: 2つの素材を1つの骨格へ移し替え、脚ごとの歩幅をそろえ、足が地面に埋まらないようにした
- 樅の木: 枝を撮影した画像を板に貼って組み立て直した。遠景用の1枚絵も同じ木から作った
- 岩: 見た目と同じ形から当たり判定の凸包 (`data/rockHulls.json`) を作った
- 画像: `*_detail` は赤と緑に法線、青に高さを入れている。標準の法線画像としては使えない

## 作り直す手順

Blender 5.1、Python (numpy、scipy、Pillow)、`@gltf-transform/cli` が必要。
`素材` は取得した元データ、`変換` は途中のファイルを置くフォルダ。どちらもこのフォルダの外に作る。

```bash
python tools/assets/fetch_polyhaven.py 素材 model:rock_moss_set_01:2k tex:medieval_blocks_03:2k hdri:belfast_sunset_puresky:1k
blender -b -P tools/assets/build_hero.py -- female-knight.glb 変換/hero.glb
blender -b -P tools/assets/build_wolf.py -- wolf.glb 変換/wolf.glb
python tools/assets/split_tree.py 素材/fir_tree_01 変換/tree
blender -b -P tools/assets/build_trees.py -- 素材 変換/tree 変換
blender -b -P tools/assets/build_grass.py -- 素材 変換/grass.png
blender -b -P tools/assets/build_props.py -- 素材 変換 data/rockHulls.json
python tools/assets/pack_textures.py 素材 変換 空の画像 public/assets/textures
npx gltf-transform webp 変換/hero.glb public/assets/models/hero.glb --quality 88
blender -b -P tools/assets/convert_fbx.py -- MixamoのFBX 変換/mixamo
python tools/assets/build_hero_motions.py 変換/mixamo public/assets/models/hero.glb public/assets/motions/hero.bin data/attackPaths.json
python tools/assets/build_wolf_motions.py arctic-wolf.glb quaternius-wolf.glb public/assets/models/wolf.glb public/assets/motions/wolf.bin
```

引数の詳しい意味は各スクリプトの先頭に書いてある。手順を最初から最後まで通して実行したことはなく、個々のスクリプトを順に動かして作った。
