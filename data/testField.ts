const DEG = Math.PI / 180

/** 直方体の石造物。x, z は中心、base は底面の高さ */
export interface BlockSpec {
  x: number
  z: number
  width: number
  depth: number
  height: number
  base?: number
  yaw?: number
}

export interface PillarSpec {
  x: number
  z: number
  radius: number
  height: number
}

export interface RampSpec {
  x: number
  z: number
  width: number
  length: number
  height: number
  /** 上り方向の角度。+Z を 0 とする */
  yaw: number
}

/** 飾りの大きな物。collider は足元を中心とする直方体 */
export interface PropSpec {
  model: 'statue' | 'log' | 'stump'
  x: number
  z: number
  yaw: number
  scale: number
  collider: { width: number, depth: number, height: number }
}

const STEP = { count: 8, height: 0.22, depth: 0.42 }
const PLATFORM = { x: 17, z: 2, size: 7, height: STEP.count * STEP.height }

const stairs: BlockSpec[] = Array.from({ length: STEP.count }, (_, i) => ({
  // 西側から基壇へ上る。各段は地面から積み上げた直方体
  x: PLATFORM.x - PLATFORM.size / 2 - STEP.depth * (STEP.count - i - 0.5),
  z: PLATFORM.z,
  width: STEP.depth,
  depth: 3.2,
  height: STEP.height * (i + 1)
}))

const PILLAR_HEIGHTS = [4.6, 4.6, 2.1, 4.6, 1.2, 4.6, 3.3, 4.6]

export const TEST_FIELD = {
  seed: 7319,
  spawn: { x: 0, z: 14, yaw: Math.PI },

  /** 野犬の縄張り。出現位置を中心に巡回する */
  hounds: [
    { x: 23, z: -16 },
    { x: 26, z: -12 },
    { x: -20, z: -12 }
  ],

  terrain: {
    size: 120,
    segments: 120,
    /** 遺構を置く中央部は平坦にする */
    flatRadius: 25,
    flatBlend: 10,
    noise: { scale: 0.075, height: 1.6 },
    hills: [
      { x: 32, z: -30, height: 6, spread: 9 },
      // 登坂限界を超える急斜面。登れないことの確認にも使う
      { x: -34, z: 32, height: 15, spread: 6 }
    ],
    rim: { start: 50, end: 58, height: 12 },
    /** 急な所に加える岩の尾根。歩ける緩やかな所には効かない */
    ridges: { scale: 0.21, height: 5 }
  },

  walls: [
    // 屋根の落ちた広間。南に入口、東に狭い通路がある
    { x: -4.4, z: -9, width: 6.2, depth: 0.9, height: 4.2 },
    { x: 4.4, z: -9, width: 6.2, depth: 0.9, height: 3.6 },
    { x: 0, z: -21, width: 15, depth: 0.9, height: 4.8 },
    { x: -7.05, z: -15, width: 0.9, depth: 11.1, height: 4.2 },
    { x: 7.05, z: -17, width: 0.9, depth: 7.1, height: 3.8 },
    { x: 9.6, z: -14.2, width: 0.9, depth: 12.5, height: 3.4 },
    // 単独の低い壁。カメラとの間に挟まる状況を作る
    { x: -4, z: 5.5, width: 4.5, depth: 0.8, height: 1.5, yaw: 0.35 }
  ] satisfies BlockSpec[] as BlockSpec[],

  platform: {
    x: PLATFORM.x, z: PLATFORM.z, width: PLATFORM.size, depth: PLATFORM.size, height: PLATFORM.height
  } satisfies BlockSpec as BlockSpec,
  stairs,
  ramp: {
    x: PLATFORM.x, z: PLATFORM.z + PLATFORM.size / 2 + 2.1, width: 3, length: 4.2,
    height: PLATFORM.height, yaw: 180 * DEG
  } satisfies RampSpec as RampSpec,

  pillars: PILLAR_HEIGHTS.map((height, i): PillarSpec => {
    const angle = (i / PILLAR_HEIGHTS.length) * Math.PI * 2
    return { x: -17 + Math.cos(angle) * 5, z: 1 + Math.sin(angle) * 5, radius: 0.48, height }
  }),

  torches: [
    { x: -1.9, z: -7.9 },
    { x: 1.9, z: -7.9 },
    { x: 13, z: 4.6 },
    { x: -14.6, z: 3 }
  ],
  torch: { height: 1.7, poleRadius: 0.09 },

  banners: [
    { x: -3.6, z: -8.5, y: 3.7 },
    { x: 3.6, z: -8.5, y: 3.3 }
  ],

  trees: {
    count: 70,
    ring: { min: 25, max: 49 },
    /** 北西の森に木を集める割合 */
    grove: { x: -30, z: -28, radius: 14, share: 0.55 },
    spacing: 2.8,
    maxSlope: 32 * DEG,
    scale: { min: 0.72, max: 1.12 },
    trunkRadius: 0.3,
    colliderHeight: 5,
    /** 木と岩をまとめて描く区画の大きさ (m) */
    chunk: 30
  },

  rocks: {
    count: 34,
    ring: { min: 12, max: 48 },
    spacing: 2.5,
    radius: { min: 0.35, max: 1.5 }
  },

  /** 壁の足元に崩れ落ちた石。perMeter は壁1mあたりの数 */
  rubble: { perMeter: 2.4, perPillar: 7, spread: 1.5, size: { min: 0.12, max: 0.6 } },
  /** 外周の岩壁に埋める大岩 */
  crags: [
    { count: 58, from: 49.6, to: 51.2, sink: 0.3, scale: { min: 1.2, max: 4.2 } },
    { count: 26, from: 57, to: 59.5, sink: 0.45, scale: { min: 2.5, max: 5 } }
  ],
  /** 急斜面の丘を覆う岩。数と、中心からの距離 */
  outcrops: [
    { x: -34, z: 32, count: 4, from: 0.5, to: 2.5, sink: 0.35, scale: { min: 1.8, max: 2.8 } },
    { x: -34, z: 32, count: 13, from: 9, to: 12.5, sink: 0.3, scale: { min: 1, max: 3 } }
  ],

  props: [
    { model: 'statue', x: -17, z: 1, yaw: 1.4, scale: 1.55, collider: { width: 1.7, depth: 1.7, height: 2.5 } },
    { model: 'log', x: -11.5, z: 9.5, yaw: 0.6, scale: 1, collider: { width: 3.6, depth: 0.6, height: 0.6 } },
    { model: 'log', x: 24, z: 14, yaw: -0.9, scale: 1.1, collider: { width: 3.9, depth: 0.65, height: 0.65 } },
    { model: 'stump', x: -8.5, z: 17, yaw: 0, scale: 1, collider: { width: 0.8, depth: 0.8, height: 0.4 } },
    { model: 'stump', x: 13, z: 19, yaw: 2, scale: 1.15, collider: { width: 0.9, depth: 0.9, height: 0.45 } }
  ] satisfies PropSpec[] as PropSpec[],

  /** 当たり判定のない下草。数は面積全体に対する試行回数 */
  plants: {
    /** 描く範囲 (m) と、まとめて描く区画の大きさ (m) */
    viewDistance: 58,
    chunk: 14,
    /** この距離 (m) から先は、遠いほど間引く。minimum は最も遠い所で残す割合 */
    thinning: { from: 14, minimum: 0.22 },
    grass: { count: 62000, radius: 50, maxSlope: 38 * DEG },
    clumps: { count: 2600, radius: 46, maxSlope: 34 * DEG },
    ferns: { count: 420, radius: 50, maxSlope: 36 * DEG },
    shrubs: { count: 90, radius: 49, maxSlope: 34 * DEG }
  },

  /** 歩ける範囲の外に広がる山並みと森 */
  backdrop: { outer: 270, rings: 34, trees: 1500, height: 62 },
  landmarks: [
    { model: 'tower', x: 58, z: -58, yaw: 0.4, scale: 1.25, sink: 1.5 },
    { model: 'curtain', x: 41, z: -67, yaw: 1.72, scale: 1.2, sink: 2 },
    { model: 'gate', x: 74, z: -44, yaw: -0.5, scale: 1.25, sink: 2 }
  ],

  /** この高さより下に落ちたら開始地点へ戻す */
  killHeight: -20
} as const
