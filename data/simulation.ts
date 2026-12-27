export const SIMULATION = {
  /** ゲームロジックと物理演算の固定タイムステップ (秒) */
  fixedStep: 1 / 60,
  /** 1描画フレームで処理する最大経過時間 (秒)。タブ復帰時の暴走を防ぐ */
  maxFrameTime: 0.1,
  /** UIへ状態スナップショットを送る間隔 (秒) */
  snapshotInterval: 0.1,
  gravity: 22,
  /** 主人公からこの距離より遠い敵は、動きを止めて計算を省く (m) */
  activeDistance: 95,
  /** 倒した敵が再び現れるのに必要な、主人公との距離 (m)。目の前では現れない */
  respawnDistance: 60,
  /** 命中を調べる敵の範囲 (m) */
  combatDistance: 16,
  /** 足場に立つ主人公が、地面からも敵からもこれより高ければ、剣や牙で戦う敵は届かないとみなし、攻撃せずに待つ (m) */
  strikeHeight: 2.6,
  /** 倒れてから結果画面を出すまでの時間 (秒) */
  defeatDelay: 1.9
} as const
