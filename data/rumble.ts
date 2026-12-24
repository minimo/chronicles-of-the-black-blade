/** コントローラーの震え。strong は低く重い揺れ、weak は細かい揺れ (0〜1)。seconds は長さ (秒) */
export interface Pulse {
  strong: number
  weak: number
  seconds: number
}

export const RUMBLE = {
  hit: { strong: 0.18, weak: 0.4, seconds: 0.08 },
  heavyHit: { strong: 0.5, weak: 0.6, seconds: 0.14 },
  guard: { strong: 0.4, weak: 0.35, seconds: 0.12 },
  deflect: { strong: 0.55, weak: 1, seconds: 0.16 },
  guardBreak: { strong: 0.9, weak: 0.6, seconds: 0.32 },
  hurt: { strong: 0.8, weak: 0.5, seconds: 0.24 },
  death: { strong: 1, weak: 0.4, seconds: 0.7 },
  absorb: { strong: 0.2, weak: 0.5, seconds: 0.12 },
  roar: { strong: 0.6, weak: 0.9, seconds: 1.1 },
  stomp: { strong: 0.6, weak: 0.2, seconds: 0.14 },
  heavyStomp: { strong: 1, weak: 0.5, seconds: 0.4 },
  /** 咆哮と地響きが伝わる距離 (m) と、これより弱ければ震わせない境目 */
  range: 28,
  faint: 0.08
} as const
