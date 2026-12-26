import { homestead, settingAt, type Homestead } from '../../homesteads'
import { SITES } from './sites'

/** 斧置きと轍の洗い桶の大きさ。使う人の背丈に合わせて、村の物より小さい */
export const SMALL_TUB = 0.95

const village = settingAt(SITES.village)
const axeRest = settingAt(SITES.axeRest)
const wheelRuts = settingAt(SITES.wheelRuts)

/** 家畜の囲い。家畜の居場所も同じ値から決める */
export const PENS = {
  villageSheep: village.pen(18.5, 33.5, [5, 4], ['north', 1]),
  villageCattle: village.pen(35.5, 16.5, [3, 4], ['west', 1]),
  axeRestGoats: axeRest.pen(-9.6, 15, [3, 2], ['east', 0]),
  wheelRutsCattle: wheelRuts.pen(15.5, -6.2, [3, 2], ['west', 1])
} as const
export type PenId = keyof typeof PENS

export const HOMESTEADS: Record<'village' | 'axeRest' | 'wheelRuts', Homestead> = {
  village: homestead([PENS.villageSheep, PENS.villageCattle], {
    structures: [
      // 水まわりと台所
      village.put('washtub', -10.6, 7.6, 2.2), village.put('oven', -5.6, 15.6, Math.PI + 0.35), village.put('clothesline', -6.5, -24.5, 0.2),
      village.put('dryrack', 9.8, -16.6, 0.2),
      // 畑と蜂
      village.put('scarecrow', -26.2, 27.6, 2.6), village.put('barrow', -14.8, 33.4, 0.7), village.put('tools', -7.4, 29.6, 0.1), village.put('skeps', 9.6, -26.6, 0.1),
      // 家畜
      village.put('coop', 17.2, 21.8, -1.9), village.put('trough', 31.8, 11.6, Math.PI / 2), village.put('manger', 39.2, 19.4, Math.PI / 2),
      village.put('trough', 12.4, 39, 0), village.put('manger', 24.6, 33, Math.PI / 2), village.put('haystack', 27.8, 24.2), village.put('dungheap', 28.6, 19.6, 0.4),
      // 仕事場と厠
      village.put('grindstone', -15.6, 7.6, 0.9), village.put('chopblock', -22.6, -14.4, 0.8), village.put('outhouse', -31, -6, 1.4),
      village.put('outhouse', 29.6, -9.6, -1.2)
    ],
    plots: [
      village.plot('barley', -25.6, 27.2, 11, 8.8), village.plot('cabbage', -7.6, 34.4, 6.2, 5.8), village.plot('turnip', 0.6, 34.4, 6.2, 5.8),
      village.plot('herb', 8.4, -21.6, 4.4, 3.4, 0.08)
    ],
    paths: [
      village.path([-9, 9.6], [-14.2, 18], [-18.4, 23], [-18.6, 31.4], [-11, 30.8], [-3, 30.6], [3.6, 30.4]), village.path([5, 12], [10, 17], [15.3, 26.4]),
      village.path([14, 2.6], [24, 4.4], [28.8, 8.4], [29.8, 14.6]), village.path([-8.4, -3.6], [-10.6, -10.6], [-8, -16.4], [-6.5, -22.6]), village.path([2.4, -18.6], [8, -18.8], [13.4, -19.4]),
      village.path([-12, 0.4], [-19, 2], [-26, 1], [-29.8, -3.6])
    ]
  }),
  axeRest: homestead([PENS.axeRestGoats], {
    structures: [
      axeRest.put('well', 5.4, -3.8, -0.7), axeRest.put('washtub', 2.4, -5.6, 0.4, SMALL_TUB), axeRest.put('kiln', 15, -9.4, -1), axeRest.put('sawbuck', -5.8, -9, 0.3),
      axeRest.put('chopblock', -1.6, -9.8, 0.4), axeRest.put('tools', -9.4, -3.2, 0.2), axeRest.put('dryrack', 6.9, 15.2, 2.9), axeRest.put('clothesline', 10.8, 11.8, 0.05),
      axeRest.put('coop', 3.8, 17.8, -1.4), axeRest.put('trough', -13.4, 15.6, Math.PI / 2), axeRest.put('outhouse', -16.4, -1.6, 1.5), axeRest.put('barrow', 16.8, -5, 2.1)
    ],
    plots: [axeRest.plot('cabbage', 10.4, 17.6, 5, 2.9), axeRest.plot('turnip', 10.4, 21.4, 5, 2.9)],
    paths: [axeRest.path([3, -0.6], [8, -1.8], [10.6, -5.6], [12.2, -7.4]), axeRest.path([-3, 5], [-3.6, 11], [-3, 16.4], [-1, 17.6]), axeRest.path([5, 6], [6.4, 13], [7, 19.6])]
  }),
  wheelRuts: homestead([PENS.wheelRutsCattle], {
    structures: [
      wheelRuts.put('washtub', -8.9, 10.2, 1.1, SMALL_TUB), wheelRuts.put('trough', -2.4, -9.4, 0.06), wheelRuts.put('manger', 18.4, -8.4, 0), wheelRuts.put('trough', 14, -8.6, 0),
      wheelRuts.put('wheels', 0.2, -3, 0.3), wheelRuts.put('grindstone', 6.4, -7.6, 0.4), wheelRuts.put('coop', 16.2, 18.4, -1.5), wheelRuts.put('clothesline', 4.6, 20.2, 0.15),
      wheelRuts.put('outhouse', -6.8, 18.2, 2.9), wheelRuts.put('dungheap', 20.6, 1.4, 1.2), wheelRuts.put('tools', -9.6, 14.8, -0.1), wheelRuts.put('oven', -8.6, -3.6, 0.9)
    ],
    plots: [wheelRuts.plot('turnip', 21.8, 13, 5.2, 3.6), wheelRuts.plot('cabbage', 21.8, 17.6, 5.2, 3.6)],
    paths: [wheelRuts.path([6, 9.4], [10.6, 12.2], [12.4, 16.6], [18.4, 15.2]), wheelRuts.path([-5, 10.6], [-6, 15.6]), wheelRuts.path([8, 1], [10, -4.8])]
  })
}
