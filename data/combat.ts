export type AttackId = 'light1' | 'light2' | 'light3' | 'heavy' | 'leap'

/**
 * 攻撃の調整値。剣の軌道と踏み込みは attackPaths.json にあり、判定の時刻はその動きに合わせてある。
 * 時刻はどれも演技の中の時刻で、実際にかかる時間は PLAYER_COMBAT.attackSpeed で割った長さになる
 */
export interface AttackData {
  /** 予備動作の終わり = 判定の始まり、判定の終わり、動作全体の終わり (秒) */
  activeFrom: number
  activeTo: number
  duration: number
  /** 次の攻撃、回避とガード、移動へ派生できる時刻 (秒) */
  comboFrom: number
  cancelFrom: number
  moveFrom: number
  next: AttackId | null
  damage: number
  stamina: number
  hitStop: number
  knockback: number
  stagger: number
  /** 納刀したまま始める攻撃で、剣が手に移る時刻 (秒) */
  drawAt?: number
}

export const ATTACKS: Record<AttackId, AttackData> = {
  // 踏み込みながら、右上から左下への袈裟斬り
  light1: {
    activeFrom: 0.17, activeTo: 0.36, duration: 1.05, comboFrom: 0.42, cancelFrom: 0.46, moveFrom: 0.58,
    next: 'light2', damage: 14, stamina: 5,
    hitStop: 0.055, knockback: 3.2, stagger: 0.42
  },
  // 返す刃で左から右へ払う
  light2: {
    activeFrom: 0.16, activeTo: 0.34, duration: 1.05, comboFrom: 0.4, cancelFrom: 0.46, moveFrom: 0.58,
    next: 'light3', damage: 14, stamina: 5,
    hitStop: 0.055, knockback: 3.2, stagger: 0.42
  },
  // 身をひるがえして跳び、体重を乗せて振り下ろす
  light3: {
    activeFrom: 0.42, activeTo: 0.58, duration: 1.35, comboFrom: 0.78, cancelFrom: 0.78, moveFrom: 0.98,
    next: null, damage: 22, stamina: 8,
    hitStop: 0.085, knockback: 5, stagger: 0.7
  },
  // 駆け込みながら体を回し、大きく薙ぎ払う
  heavy: {
    activeFrom: 0.46, activeTo: 0.67, duration: 1.45, comboFrom: 0.95, cancelFrom: 0.92, moveFrom: 1.14,
    next: null, damage: 36, stamina: 20,
    hitStop: 0.12, knockback: 8, stagger: 1.15
  },
  // 納刀したまま駆け込んで跳び、空中で振りかぶって頭上から叩き斬る
  leap: {
    activeFrom: 0.72, activeTo: 0.87, duration: 1.6, comboFrom: 1.08, cancelFrom: 1.02, moveFrom: 1.22,
    next: 'light1', damage: 30, stamina: 16,
    hitStop: 0.11, knockback: 6.5, stagger: 1, drawAt: 0.18
  }
}

export const PLAYER_COMBAT = {
  maxHealth: 100,
  maxStamina: 100,

  /** 先行入力を保持する時間 (秒) */
  inputBuffer: 0.45,

  sword: {
    /** 握りから見た刃の始点と終点 (m) */
    bladeFrom: 0.1,
    bladeTo: 0.83,
    /** 刃の太さ。この範囲で触れた部位のうち、倍率の最も高いものに当たる */
    radius: 0.1,
    /** 刃の太さのさらに外側で、この距離までは当たりにする (m)。最も近い部位に当たり、倍率の高い部位を優先しない */
    grace: 0.15,
    /** 1ステップの軌道を分割する数と、刃の上で調べる点の数 */
    sweepSteps: 8,
    samples: 5
  },

  /** 攻撃の演技を再生する速さの倍率。動き、判定、踏み込み、次の行動へ移れる時刻がそろって速くなる */
  attackSpeed: 1.2,
  /** 攻撃の予備動作中に向きを変えられる速さ (演技の1秒あたりの rad)。attackSpeed を変えても、曲がれる角度は変わらない */
  attackTurnRate: 9,
  /**
   * 近くの敵へ向きを補助する範囲。angle は方向入力がないときの、体の正面から左右それぞれの角度 (rad)。
   * inputAngle は方向入力があるときの、入力した方向から左右それぞれの角度 (rad)
   */
  assist: { distance: 3.4, angle: 1.2, inputAngle: 0.6 },

  /** 納刀中の跳躍攻撃 */
  leap: {
    turnRate: 26,
    /** 踏み切りと着地の時刻 (秒)。この間だけ跳ぶ距離を変えられる */
    takeoff: 0.3,
    landing: 0.82,
    /** 入力した方向の近くに敵がいれば、向きと距離を合わせる範囲 */
    assist: { distance: 6, angle: 0.4 },
    /** 斬る瞬間に敵との間に空ける距離 (m) と、跳ぶ距離を縮める下限の割合 */
    strikeDistance: 1.25,
    minTravel: 0.1,
    /** 足がこの高さを超えている間は、敵を飛び越える (m) */
    clearance: 0.4
  },

  armedRunSpeed: 4.3,
  /** 敵がこの距離より近くにいれば、気付かれていなくても戦闘中とみなす (m) */
  alertDistance: 20,

  draw: { duration: 0.52, attachAt: 0.2, cancelFrom: 0.32, speed: 3.4 },
  sheathe: { duration: 0.66, attachAt: 0.4, speed: 3.4 },

  dodge: {
    duration: 0.72,
    distance: 4.2,
    invulnerableFrom: 0.03,
    invulnerableTo: 0.34,
    cancelFrom: 0.54,
    stamina: 24,
    turnRate: 26
  },

  guard: {
    /** 構えてから防御が有効になるまでの時間 */
    raiseTime: 0.08,
    /** 正面から左右それぞれに防げる角度 (rad) */
    halfAngle: 1.2,
    /** 構えた向きのまま歩く速さ (m/s) と、加速と減速 (m/s^2) */
    walk: { forward: 1.8, side: 1.6, back: 1.4, acceleration: 14 },
    /** 構えたときに注視する敵を選ぶ範囲。angle は正面から左右それぞれの角度 (rad)、eyeHeight は見通しを調べる高さ (m) */
    focus: { distance: 20, angle: Math.PI / 2, eyeHeight: 1.1 },
    /** 注視している敵へ向き直る速さの上限 (rad/s) と、向きの差に対する速さの割合 */
    turn: { rate: 8, sharpness: 12 },
    /**
     * 注視している敵の方向を、移動の「前」とみなす範囲 (rad)。カメラと敵の方向の差が full 以内なら完全に合わせ、
     * none を超えていればカメラを基準にする
     */
    align: { full: 0.6, none: 1.1 },
    staminaPerDamage: 1.3,
    hitDuration: 0.34,
    hitCancelFrom: 0.2,
    knockback: 4.5,
    hitStop: 0.05,
    breakDuration: 0.95,
    breakDamageRatio: 0.5
  },

  /** ジャストガード。攻撃が当たる直前にガードを押すと、スタミナを使わずに弾き、相手をよろけさせる */
  deflect: {
    /** ガードを押してから、弾ける時間 (秒) */
    window: 0.26,
    /** ガードを離してからこの時間が過ぎるまでは、押し直しても弾けない。連打で弾き続けるのを防ぐ (秒) */
    rest: 0.4,
    /** 盾を払う動作の長さと、攻撃や回避へ移れる時刻 (秒) */
    duration: 0.42,
    cancelFrom: 0.1,
    knockback: 1.6,
    hitStop: 0.12,
    /** 火花を散らす盾の位置。体の中心から前への距離と、足元からの高さの範囲 (m) */
    shield: { reach: 0.5, low: 0.75, high: 1.45 }
  },

  /** 攻撃を弾き返されてよろける。cancelFrom からは回避とガードへ移れる (秒) */
  reel: { duration: 0.75, cancelFrom: 0.42, knockback: 4.5 },

  /** patience は、手帳で使うと決めてから、途中の行動が終わって飲み始めるのを待つ時間 (秒) */
  potion: { count: 3, heal: 45, duration: 1.4, healAt: 0.8, speed: 1.5, patience: 3 },

  hurt: { duration: 0.5, knockback: 5.5, hitStop: 0.075, invulnerableAfter: 0.35 },

  stamina: {
    regen: 30,
    guardRegenRatio: 0.35,
    regenDelay: 0.65,
    sprintCost: 13,
    /** 使い切った後、再び走り出せる量 */
    sprintRecover: 20
  },

  /** 被弾判定の円柱。足元からの高さと半径 */
  hurtbox: { from: 0.35, to: 1.55, radius: 0.3 },
  /** 受けた衝撃の減衰率 */
  impulseDamping: 8
} as const
