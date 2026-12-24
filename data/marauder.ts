import type { Vec3Tuple } from '../game/types'

export type MarauderAttack = 'slash' | 'cleave' | 'rush'

interface MarauderAttackData {
  /** 向きを合わせ続ける時刻、判定の始まりと終わり、動作の終わり (秒)。刃の軌道と踏み込みは marauderPaths.json にある */
  trackUntil: number
  activeFrom: number
  activeTo: number
  duration: number
  damage: number
  /** 主人公を押す強さの倍率 */
  force: number
  /** 攻撃を始める、主人公との距離 (m)。踏み込みが届く範囲 */
  from: number
  to: number
}

/** 街道で旅人を襲う、剣と盾を持った人間 */
export const MARAUDER = {
  maxHealth: 85,
  body: { radius: 0.34, height: 1.8 },
  hurtboxes: [
    { part: 'body', from: [0, 0.35, 0.02] as Vec3Tuple, to: [0, 1.3, 0.04] as Vec3Tuple, radius: 0.25, multiplier: 1 },
    { part: 'head', from: [0, 1.58, 0.06] as Vec3Tuple, to: [0, 1.7, 0.07] as Vec3Tuple, radius: 0.14, multiplier: 1.3 }
  ],
  sight: { distance: 17, halfAngle: 1.15, hearing: 5, loseDistance: 30 },
  patrol: { radius: 5, speed: 1.3, idleMin: 2.5, idleMax: 7 },
  alert: 0.7,
  chase: { speed: 4, stopDistance: 3.4 },
  /** 剣を構え、主人公を正面に見ながら間合いを計る */
  spar: {
    radius: 2.7, sideSpeed: 1.05, stepSpeed: 1.4, minTime: 0.8, maxTime: 2.1, giveUpDistance: 5.5,
    /** 横へ回る向きを変えるまでの時間 (秒) */
    turnover: 1.6,
    /** 決めた攻撃の間合いに入れないとき、選び直すまでの時間 (秒) */
    patience: 1.8
  },
  guard: {
    /** 主人公が斬りかかってきたとき、盾で受けようとする確率と距離 */
    chance: 0.55, distance: 3.6,
    /** 構えが間に合うまでの時間と、構えを続ける時間 (秒) */
    raiseTime: 0.12, minTime: 0.7, maxTime: 1.3,
    halfAngle: 1.15, hitDuration: 0.34, breakDuration: 1.35, knockback: 2.4,
    /** 受け止められる攻撃の合計。強攻撃と跳躍攻撃はまとめて削る */
    poise: 40, heavyPoise: 60, recovery: 9
  },
  /**
   * 稀に、構えた直後に受けた軽い攻撃を弾き返す。chance は構えたときに弾こうとする確率、
   * window は構えてから弾ける時間、duration は盾を払う動作の長さ (秒)。払った後、届く距離なら斬り返す
   */
  deflect: { chance: 0.2, window: 0.34, duration: 0.3 },
  /** 攻撃を弾かれたとき、よろける時間 (秒) と押される強さ */
  reel: { duration: 1.35, knockback: 3.5 },
  attacks: {
    // 右上から斬り下ろす
    slash: { trackUntil: 0.46, activeFrom: 0.6, activeTo: 0.76, duration: 1.5, damage: 18, force: 1, from: 0, to: 2.1 },
    // 跳び上がって叩き斬る
    cleave: { trackUntil: 0.66, activeFrom: 0.82, activeTo: 1, duration: 1.95, damage: 28, force: 1.3, from: 1.8, to: 2.7 },
    // 離れた所から駆け込んで斬る
    rush: { trackUntil: 0.55, activeFrom: 0.68, activeTo: 0.86, duration: 1.65, damage: 20, force: 1.1, from: 2.6, to: 4.1 }
  } satisfies Record<MarauderAttack, MarauderAttackData> as Record<MarauderAttack, MarauderAttackData>,
  /** 踏み込みの長さを主人公までの距離に合わせるとき、残す間合い (m) と伸び縮みの範囲 */
  reach: { gap: 1.3, minimum: 0.35, maximum: 1.12 },
  sword: { bladeFrom: 0.1, bladeTo: 0.86, radius: 0.1 },
  /** 続けてよろめかされると、踏みとどまって斬り返す。その間は止まらない */
  composure: { hits: 2, recovery: 2.4 },
  /** 振り下ろしに入った後は、軽い攻撃では止まらない (攻撃の始まりからの秒) */
  bracedFrom: 0.42,
  simultaneous: 1,
  acceleration: 13,
  turnRate: 5.5,
  attackTurnRate: 4,
  impulseDamping: 7,
  avoidance: { probe: 1.6, angles: [0.6, -0.6, 1.2, -1.2, 1.9, -1.9] },
  corpseTime: 9,
  fallTime: 2.1,
  respawnTime: 150,
  markerHeight: 2.12
} as const
