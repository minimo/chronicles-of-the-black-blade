import { penned, type Herd, type LivestockKind } from '../../livestock'
import type { Point } from '../../county'
import { PENS, type PenId } from './homesteads'
import { SITES } from './sites'

/** 群れの名前。囲いの群れは囲いの名前、放し飼いの鶏は集落の名前から付ける */
export type HerdId = PenId | 'villageHens' | 'axeRestHens' | 'wheelRutsHens'

const inPen = (kind: LivestockKind, count: number, id: PenId, margin: number) => penned(id, PENS[id], kind, count, margin)
const loose = (id: HerdId, site: Point, dx: number, dz: number, count: number, reach: Herd['reach']): Herd =>
  ({ id, kind: 'chicken', count, x: site.x + dx, z: site.z + dz, reach })

/** 家畜の居場所。鶏だけは囲わず、小屋の周りで放し飼いにする */
export const HERDS: readonly Herd[] = [
  inPen('sheep', 4, 'villageSheep', 1.3), inPen('cow', 2, 'villageCattle', 1.9), loose('villageHens', SITES.village, 11.4, 19.4, 5, [2.6, 2.2]),
  inPen('goat', 2, 'axeRestGoats', 1.2), loose('axeRestHens', SITES.axeRest, -0.6, 18.4, 3, [1.9, 1.7]),
  inPen('cow', 2, 'wheelRutsCattle', 1.9), loose('wheelRutsHens', SITES.wheelRuts, 12.2, 18, 3, [2, 1.7])
]
