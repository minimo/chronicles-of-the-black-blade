const DEG = Math.PI / 180

export const PLAYER = {
  capsule: { radius: 0.34, height: 1.78 },

  movement: {
    runSpeed: 4.8,
    sprintSpeed: 7.4,
    /** 加速と減速 (m/s^2)。入力遅延は入れず、立ち上がりの速さで重さを出す */
    acceleration: 20,
    sprintAcceleration: 11,
    deceleration: 15,
    /** 停止状態と全力疾走時の最大旋回速度 (rad/s) */
    turnRateIdle: 12,
    turnRateSprint: 6.5,
    /** 目標方向へ近づいたときに旋回を滑らかに収束させる係数 */
    turnSharpness: 13,
    /** 進行方向と入力方向がずれている間の最低速度倍率 */
    minAlignment: 0.12,
    /** 壁に押し当てたときに保持できる余剰速度 (m/s) */
    blockedSpeedMargin: 1.5,
    maxFallSpeed: 30,
    /** 接地中に地面へ押し付ける速度 (m/s) */
    groundStickSpeed: 1.5
  },

  controller: {
    offset: 0.02,
    stepHeight: 0.36,
    stepMinWidth: 0.12,
    snapToGround: 0.4,
    maxClimbAngle: 46 * DEG,
    minSlideAngle: 48 * DEG
  }
} as const

/** 梯子の上り下り。長さは m、時間は秒。from と to は、次の横木へ移る間、または梯子に乗り降りする間の割合 */
export const CLIMB = {
  /** 登り始めるときに立つ、一番下の横木からの距離と、そこへ歩み寄る速さ (m/s)、向き直る速さ (rad/s)、あきらめるまでの時間 */
  approach: 0.62,
  walk: { speed: 2.2, turnRate: 9, patience: 1.4 },
  /** 横木1本分、地面と梯子の間、梯子と上の床の間にかける時間 */
  time: { up: 0.3, down: 0.26, mount: 0.7, land: 1.15 },
  /** この大きさより強く前後へ倒すと、上り下りする */
  input: 0.3,
  /** 横木から体の中心までの距離。縦木の当たり判定に触れない近さ */
  standoff: 0.43,
  /** 地面からこれより低い横木には足を掛けない。tread は横木の太さの半分 */
  minStep: 0.1,
  tread: 0.026,
  /** 左右の足の幅の半分と、体の中心から足の指の付け根までの前後の長さ */
  stance: 0.11,
  ball: 0.1,
  /** 下の足の横木から、下の手までの高さ。縦木の上端からは gripRoom だけ離して握る */
  reach: 1.27,
  gripRoom: 0.1,
  /** 体の動き。pulse は、1段ごとに緩急をつける割合 */
  body: {
    pulse: 0.45,
    mount: { from: 0.2, to: 1 },
    land: { rise: { from: 0.08, to: 0.55 }, enter: { from: 0.14, to: 0.96 } }
  },
  /** 手足を掛け替える間 */
  swing: { hand: { from: 0.02, to: 0.7 }, foot: { from: 0.18, to: 0.96 } },
  /** 掛け替える手足を、横木と床の縁に当てないよう、手前と上へ避ける長さ */
  hop: { hand: { back: 0.05, lift: 0 }, foot: { back: 0.15, lift: 0 }, landing: { back: 0.12, lift: 0.09 } },
  /** 地面から梯子へ乗る順番。settle は、足を立ち姿から決まった位置へ合わせる割合 */
  mount: {
    feet: { settle: 0.12, first: { from: 0.12, to: 0.5 }, second: { from: 0.56, to: 0.98 } },
    hands: { first: { from: 0, to: 0.34 }, second: { from: 0.12, to: 0.46 } }
  },
  /** 梯子から床へ乗る順番。edge は、床の縁へ踏み出す足の、縦木からの距離 */
  land: {
    edge: 0.2,
    feet: { settle: 0.12, first: { from: 0.04, to: 0.36 }, second: { from: 0.4, to: 0.72 }, third: { from: 0.76, to: 1 } },
    hands: { first: { from: 0.5, to: 0.72 }, second: { from: 0.58, to: 0.8 } }
  },
  /** 手を離すか斬られるかして落ちるときに、梯子から離れる速さ (m/s)。梯子は傾いているので、一番上からでも下の段に当たらない強さにする */
  letGo: 4
} as const
