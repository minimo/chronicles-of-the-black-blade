import type { Vec3Tuple } from '../game/types'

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

/** 置く物。model は素材の glb の中の名前。yaw 0 で正面が +Z を向く */
export interface Placement {
  model: string
  x: number
  z: number
  /** 足元の高さ (m)。省くと地面に合わせる */
  y?: number
  yaw?: number
  scale?: number
  /** 地面へ余分に沈める深さ (m) */
  sink?: number
  /** 部屋に置く家具。渡さなければ建物ごとの物 (data/dwellings.ts) */
  room?: string
}

export type EnemyKind = 'hound' | 'marauder' | 'wraith' | 'beast'

export interface EnemySpawn {
  kind: EnemyKind
  x: number
  z: number
  /** 渡さなければ、向きは乱数で決まる */
  yaw?: number
  /** 均衡の値がこの範囲にある間だけ現れる。法へ寄ると亡霊が減り、混沌へ寄ると増える */
  balance?: { from?: number, to?: number }
}

/** 当たり判定の形。座標は物の足元が原点 */
export interface Solid {
  /** [中心 x, y, z, 幅, 高さ, 奥行き, yaw] */
  boxes?: readonly (readonly number[])[]
  /** [中心 x, y, z, 半径, 高さ] */
  cylinders?: readonly (readonly number[])[]
  hulls?: readonly (readonly Vec3Tuple[])[]
  /** 手すりや梯子の縦木。[端 x, y, z, もう一方の端 x, y, z, 半径]。人は止まるが、カメラと視線は遮らず、地面を塞ぐ範囲にも数えない */
  bars?: readonly (readonly number[])[]
}

/** どの郡でも同じ値。郡ごとの配置は data/counties にある */
export const WORLD = {
  /** この高さより下に落ちたら開始地点へ戻す */
  killHeight: -40,
  /** 吊り橋の姿は、主人公がこの距離より離れている間に入れ替える (m) */
  bridgeUnseen: 110,
  /** 地形の升目の大きさ (m) */
  cell: 2,
  /** 登れない外周の岩壁。郡の縁から start (m) の所で立ち上がり始め、end で height に届く */
  rim: { start: 24, end: 5, height: 27 },
  /** 道の、踏み固めた幅の半分と、地面をならす幅の半分 (m) */
  roads: { width: 1.5, shoulder: 7 },

  /** 人は止まるが、カメラと視線は遮らない細い物 */
  thinModels: [
    'standard', 'signpost', 'fence', 'stakes', 'pen_gate', 'clothesline', 'dryrack', 'scarecrow', 'tools', 'washtub', 'trough', 'manger', 'sawbuck', 'chopblock',
    'wheels', 'grindstone', 'barrow', 'skeps', 'bridge_fallen'
  ] as readonly string[],
  /** 物ごとの当たり判定。構造物の分は structureSolids.json にある */
  solids: {
    statue: { boxes: [[0, 0.8, 0, 1.1, 1.6, 1.1, 0]] },
    log: { boxes: [[0, 0.3, 0, 3.6, 0.6, 0.6, 0]] },
    stump: { cylinders: [[0, 0.2, 0, 0.42, 0.4]] },
    barrel: { cylinders: [[0, 0.44, 0, 0.36, 0.88]] },
    crate: { boxes: [[0, 0.18, 0, 0.84, 0.36, 0.42, 0]] },
    table: { boxes: [[0, 0.28, 0, 1.8, 0.56, 0.68, 0]] },
    firepit: { cylinders: [[0, 0.16, 0, 0.7, 0.34]] },
    oldtree: { cylinders: [[0, 1, 0, 0.3, 2]] },
    curtain: { boxes: [[0, 4.3, 0, 14.8, 8.6, 2.2, 0]] },
    chest: { boxes: [[0, 0.3, 0, 0.98, 0.6, 0.56, 0]] },
    tablet: { boxes: [[0, 0.62, 0, 0.92, 1.24, 0.2, 0]] }
  } satisfies Record<string, Solid> as Record<string, Solid>,
  torch: { height: 1.7, poleRadius: 0.09 },

  forests: {
    spacing: 3.6,
    maxSlope: 34 * DEG,
    scale: { min: 0.72, max: 1.2 },
    trunkRadius: 0.3,
    colliderHeight: 5,
    /** 道と構造物から離す距離 (m) */
    clearance: { road: 4.6, structure: 3.2 },
    /** 立体の木と1枚絵の木を入れ替える距離 (m)。この幅で溶かし合わせる */
    detail: { from: 44, to: 52 },
    capacity: 220
  },

  rocks: {
    spacing: 5,
    radius: { min: 0.35, max: 1.7 },
    /** 岩の周りに残す、道と構造物からの距離 (m) */
    clearance: { road: 3.4, structure: 1.4 },
    /** 外周の岩壁に埋める大岩。density は縁 1m あたりの数、from と to は縁からの距離 (m) */
    crags: [
      { density: 0.105, from: 25, to: 21, sink: 0.35, scale: { min: 1.6, max: 5 } },
      { density: 0.075, from: 18, to: 11, sink: 0.62, scale: { min: 5, max: 11 } },
      { density: 0.04, from: 9, to: 3, sink: 0.5, scale: { min: 5, max: 11 } }
    ]
  },

  /** 当たり判定のない下草。数は 1m² あたりの試行回数 */
  plants: {
    seed: 11,
    viewDistance: 58,
    /** この距離 (m) から先は、遠いほど間引く。margin は区画の中心から手前へ取る余裕 (区画の辺に対する割合) */
    thinning: { from: 14, minimum: 0.22, margin: 0.22 },
    /** 1フレームに草を生やし直す時間の上限 (ミリ秒) */
    budget: 2.5,
    grass: { density: 6.2, cell: 14, maxSlope: 38 * DEG },
    clumps: { density: 0.26, cell: 28, maxSlope: 34 * DEG },
    ferns: { density: 0.075, cell: 28, maxSlope: 36 * DEG },
    shrubs: { density: 0.014, cell: 28, maxSlope: 34 * DEG }
  },

  /** 歩ける範囲の外に広がる山並みと森。width は郡の縁からの幅 (m)、trees は 1m² あたりの木の数 */
  backdrop: { width: 370, rings: 30, trees: 0.001631, height: 120 }
} as const
