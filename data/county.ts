import type { Homestead } from './homesteads'
import type { Herd } from './livestock'
import type { PersonId } from './people'
import type { ChestData, ChestId, InscriptionData, InscriptionId, PlaceName, ShrineData } from './places'
import type { Routine } from './routines'
import type { BlockSpec, EnemySpawn, PillarSpec, Placement, RampSpec } from './world'

export interface Point {
  x: number
  z: number
}

/** 円の範囲 (m) */
export interface Circle extends Point {
  radius: number
}

type Range = readonly [from: number, to: number]

/** 高さの付いた、なだらかな山。spread は広がり (m) */
interface Rise extends Point {
  height: number
  spread: number
}

/** 岩壁で囲んだ窪地。inner から crest へ立ち上がり、outer で元の高さに戻る。南 (+Z) の側だけを、opening の角度で開ける */
interface Basin extends Point {
  inner: number
  crest: number
  outer: number
  height: number
  opening: number
  openingBlend: number
}

/** 折れ線。点は [x, z] */
export type Line = readonly (readonly [x: number, z: number])[]

/** 岩を切り開いた道。line に沿って幅 width を height の高さまで削り、bank の幅で元の地面へ戻す。低い所は埋めない */
interface Cutting { line: Line, width: number, bank: number, height: number }

/** 川の削った谷。底の幅が width、縁までの斜面の幅が bank、底の高さが floor。fatal より下まで落ちると助からない */
interface Gorge { line: Line, width: number, bank: number, floor: number, fatal: number }

/** 地形。外周の岩壁は、郡の広さに合わせて自動で立ち上がる */
export interface Land {
  /** 1辺の長さ (m)。data/world.ts の cell の倍数にする */
  size: number
  /** 緩やかな起伏。scale は細かさ、height は高低差 (m) */
  undulation: readonly { scale: number, height: number, offset: number }[]
  /** 大きな丘。height を負にすると窪地になる */
  uplands: readonly Rise[]
  /** 平らにならす所。radius までを height にそろえ、blend の幅で周りへつなぐ */
  flats: readonly (Circle & { blend: number, height: number })[]
  /** ならした後に盛り上げる丘 */
  hills: readonly Rise[]
  basins: readonly Basin[]
  /** 急な所に加える岩の尾根。歩ける緩やかな所には効かない */
  ridges: readonly { scale: number, height: number }[]
  /** 道のために地面をならさない所 */
  roadFree?: Circle & { blend: number }
  /** 岩と谷は最後に刻む。木と岩の並びは、刻む前の地形で決まる */
  cuttings?: readonly Cutting[]
  gorges?: readonly Gorge[]
}

/** 石造りの遺跡。radius は、木と岩を避けて並べるために調べる範囲 (m) */
export interface Ruins extends Circle {
  walls: readonly BlockSpec[]
  platform: BlockSpec
  stairs: readonly BlockSpec[]
  ramp: RampSpec
  pillars: readonly PillarSpec[]
  banners: readonly (Point & { y: number })[]
  /** 広間の床に残る石畳。縁の外側から内側への座標の組で、side は中心からの左右の距離 */
  paving: { side: Range, north: Range, south: Range }
  /** 壁の足元に崩れ落ちた石。perMeter は壁1mあたりの数 */
  rubble: { perMeter: number, perPillar: number, spread: number, size: { min: number, max: number } }
}

/** 急斜面を覆う岩。数と、中心からの距離。opening は南に開けておく角度で、0 なら全体を覆う */
interface Outcrop extends Point {
  count: number
  from: number
  to: number
  sink: number
  scale: { min: number, max: number }
  opening: number
}

/** 落ちて、直している途中の吊り橋。x, y, z は橋板の中央。yaw は手前の岸の向き */
export interface BridgeData extends Point {
  y: number
  yaw: number
  /** 依頼を after 本終えると、model の形まで直る。初めの1つは、落ちたままの姿 */
  stages: readonly { after: number, model: string }[]
}

/** 郡。地方を分けた土地で、1枚の地図になる。景色も、当たり判定も、そこに居る者も、ここに書いた配置から作る */
export interface County {
  /** 旅の記録に残す名前。変えると、前の記録を読めなくなる */
  id: string
  name: string
  /** 乱数の種。用途ごとに、決まった数を足して使う */
  seed: number
  /** 郡に現れる所 */
  spawn: Point & { yaw: number }
  land: Land
  /** 人の通う道。点を滑らかにつなぐ */
  roads: readonly (readonly (readonly [x: number, z: number])[])[]
  /** 踏み荒らされて土が見える所と、石を敷いた所 */
  clearings: readonly (Circle & { kind: 'dirt' | 'paved' })[]
  /** 円の範囲と本数を決めた森。sparse は、何もない草原にまばらに生える木で、林の土にはしない。open には生やさない */
  forests: { seed: number, groves: readonly (Circle & { count: number, sparse?: boolean })[], open: readonly Circle[] }
  rocks: { seed: number, count: number, outcrops: readonly Outcrop[] }
  /** 木と岩の並びが決まった後で、それらを取り除く所。初めから避けて並べると、離れた森や岩の並びまで変わってしまう */
  cleared: readonly Circle[]
  /** 歩ける範囲の外に見える建物 */
  landmarks: readonly Placement[]
  /** 隣の郡へ続く吊り橋 */
  bridge?: BridgeData

  ruins?: Ruins
  /** まとめて描く、場所ごとの構造物。structures.glb にある物 */
  sites: Record<string, readonly Placement[]>
  /** 数の多い小物。furnishings.glb と ruins.glb にある物 */
  furnishings: readonly Placement[]
  /** 城壁、門 */
  masonry: readonly Placement[]
  torches: readonly Point[]
  /** 薪の炎。height は地面からの高さ */
  campfires: readonly (Point & { height: number, size: number })[]
  /** 供えた灯。side は供えられた物から見た左右、front は前への距離、height は地面からの高さ (m) */
  offerings: readonly (Point & { yaw: number, lamps: readonly { side: number, front: number, height: number }[] })[]

  /** 人の住む所と、その広さ (m) */
  settlements: readonly Circle[]
  /** 集落の暮らしを支える物。名前は sites とそろえる */
  homesteads: Record<string, Homestead>
  herds: readonly Herd[]
  /** 住人の1日 */
  residents: Partial<Record<PersonId, Routine>>

  chests: Partial<Record<ChestId, ChestData>>
  inscriptions: Partial<Record<InscriptionId, InscriptionData>>
  shrines: readonly ShrineData[]
  /** 地図に載せる地名 */
  placeNames: readonly PlaceName[]
  /** 石に囲まれた場所。残響を足し、低い持続音の曲に替える */
  halls: readonly (Circle & { echo: number })[]
  enemies: readonly EnemySpawn[]
}
