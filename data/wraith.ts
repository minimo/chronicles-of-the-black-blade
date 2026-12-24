import type { Vec3Tuple } from '../game/types'

/** 遺跡に染みた揺らぎが人の形を取った、異界の存在 */
export const WRAITH = {
  maxHealth: 70,
  body: { radius: 0.36, height: 1.8 },
  /** 地面から浮かぶ高さ (m)。当たり判定と見た目の両方に使う */
  hover: 0.28,
  hurtboxes: [
    { part: 'body', from: [0, 0.7, 0] as Vec3Tuple, to: [0, 1.4, 0.03] as Vec3Tuple, radius: 0.27, multiplier: 1 },
    { part: 'head', from: [0, 1.62, 0.05] as Vec3Tuple, to: [0, 1.74, 0.07] as Vec3Tuple, radius: 0.15, multiplier: 1.3 }
  ],
  sight: { distance: 16, halfAngle: 1.5, hearing: 6, loseDistance: 26 },
  patrol: { radius: 4.5, speed: 0.7, idleMin: 3, idleMax: 7 },
  alert: 1.2,
  /** ゆっくりと間合いを詰め続ける */
  drift: { speed: 1.35, stopDistance: 1.9, minTime: 1.7, maxTime: 3.2 },
  cast: {
    /** 魔力を両手に集める間は主人公へ向き、release で放つ (秒) */
    trackUntil: 1.0, release: 1.08, duration: 2.1, minDistance: 3.6, maxDistance: 15,
    /** 放つ位置 */
    offset: [0, 1.32, 0.62] as Vec3Tuple
  },
  burst: {
    /** 近づいた相手を、溜めた魔力の輪で弾き飛ばす */
    trigger: 2.7, trackUntil: 0.5, activeFrom: 0.78, activeTo: 1, duration: 1.9, radius: 3.1, damage: 22, force: 1.7, height: 1
  },
  /** 続けてよろめかされると、溜めた魔力で周りを弾く。その間は止まらない */
  composure: { hits: 2, recovery: 2.6 },
  /** 衝撃を弾き返されたとき、よろける時間 (秒) と押される強さ */
  reel: { duration: 1.3, knockback: 4 },
  simultaneous: 2,
  acceleration: 5,
  turnRate: 2.6,
  attackTurnRate: 2.4,
  impulseDamping: 5,
  avoidance: { probe: 1.4, angles: [0.6, -0.6, 1.2, -1.2, 1.9, -1.9] },
  /** 消えるまでの時間 (秒) */
  corpseTime: 1.5,
  fallTime: 0.5,
  respawnTime: 170,
  markerHeight: 2.4
} as const

/** 亡霊の放つ魔力の塊。遅く、わずかに追ってくる */
export const ORB = {
  speed: 6.2, turnRate: 0.75, radius: 0.24, damage: 18, force: 1, life: 4.2,
  /** 主人公の体のどの高さを狙うか (m) */
  aimHeight: 1.05,
  /** この距離まで近づいたら追うのをやめる (m)。引きつけてから避けられるようにする */
  commitDistance: 2.6,
  pool: 12
} as const
