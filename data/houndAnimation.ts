/** 狼の演技の選び方とつなぎ方 */
export const HOUND_ANIMATION = {
  /** 飛びかかる前に顎を開き、噛みつく瞬間に閉じる (秒、最大角は rad) */
  jaw: { prepare: 0.36, snap: 0.16, angle: 0.46, damping: 30 },
  /** 坂に沿わせるために調べる、体の中心から前後の足までの距離 (m)、調べ始める高さ (m)、傾きの上限 (rad) */
  slope: { reach: 0.42, above: 0.5, max: 0.5, damping: 10 },
  gaits: [
    { clip: 'idle', speed: 0, cadence: 1.05 },
    { clip: 'walk', speed: 1.2, cadence: 1.05 },
    { clip: 'trot', speed: 2.5, cadence: 2 },
    { clip: 'run', speed: 6, cadence: 2.65 }
  ],
  stride: { min: 0.35, max: 1.45, damping: 24 },
  speedDamping: 10,
  /** その場で向きを変えるときも足を踏み替えるよう、旋回を歩く速さに換算する (m) */
  turnStep: 0.22,

  /** 動きを切り替えるときに姿勢の差を消す時間 (秒) */
  blend: { move: 0.3, attack: 0.22, stagger: 0.07, dead: 0.12 },
  maxCarrySpeed: 10,
  flash: 1,

  /** よろめきは、のけぞるまでをそのままの速さで見せ、残りの時間で立ち直る */
  hit: { peak: 0.2 },
  /**
   * 攻撃を弾かれたときは、倒れる演技の出だしを借りる。前脚を浮かせてのけぞり、頭を垂れて立ち直る。
   * よろけ始めてからの時間と、演技の時刻の組 (秒)
   */
  reel: [[0, 0.22], [0.22, 0.45], [0.62, 0.17], [1.3, 0.06]],

  /** 主人公を目で追う角度の上限と、首と頭の分担 (rad) */
  look: { maxYaw: 1.25, neck: 0.55, damping: 7 },
  /** 威嚇して頭を下げる角度 (rad) */
  stalk: { neck: 0.34, head: -0.2, damping: 5 },
  /** 曲がる内側へ背骨をしならせ、体を傾ける */
  bend: { spine: 0.055, maxSpine: 0.28, roll: 0.012, maxRoll: 0.16, damping: 9 }
} as const
