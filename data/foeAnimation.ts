/** 略奪者の演技の選び方とつなぎ方 */
export const MARAUDER_ANIMATION = {
  gaits: [
    { clip: 'idle', speed: 0, cadence: 0.93 },
    { clip: 'walk', speed: 1.46, cadence: 0.93 },
    { clip: 'run', speed: 3.97, cadence: 1.43 }
  ],
  stride: { min: 0.35, max: 1.3, damping: 24 },
  speedDamping: 13,
  guardWalk: {
    clips: { forward: 'guardForward', back: 'guardBack', left: 'guardLeft', right: 'guardRight' },
    cadence: { min: 0.75, max: 1.35 },
    maxStride: 1.25,
    velocityDamping: 14,
    directionDamping: 8,
    footGap: 0.22
  },
  guardStep: { duration: 0.24, delay: 0.17, lift: 0.07, liftDistance: 0.3 },
  /** 主人公の攻撃を弾き返すときに、盾を外へ払う動き。項目は主人公と同じ */
  deflect: { peak: 0.09, settle: 0.42, twist: 0.55, open: 0.4, lift: 0.3 },
  /** これより遅ければ立ち止まっているとみなす (m/s) */
  movingSpeed: 0.28,
  /** よろめきは、のけぞるまでをそのままの速さで見せ、残りの時間で立ち直る */
  hitPeak: 0.18,
  /** 動きを切り替えるときに姿勢の差を消す時間 (秒) */
  blend: { move: 0.3, stance: 0.34, walk: 0.24, attack: 0.18, guard: 0.14, guardHit: 0.06, guardBreak: 0.09, deflect: 0.07, stagger: 0.07, dead: 0.12 },
  maxCarrySpeed: 9,
  /** 被弾の発光の強さ */
  flash: 0.4
} as const

/** 亡霊の見せ方 */
export const WRAITH_ANIMATION = {
  blend: { move: 0.5, attack: 0.3, stagger: 0.1, dead: 0.2 },
  maxCarrySpeed: 6,
  /** 被弾の発光の強さ */
  flash: 0.5,
  /** 上下に漂う幅 (m) と速さ */
  bob: { height: 0.07, speed: 1.5 },
  /** 進む向きへ体を傾ける量 (rad / (m/s)) */
  lean: 0.07,
  /** 腰布が体の動きに遅れて付いてくる早さと、なびく角度の上限 (rad) */
  shroud: { damping: 3.2, trail: 0.24, maxAngle: 0.5 },
  /** 倒れてから溶けて消えるまで (秒) と、現れるときに形を取るまで */
  dissolve: { from: 0.35, to: 1.5, appear: 1.6 }
} as const

/** 大型の獣の演技の選び方とつなぎ方 */
export const BEAST_ANIMATION = {
  gaits: [
    { clip: 'idle', speed: 0, cadence: 0.588 },
    { clip: 'walk', speed: 1.48, cadence: 0.588 },
    { clip: 'run', speed: 9.47, cadence: 1.39 }
  ],
  /** ふだんは歩きまでに留め、突進のときだけ走りを使う */
  walking: [
    { clip: 'idle', speed: 0, cadence: 0.588 },
    { clip: 'walk', speed: 1.48, cadence: 0.588 },
    { clip: 'walk', speed: 2.6, cadence: 0.9 }
  ],
  stride: { min: 0.35, max: 1.35, damping: 18 },
  speedDamping: 7,
  turnStep: 1.1,
  blend: { move: 0.42, attack: 0.3, stagger: 0.14, dead: 0.2 },
  maxCarrySpeed: 6,
  flash: 0.16,
  look: { maxYaw: 0.75, neck: 0.55, damping: 3 },
  stalk: { neck: 0.12, head: -0.06, damping: 3 },
  bend: { spine: 0.16, maxSpine: 0.3, roll: 0.006, maxRoll: 0.08, damping: 5 }
} as const
