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
