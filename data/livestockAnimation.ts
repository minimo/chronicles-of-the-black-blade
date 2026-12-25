import type { Walker } from './audio'
import type { LivestockKind } from './livestock'

const common = {
  stride: { min: 0.3, max: 1.4, damping: 14 },
  maxCarrySpeed: 5,
  flash: 0,
  look: { maxYaw: 0.9, neck: 0.55, damping: 3 },
  stalk: { neck: 0, head: 0, damping: 5 }
}

/** 家畜の演技のつなぎ方。歩く速さと周期は、tools/assets/build_livestock_motions.py の値と合わせる */
export const LIVESTOCK_ANIMATION = {
  cow: {
    ...common, speedDamping: 5, turnStep: 0.5,
    gaits: [{ clip: 'idle', speed: 0, cadence: 0.6 }, { clip: 'walk', speed: 0.78, cadence: 0.67 }, { clip: 'run', speed: 3.6, cadence: 1.72 }],
    blend: { move: 0.9, attack: 1.1, stagger: 0.3, dead: 0.3 }, bend: { spine: 0.1, maxSpine: 0.12, roll: 0, maxRoll: 0, damping: 4 }
  },
  sheep: {
    ...common, speedDamping: 8, turnStep: 0.2,
    gaits: [{ clip: 'idle', speed: 0, cadence: 1 }, { clip: 'walk', speed: 0.62, cadence: 1.11 }, { clip: 'run', speed: 3.2, cadence: 2.38 }],
    blend: { move: 0.4, attack: 0.6, stagger: 0.3, dead: 0.3 }, bend: { spine: 0.05, maxSpine: 0.16, roll: 0.01, maxRoll: 0.08, damping: 7 }
  },
  goat: {
    ...common, speedDamping: 8, turnStep: 0.2,
    gaits: [{ clip: 'idle', speed: 0, cadence: 1 }, { clip: 'walk', speed: 0.64, cadence: 1.16 }, { clip: 'run', speed: 3.2, cadence: 2.38 }],
    blend: { move: 0.4, attack: 0.55, stagger: 0.3, dead: 0.3 }, bend: { spine: 0.05, maxSpine: 0.16, roll: 0.01, maxRoll: 0.08, damping: 7 }
  },
  chicken: {
    ...common, speedDamping: 12, turnStep: 0.06, look: { maxYaw: 1.1, neck: 0.4, damping: 9 },
    gaits: [{ clip: 'idle', speed: 0, cadence: 1.5 }, { clip: 'walk', speed: 0.42, cadence: 1.79 }, { clip: 'run', speed: 2.1, cadence: 3.7 }],
    blend: { move: 0.18, attack: 0.22, stagger: 0.2, dead: 0.2 }, bend: { spine: 0, maxSpine: 0, roll: 0, maxRoll: 0, damping: 8 }
  }
} as const

/** 足音の種類と、足が離れた、着いたとみなす高さ、足音が最も強くなる速さ、描く距離 (m) */
export const LIVESTOCK_STEPS: Record<LivestockKind, { walker: Walker, heights: { lift: number, land: number }, fullStride: number, range: number }> = {
  cow: { walker: 'cattle', heights: { lift: 0.06, land: 0.04 }, fullStride: 3, range: 110 },
  sheep: { walker: 'flock', heights: { lift: 0.035, land: 0.022 }, fullStride: 3, range: 85 },
  goat: { walker: 'flock', heights: { lift: 0.035, land: 0.022 }, fullStride: 3, range: 85 },
  chicken: { walker: 'fowl', heights: { lift: 0.03, land: 0.018 }, fullStride: 2, range: 50 }
}

/** 毛の色に掛ける色。素材の白は、日なたで飛んでしまうため落とす */
export const LIVESTOCK_TINT: Record<LivestockKind, number> = { cow: 0xd8d0c6, sheep: 0xa8a093, goat: 0xc6c0b6, chicken: 0xe6e0d8 }
