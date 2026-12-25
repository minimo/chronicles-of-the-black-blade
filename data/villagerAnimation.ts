/** 村の住人の演技の選び方とつなぎ方 */
export const VILLAGER_ANIMATION = {
  /** 槌の一打とみなす、手が下がる距離 (m) */
  hammer: { fall: 0.3 },
  stride: { min: 0.35, max: 1.3, damping: 14 },
  speedDamping: 10,
  /** これより遅ければ立ち止まっているとみなす (m/s) */
  movingSpeed: 0.12,
  /** 動きを切り替えるときに姿勢の差を消す時間 (秒) */
  blend: {
    walk: 0.4, idle: 0.5, talk: 0.5, wait: 0.6, work: 0.5, till: 0.6, chop: 0.6, draw: 0.6, scatter: 0.5, tend: 0.9, pick: 0.7, scrub: 0.7, pour: 0.6,
    lean: 0.7, sit: 0.9, chat: 0.6, sleep: 1.2
  },
  /** 手元を見ているか眠っていて、近くの相手へ顔を向けない演技 */
  absorbed: ['work', 'till', 'chop', 'draw', 'scatter', 'tend', 'pick', 'scrub', 'pour', 'sleep'] as readonly string[],
  /** 腰掛けや寝台へ体を移す時間 (秒) */
  settle: 0.9,
  maxCarrySpeed: 5,
  /** 歩いて止まるときの足の踏み替えと、立ったまま向きを変えるときの踏み替え */
  step: { duration: 0.32, delay: 0.24, lift: 0.05, liftDistance: 0.3 },
  turn: { from: 0.3, settleDelay: 0.15, settled: 0.1, limit: 0.8, duration: 0.28, lift: 0.045 },
  /**
   * 顔を向ける角度の上限 (rad)。giveUp より後ろにいる相手は追わない。neck は首が受け持つ割合。
   * seated は、腰掛ける演技でもともと首が向いている角度。その分を差し引き、相手を通り越さないようにする
   */
  look: { maxYaw: 1, giveUp: 1.9, maxPitch: 0.3, neck: 0.4, damping: 4.5, height: 1.55, seated: 0.3 },
  /** 描く距離 (m) */
  range: 130
} as const

/** 灯守の提げる灯籠 */
export const LANTERN = {
  /** 手首から見た、持ち手の位置 (m)。村人のモデルを作ったときに書き出した値 */
  grip: [-0.0051, -0.105, 0.016],
  /** 揺れの支点から重心までの長さ (m) と、揺れの収まる早さ (1/秒)。小さいと、歩く腕の振りと共振して大きく振れる */
  length: 0.33,
  damping: 16,
  light: { color: 0xffa458, intensity: 7, distance: 8, flicker: 0.16 },
  /** 光源を置く高さの上限と、体の軸からの距離の下限 (m)。顔や胸に近すぎると白く飛ぶ */
  lightHeight: 0.8,
  lightAway: 0.65,
  /** 休む間に床へ置いたときの、明るさの割合 */
  resting: 0.45,
  /** 話している間の明るさの割合と、変わる速さ。灯籠が胸の前へ上がり、寄って映す顔が白く飛ぶのを防ぐ */
  talking: { brightness: 0.35, easing: 3 }
} as const

/** 手に持つ道具。長さはどれも m */
export const HAND_TOOLS = {
  /** 柄のある道具の、刃から両手までの距離。carry は、提げて歩くときに右手で握る所 */
  shafts: { hoe: { left: 0.74, right: 1.27, carry: 0.74 }, axe: { left: 0.7, right: 0.36, carry: 0.36 } },
  /** 両手で使う持ち方と、提げる持ち方の切り替わりの早さ (1/秒) */
  regrip: 7,
  /** 道具を手に取り、置くのにかかる時間 (秒) */
  takeUp: 0.3,
  /** 桶と籠の揺れ。支点から重心までの長さと、揺れの収まる早さ (1/秒) */
  hanging: { length: 0.3, damping: 15 },
  /** 地面に置くときの、体から見た位置。左と前へ測る。height は底から持ち手まで */
  ground: { pail: { side: -0.46, front: 0.12, height: 0.43 }, basket: { side: 0.42, front: 0.36, height: 0.43 }, easing: 5 },
  /** 桶を傾ける角度 (rad) と、そのとき手より前へ出す距離、注ぎ始めと終わりの時刻 (秒)。水は桶の縁から reach だけ先へ落ちる */
  pour: { tilt: 1.8, ahead: 0.34, from: 0.9, to: 5.2, easing: 4, lip: [0, -0.18, 0.14], reach: 0.16, floor: 0.12 },
  /** 干し草を抱える所と、桶へ下ろす所。両手の間から、または足元から前と上へ測る。gone は下ろし終える時刻 (秒) */
  hay: { ahead: 0.12, above: 0.05, drop: { front: 1.02, up: 0.62 }, from: 0.5, gone: 2.6, easing: 4 },
  /** 荷を抱える腕の形を重ねる早さ (1/秒) と、骨ごとの割合 */
  bearing: { easing: 5, shoulder: 0.7, arm: 1 },
  /** 毛布を掛けるのにかかる時間 (秒) と、体の厚みに合わせた高さの倍率 */
  blanket: { time: 1.4, height: { merchant: 1.1, smith: 1.35, keeper: 1.25, herbalist: 2.05 } }
} as const

/** 井戸の釣瓶 */
export const WELL = {
  /** 軸木から持ち手までの、上がりきったときの長さと、下ろしたときに延びる長さ (m) */
  hang: 0.13,
  depth: 2.7,
  /** 縄を繰り出す早さ (m/s) と、下ろし終える時刻 (秒) */
  lowering: 2.1,
  lowered: 1.5,
  /** 手を離した釣瓶が、上がりきるまでの早さ (m/s) */
  rewind: 0.9,
  rope: { radius: 0.012, color: 0x6e5c3e, tail: 0.55 },
  /** 描く距離 (m) */
  range: 60
} as const

/** 仕事で飛び散る小さな粒 */
export const CRUMBS = {
  pool: 90,
  grain: { count: 16, color: 0xc9a75e, size: 0.011, forward: 1.5, up: 0.5, spread: 0.55 },
  chip: { count: 7, color: 0xb98d5a, size: 0.026, forward: 0.4, up: 1.9, spread: 1.1 },
  clod: { count: 6, color: 0x4a3524, size: 0.022, forward: -0.3, up: 1, spread: 0.6 },
  /** 着地してから消えるまでの時間 (秒) */
  life: 1.6
} as const
