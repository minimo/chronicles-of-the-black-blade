import * as grauen from './counties/grauen/places'
import type { ItemId } from './items'

/** 宝箱と石板の名前。記録に残すため、郡をまたいで重ならないようにする */
export type ChestId = 'hall' | 'hunter' | 'camp' | 'field' | 'circle' | 'fort' | 'tower' | 'lair'
export type InscriptionId = 'statue' | 'platform' | 'hall'

export interface ChestData {
  x: number
  z: number
  /** 足元の高さ (m)。建物の上に置くときに書く。省くと地面に置く */
  y?: number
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
  reach: { chest: 1.75, tablet: 1.8, shrine: 2.3, campfire: 2.6, person: 2.7, climb: 1.6, descend: 1.3, item: 1.6 },
  /** 画面に出す、できることの名前 */
  labels: { chest: '開ける', tablet: '刻文を読む', shrine: '祈る', campfire: '休む', person: '話す', climb: '登る', descend: '降りる', item: '拾う' },
  ladder: '梯子',
  gold: '金貨',
  /** 荷物に入らない落とし物の上では、襲ってくる敵がこれより近ければ、拾うのと同じボタンを回避にする (m) */
  wary: 8,
  /**
   * 初めて手に入れた物の詳細。lidDelay は、宝箱に触れてから、蓋が開くのを見せて出すまでの時間 (秒)。
   * 出してから hold の間は閉じない。戦いながら連打していた操作で、読む前に閉じるのを防ぐ (秒)
   */
  examine: { lidDelay: 0.8, hold: 0.4 },
  halfAngle: 1.35,
  /** 演技の長さと、手が触れる時刻 (秒)、触れる物へ向き直る速さ (rad/s) */
  gestures: { open: { duration: 1.3, touchAt: 0.55 }, touch: { duration: 1.25, touchAt: 0.42 } },
  /** 触れてから、歩き出せるようになるまでの時間 (秒) */
  releaseAfter: 0.3,
  turnRate: 9
} as const
