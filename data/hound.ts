import type { Vec3Tuple } from '../game/types'

/** 痩せて気の荒くなった野犬 */
export const HOUND = {
  maxHealth: 60,
  body: { radius: 0.32, height: 0.8 },

  hurtboxes: [
    { part: 'body', from: [0, 0.56, -0.38] as Vec3Tuple, to: [0, 0.6, 0.32] as Vec3Tuple, radius: 0.2, multiplier: 1 },
    { part: 'head', from: [0, 0.76, 0.5] as Vec3Tuple, to: [0, 0.7, 0.76] as Vec3Tuple, radius: 0.13, multiplier: 1.25 }
  ],

  sight: { distance: 13, halfAngle: 1.25, hearing: 4.5, loseDistance: 24 },
  patrol: { radius: 6, speed: 1.3, idleMin: 1.2, idleMax: 3.6 },
  alert: 0.75,
  chase: { speed: 6.1, stopDistance: 4.3 },
  /** 近すぎるときは retreatSpeed で離れる。攻撃の前に、attackAngle まで体を主人公へ向ける */
  circle: { radius: 3.9, speed: 2.5, retreatSpeed: 3.4, minTime: 1.1, maxTime: 2.6, giveUpDistance: 6.5, attackAngle: 0.7 },

  attack: {
    /** 身を沈めて唸る予備動作。trackUntil までは向きを合わせ、その後は固定する */
    windup: 0.62,
    trackUntil: 0.5,
    activeTo: 0.94,
    duration: 1.8,
    distance: 4.1,
    damage: 16,
    biteOffset: [0, 0.75, 0.68] as Vec3Tuple,
    biteRadius: 0.27,
    /** 主人公を押す強さの倍率 */
    force: 1
  },
  /** 攻撃を弾かれたとき、よろける時間 (秒) と押される強さ */
  reel: { duration: 1.3, knockback: 6 },
  /** 群れで同時に飛びかかれる数 */
  simultaneous: 1,

  acceleration: 24,
  turnRate: 7,
  attackTurnRate: 4.5,
  impulseDamping: 7,
  avoidance: { probe: 1.7, angles: [0.6, -0.6, 1.2, -1.2, 1.9, -1.9] },
  corpseTime: 4,
  fallTime: 0.4,
  respawnTime: 120,
  markerHeight: 1.25
} as const
