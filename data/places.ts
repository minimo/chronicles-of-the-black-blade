import type { AltarId } from './balance'
import * as grauen from './counties/grauen/places'
import type { ItemId } from './items'

/** 宝箱と石板の名前。記録に残すため、郡をまたいで重ならないようにする */
export type ChestId = 'hall' | 'hunter' | 'camp' | 'field' | 'circle' | 'fort' | 'lair'
export type InscriptionId = 'statue' | 'platform' | 'hall'

export interface ChestData {
  x: number
  z: number
  /** 正面 (錠前のある側) の向き */
  yaw: number
  gold?: number
  items?: Partial<Record<ItemId, number>>
}

export interface InscriptionData {
  x: number
  z: number
  /** 刻んだ面の向き */
  yaw: number
  title: string
  text: string
}

/** 街道の祠。祈ると体を休め、旅を記録する */
export interface ShrineData {
  name: string
  x: number
  z: number
  yaw: number
}

export interface AltarData {
  name: string
  x: number
  z: number
  /** 手が届く距離 (m) */
  reach: number
  /** 祭壇から漏れる光。height は地面からの高さ (m) */
  glow: { height: number, color: number, intensity: number, distance: number }
  /** 周りの草木の色を変える範囲 (m)。inner から outer へ薄れる */
  influence: { inner: number, outer: number }
}

export interface PlaceName {
  name: string
  x: number
  z: number
  /** 大きな字で書く */
  major?: boolean
}

/** すべての郡の宝箱と石板。中身や刻文は、どの郡にいても名前だけで引く */
export const CHESTS: Record<ChestId, ChestData> = { ...grauen.CHESTS }
export const INSCRIPTIONS: Record<InscriptionId, InscriptionData> = { ...grauen.INSCRIPTIONS }

export const INTERACTION = {
  /** 物に手が届く距離に加える余裕 (m) と、体の向きから外れてよい角度 (rad) */
  reach: { chest: 1.75, tablet: 1.8, shrine: 2.3, campfire: 2.6, person: 2.7 },
  /** 祠で祈る、焚き火で休む、人と話すときに、敵に追われていてはならない距離 (m) */
  calmDistance: 26,
  /** 画面に出す、できることの名前 */
  labels: { chest: '開ける', tablet: '刻文を読む', shrine: '祈る', campfire: '休む', altar: '祈りを捧げる', person: '話す' },
  /** 敵に追われていてできないときの言い方 */
  refusals: { chest: '開けられない', tablet: '刻文を読めない', shrine: '祈れない', campfire: '休めない', altar: '祈りを捧げられない', person: '話せない' },
  halfAngle: 1.35,
  /** 演技の長さと、手が触れる時刻 (秒)、触れる物へ向き直る速さ (rad/s) */
  gestures: { open: { duration: 1.3, touchAt: 0.55 }, touch: { duration: 1.25, touchAt: 0.42 } },
  /** 触れてから、歩き出せるようになるまでの時間 (秒) */
  releaseAfter: 0.3,
  turnRate: 9
} as const
