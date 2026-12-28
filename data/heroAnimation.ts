/** 主人公の演技の選び方とつなぎ方 */
/** 足が着いたとみなす高さ (m)。人は足首とつま先の高さの合計、獣はつま先だけの高さで比べる */
export const FOOT_HEIGHTS = {
  human: { lift: 0.08, land: 0.025 },
  hound: { lift: 0.05, land: 0.02 },
  beast: { lift: 0.14, land: 0.075 }
} as const

/** 坂や段差に両足を合わせる強さ */
export const GROUND_FIT = { maxOffset: 0.34, maxDrop: 0.2, maxTilt: 0.45, damping: 16 } as const

export const HERO_ANIMATION = {
  /** 足音が最も強くなる速さ (m/s) */
  fullStride: 7,
  /**
   * 速度ごとの演技。中間の速度では2つを同じ位相で混ぜる。
   * cadence は1秒あたりの歩行周期の数で、足りない歩幅は脚の開きで補う。
   */
  gaits: {
    free: [
      { clip: 'idle', speed: 0, cadence: 0.98 },
      { clip: 'walk', speed: 1.7, cadence: 0.98 },
      { clip: 'run', speed: 4.8, cadence: 1.46 },
      { clip: 'sprint', speed: 7.4, cadence: 2.0 }
    ],
    armed: [
      { clip: 'armedIdle', speed: 0, cadence: 0.95 },
      { clip: 'armedWalk', speed: 1.45, cadence: 0.95 },
      { clip: 'armedRun', speed: 4.3, cadence: 1.48 }
    ]
  },
  /**
   * 抜刀して立つ演技 (armedIdle) は、静かな構え、見回し、静かな構え、剣を眺める仕草の順に並んでいる。
   * calm は最初の静かな構えの長さ (秒)。始まりと終わりの姿勢が同じなので、戦闘中はここだけを繰り返す
   */
  armedIdle: {
    calm: 2.536,
    /** 腰を引いて剣を眺めても膝が伸びきらないよう、左足と右足を寄せる量。前が正 (m) */
    footOffsets: [-0.1, 0.06]
  },
  /** 演技の歩幅を伸び縮みさせてよい範囲と、実際の速さに合わせる早さ */
  stride: { min: 0.35, max: 1.25, damping: 24 },
  speedDamping: 16,
  /** 盾を構えたまま、体の向きを変えずに歩く演技。cadence と maxStride の範囲で歩数と歩幅を速さに合わせる */
  guardWalk: {
    clips: { forward: 'guardForward', back: 'guardBack', left: 'guardLeft', right: 'guardRight' },
    cadence: { min: 0.75, max: 1.35 },
    maxStride: 1.25,
    velocityDamping: 18,
    directionDamping: 9,
    /** 進む向きに対して左右の足を離しておく距離 (m)。斜めに歩くとき、すれ違う足が重ならないようにする */
    footGap: 0.22,
    /** 切り返しで一瞬止まっても、歩きの演技を続ける時間 (秒) */
    pause: 0.12
  },
  /** 構えるときと、歩いた後に止まるとき、片足ずつ踏み替えて構えの足幅にする */
  guardStep: { duration: 0.24, delay: 0.17, lift: 0.07, liftDistance: 0.3 },
  /** ジャストガードで盾を外へ払う。peak で払い切り、settle で構えに戻る (秒)。角度は上体のひねり、腕の開きと持ち上げ (rad) */
  deflect: { peak: 0.09, settle: 0.42, twist: 0.55, open: 0.4, lift: 0.3 },
  /** 梯子を上り下りする姿勢。長さは m、角度は rad。項目の意味は game/animation/LadderClimb.ts */
  climb: { sink: 0.07, sway: 0.025, near: 0.13, lean: 0.17, twist: 0.16, look: 0.2, toe: 0.12, splay: 0.3, wrap: 0.35 },
  /** 構えて立ったまま敵へ向き直るときの足の踏み替え。角度は、体の向きに対する足の遅れ (rad) */
  guardTurn: { from: 0.28, settleDelay: 0.12, settled: 0.08, limit: 0.6, duration: 0.18, lift: 0.05 },
  /** これより遅ければ立ち止まっているとみなす (m/s) */
  movingSpeed: 0.3,
  /**
   * これより速く走っていたら、足を踏ん張って止まる (m/s)。
   * 方向キーを持ち替える間は入力が一瞬途切れるため、delay 秒続くまでは走りの演技を保つ
   */
  stop: { from: 3.4, delay: 0.1 },
  /** 落下の姿勢へ移る早さと戻る早さ。地面の凹凸で一瞬浮いただけなら、delay 秒までは姿勢を変えない */
  fall: { delay: 0.08, enter: 7, leave: 14 },
  /**
   * 着地の衝撃 (m/s) に応じて演技を変える。立ち止まっていれば全身で受け止め、動き出せば cancelAfter 秒で切り上げる。
   * 走りながらの軽い着地は、走りを続けたまま absorb の割合だけ膝を沈める
   */
  landing: { softSpeed: 3.2, hardSpeed: 8.5, cancelAfter: 0.16, absorb: { weight: 0.3, duration: 0.32 } },

  /** 動きを切り替えるときに姿勢の差を消す時間 (秒)。攻撃は判定が出る前に終える */
  blend: {
    move: 0.24, idle: 0.38, stop: 0.2, land: 0.1, attack: 0.12, dodge: 0.13, draw: 0.16, sheathe: 0.18, drink: 0.24, cast: 0.16, interact: 0.26, climb: 0.2,
    guard: 0.16, guardWalk: 0.2, guardSettle: 0.34, guardHit: 0.06, guardBreak: 0.09, deflect: 0.07, reel: 0.09, hurt: 0.08, dead: 0.14
  },
  /** 切り替えの直前の勢いとして引き継ぐ、関節の速さの上限 (rad/s) */
  maxCarrySpeed: 9,

  /** 三連撃。予備動作の時刻は演技の秒数、つなぎは実時間、足の高さは m */
  combo: {
    firstLead: 0.055, stepLift: 0.1,
    spinBlend: 0.18, spinStartSpeed: 0.35, spinAccelerateAt: 0.08,
    /** 剣の返り道から盾を引く。薙ぎ払いから借りる姿勢の時刻と、左腕の骨ごとの割合 */
    shieldPull: { clip: 'heavy', time: 0.67 },
    shieldArm: { LeftShoulder: 0.25, LeftArm: 0.45, LeftForeArm: 0.8, LeftHand: 0.8 }
  },

  /** 歩きながら抜刀や薬を飲むとき、上半身の骨ごとに演技へ従う割合 */
  upperBody: {
    Spine02: 0.35, Spine01: 0.6, Spine: 0.85, neck: 0.8, Head: 0.8,
    LeftShoulder: 1, LeftArm: 1, LeftForeArm: 1, LeftHand: 1,
    RightShoulder: 1, RightArm: 1, RightForeArm: 1, RightHand: 1
  },

  /** 加速と旋回で体を傾ける量 */
  lean: { acceleration: 0.011, maxPitch: 0.13, turn: 0.012, maxRoll: 0.17, damping: 8 },
  /** 段差を上り下りしたときの見た目の高さの追従速度 */
  heightDamping: 20,
  /** 剣と盾が、収納場所と手の間を移る時間 (秒) */
  mount: { sword: 0.12, shield: 0.26 },
  /** 剣を持ち替える瞬間に、右手を鞘の柄へ届かせる。その前後の、寄せる時間と離れる時間 (秒)。wrist は手首を鞘の向きへ合わせる割合 */
  grasp: { lead: 0.17, follow: 0.18, wrist: 0.75 }
} as const
