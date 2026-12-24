/** 村の住人の演技の選び方とつなぎ方 */
export const VILLAGER_ANIMATION = {
  /** 槌の一打とみなす、手が下がる距離 (m) */
  hammer: { fall: 0.3 },
  stride: { min: 0.35, max: 1.3, damping: 14 },
  speedDamping: 10,
  /** これより遅ければ立ち止まっているとみなす (m/s) */
  movingSpeed: 0.12,
  /** 動きを切り替えるときに姿勢の差を消す時間 (秒) */
  blend: { walk: 0.35, idle: 0.45, talk: 0.5, wait: 0.6, work: 0.5 },
  maxCarrySpeed: 5,
  /** 歩いて止まるときの足の踏み替えと、立ったまま向きを変えるときの踏み替え */
  step: { duration: 0.32, delay: 0.24, lift: 0.05, liftDistance: 0.3 },
  turn: { from: 0.3, settleDelay: 0.15, settled: 0.1, limit: 0.8, duration: 0.28, lift: 0.045 },
  /** 顔を向ける角度の上限 (rad)。giveUp より後ろにいる相手は追わない。neck は首が受け持つ割合 */
  look: { maxYaw: 1, giveUp: 1.9, maxPitch: 0.3, neck: 0.4, damping: 4.5, height: 1.55 },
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
  lightAway: 0.65
} as const
