# 黒の剣の年代記 ― 宇宙の均衡

ブラウザで動く三人称視点のダークファンタジー・アクションRPG。Nuxt 4 (SSR 無効) + Three.js + Rapier。

## コマンド

- `npm run dev`: 開発サーバー
- `npm run typecheck`: 型チェック (アプリ、ゲーム、テスト)
- `npm test`: 単体テスト。Rapier を実際に動かすヘッドレスのシミュレーションを含む
- `npm run test:e2e`: 静的ビルドを配信して Chromium で確認
- `npm run build`: `.output/public` に静的ファイルを生成

## テストの流し方

- 変更に関係するテストだけを流す。全件 (`npm test` と `npm run test:e2e`) は、依頼されたときだけ流す。コミット前でも自動では流さない。流した方がよいと判断したら、提案して返事を待つ
- 単体テストはファイル名で選ぶ: `npx vitest run talkCamera adventure`。変更したファイルからもたどれる: `npx vitest related data/camera.ts --run`
- E2E はテスト名の一部で選ぶ: `npx playwright test -g '台詞は|序文'`。時間の大半は E2E なので、ここを絞る
- `related` が0件でも、確認が要らないとは限らない。`game/core/GameEngine.ts` や `app/` の画面は単体テストから参照されないので、関係する E2E で確かめる
- 一部だけを流したときは、何を流し、何を流していないかを報告する

## 守ること

- 世界観は独自のもの。既存作品の固有名詞、キャラクター、武器、地名、物語を使わない (`docs/LORE.md`)
- 土地、建物、服装、道具、人、依頼を加えるときは、先に `docs/LORE.md` を読み、「時代と技術」と、その土地や都市の項に合わせる
- `game/` と `data/` は Vue と Nuxt に依存させない。UI とはイベントとスナップショットだけでつなぐ
- Three.js のオブジェクトや毎フレーム変わる状態を、Vue のリアクティブ管理下に置かない
- 移動と物理は固定タイムステップで更新し、描画時に補間する
- 主人公と敵の移動は必ず `KinematicCharacterController` を通す
- 見た目と当たり判定は同じ配置データから作る
- 攻撃の軌道は演技から書き出した JSON (主人公は `data/attackPaths.json`、略奪者は `data/marauderPaths.json`、獣は `data/beastParts.json`) だけを使う。手で直さず、`tools/assets/build_*_motions.py` を変えて `.bin` と一緒に作り直す。判定と見た目を別々に作らない
- 構造物の当たり判定 `data/structureSolids.json` と、戸、部屋、炉、煙突の位置 `data/structureParts.json` は `tools/assets/build_structures.py` が `structures.glb` と一緒に書き出す。片方だけを直さない
- 住人の頭 `public/assets/models/heads/*.glb` と、目の位置と肌の色 `data/villagerHeads.json` は、`tools/assets/build_heads.py` と `split_people.py` が一緒に書き出す。寸法は `tools/assets/people_heads.py` を変える。片方だけを直さない
- 地形、道、建物、敵、宝箱、人など、場所の決まった物は `data/counties/郡の名前/` に書く。どの郡でも同じ値だけを `data/world.ts` などに置く。`game/` は郡を `Simulation` か `Terrain` の `county` から読む
- 敵は `EnemyBase` を継承して作る。配置は郡の `enemies.ts` に書き、開始地点から歩いて届くことを `tests/unit/world.test.ts` で確かめる
- 住人の家と1日は郡の `routines.ts` に書く。居場所を変えたら、立てることと道が通じることを `tests/unit/villagerDay.test.ts` で確かめる
- 演出、音、画面の知らせは `CombatEvent` を受けて動かす。ロジックから直接呼ばない
- 旅の進み (所持品、依頼、均衡、開けた宝箱) は `Adventure` だけが持つ。保存する項目を変えたら `SAVE_VERSION` を上げ、`parseSave` で確かめて読む
- 素材は利用条件を確認できる CC0 のものだけを使い、出典を `docs/ASSETS.md` に記録する。例外は主人公、村人、人型の敵の動きに使う Mixamo だけ。元データではなく加工済みの物だけを `public/assets` に置き、Mixamo の FBX はリポジトリに入れない
- `*_detail` 画像は青に高さが入っている。使う材質には `PACKED_NORMAL` を適用する
- 調整値は `data/` に置く。ロジックに直接書かない
- 重さは加減速と旋回で表現し、入力遅延は加えない
- フェーズの順に進める。未実装の機能をダミーのボタンや空の関数で残さない
- 確認していない機能を検証済みと書かない。結果は `docs/PROGRESS.md` に記録する

## コード規約

- 文末のセミコロンなし、文字列はシングルクォーテーション
- 関数宣言とメソッド定義は、名前と括弧の間に半角スペースを1つ入れる: `function update (dt: number)`
- `any` を避け、`strict` を維持する
- シェーダーの `pow` には負の値を渡さない。輪郭の補正で uv が範囲を外れ、壊れた値がにじみとして広がる
- 生成した Three.js と Rapier のリソースは `dispose` で解放する

## 座標と角度

- Y が上。水平角は +Z を 0 とし、前方は `(sin yaw, cos yaw)`、画面右は `(-cos yaw, sin yaw)`
- 主人公の座標は足元。コライダーの中心は身長の半分だけ上
- 地形のセルは (1,0) と (0,1) を結ぶ対角線で分割する (Rapier の heightfield と一致)
