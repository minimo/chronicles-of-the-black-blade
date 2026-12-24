export const SIMULATION = {
  /** ゲームロジックと物理演算の固定タイムステップ (秒) */
  fixedStep: 1 / 60,
  /** 1描画フレームで処理する最大経過時間 (秒)。タブ復帰時の暴走を防ぐ */
  maxFrameTime: 0.1,
  /** UIへ状態スナップショットを送る間隔 (秒) */
  snapshotInterval: 0.1,
  gravity: 22,
  /** 倒れてから結果画面を出すまでの時間 (秒) */
  defeatDelay: 1.9
} as const
