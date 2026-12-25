import { PENS, type PenId } from './homesteads'
import { SITES } from './world'

export type LivestockKind = 'cow' | 'sheep' | 'goat' | 'chicken'

interface Species {
  /** 当たり判定の円柱 (m) */
  body: { radius: number, height: number }
  /** 重なりを解くための円。体の中心から前への距離と半径 (m) */
  circles: readonly (readonly [number, number])[]
  /** 押されて動くか。大きな獣は動かず、相手が下がる */
  movable: boolean
  walkSpeed: number
  fleeSpeed: number
  turnRate: number
  acceleration: number
  /** 立ち止まる時間と、草を食べる時間の範囲 (秒) */
  idle: readonly [number, number]
  graze: readonly [number, number]
  /** 立ち止まったときに草を食べ始める割合 */
  appetite: number
  /** 走る者や武器を振る者から逃げ始める距離と、歩いて近づく者をよける距離 (m) */
  alarm: number
  shy: number
}

/** 家畜の種類ごとの体と気質 */
export const LIVESTOCK: Record<LivestockKind, Species> = {
  cow: {
    body: { radius: 0.45, height: 1.3 }, circles: [[0.62, 0.4], [0, 0.46], [-0.62, 0.42]], movable: false,
    walkSpeed: 0.62, fleeSpeed: 2.2, turnRate: 0.75, acceleration: 1.6, idle: [5, 12], graze: [12, 26], appetite: 0.75, alarm: 3.6, shy: 0
  },
  sheep: {
    body: { radius: 0.3, height: 0.8 }, circles: [[0.24, 0.27], [-0.22, 0.28]], movable: true,
    walkSpeed: 0.55, fleeSpeed: 3, turnRate: 2.4, acceleration: 6, idle: [3, 8], graze: [8, 20], appetite: 0.8, alarm: 6.5, shy: 2.2
  },
  goat: {
    body: { radius: 0.27, height: 0.8 }, circles: [[0.2, 0.24], [-0.18, 0.25]], movable: true,
    walkSpeed: 0.6, fleeSpeed: 3, turnRate: 2.8, acceleration: 7, idle: [3, 9], graze: [6, 14], appetite: 0.6, alarm: 5, shy: 1.4
  },
  chicken: {
    body: { radius: 0.12, height: 0.36 }, circles: [[0, 0.15]], movable: true,
    walkSpeed: 0.42, fleeSpeed: 2.1, turnRate: 7, acceleration: 9, idle: [1.2, 4], graze: [3, 8], appetite: 0.7, alarm: 4.2, shy: 1.5
  }
}

export type HerdId = PenId | 'villageHens' | 'axeRestHens' | 'wheelRutsHens'

/** 群れの居場所。margin は囲いの縁から残す幅 (m) */
export interface Herd {
  /** 囲いの名前。放し飼いの鶏は、集落の名前から付ける */
  id: HerdId
  kind: LivestockKind
  count: number
  x: number
  z: number
  /** 歩き回る範囲の半分の幅と奥行き (m) */
  reach: readonly [number, number]
}

const BAY = 3.15
const inPen = (kind: LivestockKind, count: number, id: PenId, margin: number): Herd => {
  const { x, z, bays } = PENS[id]
  return { id, kind, count, x, z, reach: [(bays[0] * BAY) / 2 - margin, (bays[1] * BAY) / 2 - margin] }
}
const loose = (id: HerdId, site: { x: number, z: number }, dx: number, dz: number, count: number, reach: Herd['reach']): Herd =>
  ({ id, kind: 'chicken', count, x: site.x + dx, z: site.z + dz, reach })

/** 家畜の居場所。鶏だけは囲わず、小屋の周りで放し飼いにする */
export const HERDS: readonly Herd[] = [
  inPen('sheep', 4, 'villageSheep', 1.3), inPen('cow', 2, 'villageCattle', 1.9), loose('villageHens', SITES.village, 11.4, 19.4, 5, [2.6, 2.2]),
  inPen('goat', 2, 'axeRestGoats', 1.2), loose('axeRestHens', SITES.axeRest, -0.6, 18.4, 3, [1.9, 1.7]),
  inPen('cow', 2, 'wheelRutsCattle', 1.9), loose('wheelRutsHens', SITES.wheelRuts, 12.2, 18, 3, [2, 1.7])
]

export const HERDING = {
  seed: 53,
  /** 主人公からこの距離より遠い家畜は動かさない (m) */
  activeDistance: 60,
  /** 行き先に着いたとみなす距離と、仲間から空ける距離の倍率 */
  arriveDistance: 0.35,
  spacing: 2.6,
  /** たどり着けないまま、歩くのをやめるまでの時間 (秒) */
  patience: 14,
  /** 逃げ終えてから落ち着くまでの時間 (秒) */
  calmAfter: 1.6,
  /** 餌をもらったときの、集まる範囲 (m) と、食べ続ける時間 (秒)、歩みを速める倍率 */
  feeding: { spread: 1.7, time: [14, 26], haste: 1.7 },
  /** この速さより速く動く主人公に驚く (m/s) */
  startleSpeed: 3.2,
  impulseDamping: 8
} as const
