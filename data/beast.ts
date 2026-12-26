export type BeastMove = 'swipeL' | 'swipeR' | 'tailSweep' | 'roar'

/** beastParts.json の点の並び。左右は獣から見た側 */
export const BEAST_POINT = {
  nose: 0, neck: 1, chest: 2, hips: 3,
  frontElbowL: 4, frontPawL: 5, frontElbowR: 6, frontPawR: 7,
  rearKneeL: 8, rearPawL: 9, rearKneeR: 10, rearPawR: 11,
  tail0: 12, tail3: 13, tail5: 14, tail7: 15, tailEnd: 16
} as const
type Point = keyof typeof BEAST_POINT

export interface BeastPart {
  part: 'head' | 'body' | 'leg' | 'tail'
  from: Point
  to: Point
  radius: number
  multiplier: number
}

/** 青銅喰い。神々の武具の破片を食べ続けて異形になった獣 */
export const BEAST = {
  maxHealth: 1300,
  body: { radius: 1.05, height: 2.7 },
  /** 部位ごとの当たり判定とダメージの倍率。位置は動きから書き出した beastParts.json に従う */
  parts: [
    { part: 'head', from: 'nose', to: 'neck', radius: 0.42, multiplier: 1.5 },
    { part: 'body', from: 'neck', to: 'chest', radius: 0.72, multiplier: 1 },
    { part: 'body', from: 'chest', to: 'hips', radius: 0.84, multiplier: 1 },
    { part: 'leg', from: 'frontElbowL', to: 'frontPawL', radius: 0.3, multiplier: 0.85 },
    { part: 'leg', from: 'frontElbowR', to: 'frontPawR', radius: 0.3, multiplier: 0.85 },
    { part: 'leg', from: 'rearKneeL', to: 'rearPawL', radius: 0.32, multiplier: 0.85 },
    { part: 'leg', from: 'rearKneeR', to: 'rearPawR', radius: 0.32, multiplier: 0.85 },
    { part: 'tail', from: 'tail0', to: 'tail3', radius: 0.34, multiplier: 0.8 },
    { part: 'tail', from: 'tail3', to: 'tail7', radius: 0.26, multiplier: 0.8 },
    { part: 'tail', from: 'tail7', to: 'tailEnd', radius: 0.36, multiplier: 0.7 }
  ] satisfies BeastPart[] as BeastPart[],
  /** 壁や岩にめり込ませない、頭と尻の先。体の中心からの前後 (m)、高さ、太さ */
  feelers: [{ z: 2.5, height: 1.75, radius: 0.5 }, { z: -2.1, height: 1.7, radius: 0.6 }],
  /** めり込みを解くとき、1回の更新で動かす上限 (m) */
  clearSpeed: 0.2,
  /** 主人公を押し出す円。前後の位置と半径 (m) */
  footprint: [{ z: 1.15, radius: 0.95 }, { z: -0.1, radius: 0.95 }, { z: -1.35, radius: 0.95 }],

  sight: { distance: 26, halfAngle: 1.4, hearing: 11, loseDistance: 48 },
  patrol: { radius: 9, speed: 1.4, idleMin: 5, idleMax: 11 },
  /** ねぐらからこれ以上離れた相手は追わない (m) */
  territory: 46,
  /** 気付いたときの咆哮の長さ (秒) */
  alert: 2.9,
  walk: { speed: 2.4, turnRate: 1.25, stopDistance: 2.7 },
  /** 攻撃と攻撃の間の、間合いを計る時間 (秒)。体力が減るほど短くなる */
  rest: { min: 0.7, max: 1.7, wounded: 0.55 },

  moves: {
    // 前脚を振りかぶり、内側へ薙ぎ払う
    swipeL: { trackUntil: 0.7, turnRate: 1.7, activeFrom: 0.85, activeTo: 1.1, duration: 1.95, damage: 30, force: 1.7 },
    swipeR: { trackUntil: 0.7, turnRate: 1.7, activeFrom: 0.85, activeTo: 1.1, duration: 1.95, damage: 30, force: 1.7 },
    // 後ろに回った相手を、青銅の塊になった尾の先で打つ
    tailSweep: { trackUntil: 0.3, turnRate: 0.6, activeFrom: 0.84, activeTo: 1.2, duration: 2.1, damage: 25, force: 1.8 },
    // 吼えて相手をひるませる
    roar: { trackUntil: 0.7, turnRate: 1.2, activeFrom: 0.9, activeTo: 1.5, duration: 2.9, damage: 7, force: 1.5 }
  } satisfies Record<BeastMove, object> as Record<BeastMove, {
    trackUntil: number, turnRate: number, activeFrom: number, activeTo: number, duration: number, damage: number, force: number
  }>,
  /** 薙ぎ払いながら踏み込む時間 (秒) と、相手との間に残す距離、踏み込みの上限 (m) */
  surge: { from: 0.35, to: 0.85, gap: 2.4, max: 0.7 },
  strikes: {
    swipeL: [{ from: 'frontElbowL', to: 'frontPawL', radius: 0.46 }],
    swipeR: [{ from: 'frontElbowR', to: 'frontPawR', radius: 0.46 }],
    tailSweep: [{ from: 'tail3', to: 'tail7', radius: 0.36 }, { from: 'tail7', to: 'tailEnd', radius: 0.52 }],
    roar: [{ from: 'nose', to: 'nose', radius: 6.5 }]
  } satisfies Record<BeastMove, { from: Point, to: Point, radius: number }[]> as Record<BeastMove, { from: Point, to: Point, radius: number }[]>,
  /** 攻撃の選び方。角度は正面からの開き (rad)、距離は体の中心から (m) */
  choose: {
    /** 爪が届くのは中心から 2.6m ほど。踏み込みで届く範囲だけで振る */
    swipe: { distance: 3.3, angle: 0.95 },
    tail: { distance: 7, angle: 1.9 },
    charge: { minDistance: 7.5, maxDistance: 26, angle: 0.4 },
    /** 体力がこの割合を下回るたびに、一度だけ吼える */
    roarAt: [0.66, 0.33],
    /** 攻撃を選べないまま、これだけ経ったら吼える (秒) */
    patience: 3.5
  },
  charge: {
    /** 地面を掻いて構える時間。trackUntil まで向きを合わせる (秒) */
    ready: 1.15, trackUntil: 1, trackRate: 1.9,
    speed: 9.6, acceleration: 22, turnRate: 0.3, overrun: 4.5, maxTime: 2.6,
    /** 走り出してからこの時間が過ぎ、速さがこの割合を割ったら、何かにぶつかったとみなす */
    blockedAfter: 0.35, blockedRatio: 0.35,
    stop: 1.25, stopDistance: 2.6,
    damage: 37, force: 2.4, radius: 1,
    /** 足音を鳴らす間隔 (秒) */
    stride: 0.36
  },

  /** ひるむまでに耐えられるダメージと、回復する速さ (1秒あたり) */
  poise: { limit: 114, recovery: 6, duration: 0.75 },
  /** 攻撃を弾かれたとき、よろける時間 (秒)。ひるみの演技の長さに合わせる。巨体は押されない */
  reel: { duration: 0.75, knockback: 0 },
  /** 脚に溜まったダメージが limit を超えると倒れる。倒れるたびに growth 倍だけ耐えるようになる */
  topple: { limit: 94, growth: 1.35, recovery: 2.5, duration: 5.2, impactAt: 0.85, damageRatio: 1.25 },

  simultaneous: 1,
  acceleration: 7,
  turnRate: 1.25,
  impulseDamping: 7,
  avoidance: { probe: 3.4, angles: [0.6, -0.6, 1.2, -1.2, 1.9, -1.9] },
  corpseTime: Infinity,
  fallTime: Infinity,
  respawnTime: Infinity,
  markerHeight: 3.5
} as const
