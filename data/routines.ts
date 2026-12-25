import { SMALL_TUB } from './homesteads'
import type { HerdId } from './livestock'
import type { PersonId } from './people'
import { SITES } from './world'

/**
 * 立ち止まっている間の過ごし方。
 * work (槌打ち) は鍛冶屋の体だけが持つ。sit と chat は腰掛け、sleep は寝台の上で使う
 */
export type Pastime = 'idle' | 'work' | 'wait' | 'till' | 'chop' | 'draw' | 'scatter' | 'tend' | 'pick' | 'scrub' | 'pour' | 'lean' | 'sit' | 'chat' | 'sleep'
/** 手に持つ物。hammer は鍛冶屋の体に作り付けで、持たない間は隠す */
export type Tool = 'hammer' | 'hoe' | 'axe' | 'pail' | 'basket' | 'hay'

export interface Stop {
  x: number
  z: number
  yaw: number
  pastime: Pastime
  /** とどまる時間の範囲 (秒) */
  stay: readonly [number, number]
  /** ここへ向かう間と、ここにいる間に持つ物 */
  tool?: Tool
  /** 着いたときに餌や水で呼び寄せる群れ */
  herd?: HerdId
}

export interface Routine {
  /** 住む家の場所と、使う寝台と腰掛けの番号。並びは data/structureParts.json の順 */
  home: { x: number, z: number, bed: number, seat: number }
  /** 起きて家を出る、家へ帰る、床に就く時刻 */
  hours: { rise: number, home: number, bed: number }
  /** 日のあるうちに順に巡る場所。間の道は自分で見つける */
  stops: readonly Stop[]
}

type Offset = readonly [number, number]

/** 建物から見た位置を、世界の座標に直す */
const within = (x: number, z: number, yaw: number, side: number, front: number) => ({
  x: x + Math.cos(yaw) * side + Math.sin(yaw) * front, z: z - Math.sin(yaw) * side + Math.cos(yaw) * front, yaw
})

/** 集落の中心から見た位置で書くための道具 */
const from = ({ x, z }: { x: number, z: number }) => ({
  /** 場所 [dx, dz] に立ち、toward のほうを向く */
  stop: ([dx, dz]: Offset, toward: Offset, pastime: Pastime, stay: Stop['stay'], more: Pick<Stop, 'tool' | 'herd'> = {}): Stop =>
    ({ x: x + dx, z: z + dz, yaw: Math.atan2(toward[0] - dx, toward[1] - dz), pastime, stay, ...more }),
  /** 建物の正面から見た位置に立ち、建物の yaw から turn だけ回った向きを向く */
  by: ([dx, dz]: Offset, yaw: number, side: number, front: number, turn: number, pastime: Pastime, stay: Stop['stay'], more: Pick<Stop, 'tool' | 'herd'> = {}): Stop =>
    ({ ...within(x + dx, z + dz, yaw, side, front), yaw: yaw + turn, pastime, stay, ...more }),
  home: ([dx, dz]: Offset, bed: number, seat: number): Routine['home'] => ({ x: x + dx, z: z + dz, bed, seat })
})

const BACK = Math.PI
/** 井戸の縁と、洗い桶の前に立つ、中心からの距離 (m) */
const RIM = 1.44
const TUB = 0.86

const village = from(SITES.village)
const STALL = { at: [9, -8], yaw: Math.atan2(-9, 8) + 0.2 } as const
const SMITHY = { at: [-21, 12], yaw: Math.atan2(21, -12) + 0.15 } as const
const VILLAGE_WELL = { at: [-8, 5], yaw: 0.6 } as const
const drawInVillage = village.by(VILLAGE_WELL.at, VILLAGE_WELL.yaw, 0, RIM, BACK, 'draw', [11, 15], { tool: 'pail' })
const washing = (pastime: 'scrub' | 'pour', stay: Stop['stay'], more?: Pick<Stop, 'tool'>) => village.by([-10.6, 7.6], 2.2, 0.05, TUB, BACK, pastime, stay, more)

const axeRest = from(SITES.axeRest)
const KILN = { at: [15, -9.4], yaw: -1 } as const
const drawInAxeRest = axeRest.by([5.4, -3.8], -0.7, 0, RIM, BACK, 'draw', [11, 15], { tool: 'pail' })

const wheelRuts = from(SITES.wheelRuts)
/** 荷宿の位置と向きは data/world.ts の house_b と合わせる */
const INN = { at: [0.5, 13], yaw: Math.PI + 0.06 } as const
const WHEEL_WELL = { at: [-6.4, 8.4], yaw: 0.5 } as const

/** 住人の1日。畑と家畜の位置は data/homesteads.ts、家と井戸は data/world.ts と合わせる */
export const ROUTINES: Record<PersonId, Routine> = {

  // ---- 灯守の村 ----

  merchant: {
    home: village.home([20, -9], 0, 0), hours: { rise: 6.7, home: 18.3, bed: 22.4 },
    stops: [
      village.by(STALL.at, STALL.yaw, 0.1, -0.35, 0, 'wait', [11, 19]), village.by(STALL.at, STALL.yaw, 0.1, -0.35, 0, 'idle', [7, 12])
    ]
  },
  smith: {
    home: village.home([-13, -20], 0, 0), hours: { rise: 6.2, home: 18.1, bed: 21.8 },
    stops: [
      village.by(SMITHY.at, SMITHY.yaw, 0.62, -0.66, 0, 'work', [16, 26], { tool: 'hammer' }), village.by(SMITHY.at, SMITHY.yaw, 0.62, -0.66, 0, 'idle', [5, 9], { tool: 'hammer' })
    ]
  },
  // 門と女神に灯を入れてから、最後に家へ帰る
  keeper: {
    home: village.home([16, -22], 0, 1), hours: { rise: 5.4, home: 19.6, bed: 23.2 },
    stops: [
      { ...village.stop([2.6, -3.4], [2.6, -5], 'idle', [14, 24]), yaw: Math.PI - 0.3 },
      village.stop([6.6, -13.2], [8, -14.2], 'idle', [6, 10]), village.stop([-0.4, -6.4], [-0.4, -8], 'idle', [8, 14])
    ]
  },
  herbalist: {
    home: village.home([-12, 25], 0, 1), hours: { rise: 6, home: 18, bed: 21.6 },
    stops: [
      village.stop([-1.9, 9.4], [-2.2, 11], 'idle', [7, 11]), village.stop([2.8, 4.2], [4, 5], 'idle', [6, 10]),
      village.stop([8.2, -19.3], [8.4, -21.6], 'tend', [16, 24], { tool: 'basket' }),
      village.stop([5.6, -21.6], [8, -21.4], 'pick', [14, 20], { tool: 'basket' }),
      village.stop([9.5, -15.3], [9.8, -16.6], 'idle', [8, 13], { tool: 'basket' })
    ]
  },
  farmer: {
    home: village.home([-21, -6], 0, 0), hours: { rise: 5.6, home: 18.2, bed: 21.2 },
    stops: [
      village.stop([-1.5, 31.1], [-1.4, 34], 'till', [20, 30], { tool: 'hoe' }), village.stop([2.6, 31.1], [2.5, 34], 'till', [18, 26], { tool: 'hoe' }),
      village.stop([-4, 33.4], [-7, 33.6], 'till', [16, 24], { tool: 'hoe' }), village.stop([-19.3, 27.6], [-25, 27.2], 'idle', [8, 13], { tool: 'hoe' }),
      village.stop([-7.6, 28.5], [-7.4, 29.6], 'idle', [5, 8])
    ]
  },
  gardener: {
    home: village.home([-21, -6], 1, 1), hours: { rise: 5.8, home: 17.8, bed: 21.2 },
    stops: [
      village.stop([-9.4, 31], [-9.3, 34], 'pour', [9, 13], { tool: 'pail' }), drawInVillage,
      village.stop([0.6, 31], [0.6, 34], 'pour', [9, 13], { tool: 'pail' }),
      village.stop([-6, 37.9], [-6, 35], 'pick', [15, 22], { tool: 'basket' }), village.stop([-9, 37.9], [-9, 35], 'tend', [16, 24], { tool: 'basket' }),
      drawInVillage
    ]
  },
  shepherd: {
    home: village.home([5, 24], 0, 0), hours: { rise: 5.7, home: 18.4, bed: 21.4 },
    stops: [
      village.stop([21.2, 26.5], [21.2, 30], 'lean', [14, 22]), village.stop([26, 25.2], [27.8, 24.2], 'pick', [4, 6]),
      village.stop([23.5, 33], [24.6, 33], 'pick', [7, 10], { tool: 'hay', herd: 'villageSheep' }),
      village.stop([18.4, 30.4], [18.4, 33], 'idle', [9, 14])
    ]
  },
  cowherd: {
    home: village.home([5, 24], 1, 1), hours: { rise: 5.5, home: 18, bed: 21.4 },
    stops: [
      village.stop([32.7, 11.9], [31.8, 11.9], 'pour', [8, 12], { tool: 'pail', herd: 'villageCattle' }), village.stop([33.4, 16.8], [36, 17], 'idle', [8, 12]),
      village.stop([27.7, 22], [27.8, 24.2], 'pick', [4, 6]), village.stop([38.1, 19.4], [39.2, 19.4], 'pick', [7, 10], { tool: 'hay', herd: 'villageCattle' }),
      village.stop([30.2, 17.2], [34, 17.2], 'lean', [14, 20]), drawInVillage
    ]
  },
  washer: {
    home: village.home([20, -9], 1, 1), hours: { rise: 6.1, home: 17.9, bed: 21.9 },
    stops: [
      washing('scrub', [18, 26]), village.stop([-6.3, -23.4], [-6.4, -24.5], 'pick', [12, 18], { tool: 'basket' }),
      village.stop([11.3, 16.4], [11.4, 19.4], 'scatter', [10, 15], { tool: 'basket', herd: 'villageHens' }), drawInVillage,
      washing('pour', [5, 8], { tool: 'pail' })
    ]
  },
  baker: {
    home: village.home([-13, -20], 1, 1), hours: { rise: 5.2, home: 18.2, bed: 20.9 },
    stops: [
      village.by([-5.6, 15.6], Math.PI + 0.35, 0, 1.95, BACK, 'wait', [10, 16]), village.stop([-21.97, -13.77], [-22.6, -14.4], 'chop', [18, 28], { tool: 'axe' }),
      village.stop([-24.9, -9.3], [-26, -10.5], 'pick', [6, 9]), village.by([-5.6, 15.6], Math.PI + 0.35, 0.5, 1.9, BACK, 'idle', [8, 12])
    ]
  },

  // ---- 斧置きの集落 ----

  woodcutter: {
    home: axeRest.home([-10.5, 3], 0, 0), hours: { rise: 5.9, home: 18.2, bed: 21.6 },
    stops: [
      { ...axeRest.stop([-3.4, -4.4], [-3, -6], 'wait', [12, 18]), yaw: Math.PI + 0.35 },
      axeRest.stop([-0.98, -9.17], [-1.6, -9.8], 'chop', [20, 30], { tool: 'axe' }),
      { ...axeRest.stop([-1.7, -2.1], [0, 0], 'idle', [9, 15]), yaw: 0.68 }
    ]
  },
  charcoalBurner: {
    home: axeRest.home([0.5, 11.5], 0, 1), hours: { rise: 6.3, home: 18.6, bed: 22.3 },
    stops: [
      axeRest.stop([3.3, 3], [1.5, 1.4], 'idle', [10, 16]), axeRest.by(KILN.at, KILN.yaw, -0.3, 3.4, BACK, 'idle', [14, 22]),
      axeRest.stop([10.3, -2.9], [11.6, -2.6], 'pick', [6, 9]), axeRest.stop([6.8, -2.2], [5.4, -3.8], 'idle', [6, 10])
    ]
  },
  sawyer: {
    home: axeRest.home([11, 3.5], 0, 0), hours: { rise: 6, home: 18, bed: 21.9 },
    stops: [
      axeRest.stop([7.3, 21.4], [10, 21.4], 'till', [20, 30], { tool: 'hoe' }), axeRest.stop([10.4, 23.4], [10.4, 21], 'till', [16, 24], { tool: 'hoe' }),
      axeRest.stop([-5.6, -7.8], [-5.8, -9], 'tend', [14, 20]), drawInAxeRest,
      axeRest.stop([7.3, 17.4], [10, 17.6], 'pour', [9, 13], { tool: 'pail' })
    ]
  },
  goatherd: {
    home: axeRest.home([-10.5, 3], 1, 1), hours: { rise: 5.6, home: 17.9, bed: 21.2 },
    stops: [
      axeRest.stop([-0.5, 15.7], [-0.6, 18.4], 'scatter', [10, 15], { tool: 'basket', herd: 'axeRestHens' }),
      axeRest.stop([-4.3, 16.6], [-8, 16.4], 'lean', [14, 22]), drawInAxeRest,
      axeRest.stop([-12.4, 15.6], [-13.4, 15.6], 'pour', [8, 12], { tool: 'pail', herd: 'axeRestGoats' }), axeRest.by([2.4, -5.6], 0.4, 0.05, TUB * SMALL_TUB, BACK, 'scrub', [16, 24])
    ]
  },

  // ---- 轍の集落 ----

  wheelwright: {
    home: wheelRuts.home([-13, 3], 0, 0), hours: { rise: 6.1, home: 18.3, bed: 22 },
    stops: [
      { ...wheelRuts.stop([3.64, -3.27], [3.4, -4.6], 'work', [14, 24], { tool: 'hammer' }), yaw: Math.PI + 0.18 },
      { ...wheelRuts.stop([3.64, -3.27], [3.4, -4.6], 'idle', [6, 11], { tool: 'hammer' }), yaw: Math.PI + 0.18 }
    ]
  },
  innkeeper: {
    home: wheelRuts.home(INN.at, 0, 0), hours: { rise: 5.7, home: 18.8, bed: 22.8 },
    stops: [
      { ...wheelRuts.stop([1, 8.2], [1, 6], 'idle', [12, 20]), yaw: Math.PI }, { ...wheelRuts.stop([-1.1, 5.2], [-2, 6], 'idle', [8, 14]), yaw: -0.55 },
      wheelRuts.by([-8.6, -3.6], 0.9, 0, 1.95, BACK, 'wait', [10, 16]),
      // 荷宿に入って、炉の火を見る
      wheelRuts.by(INN.at, INN.yaw, -2.2, -1.05, BACK, 'idle', [14, 24])
    ]
  },
  maid: {
    home: wheelRuts.home(INN.at, 1, 1), hours: { rise: 5.6, home: 18.1, bed: 21.7 },
    stops: [
      wheelRuts.by(WHEEL_WELL.at, WHEEL_WELL.yaw, 0, RIM, BACK, 'draw', [11, 15], { tool: 'pail' }), wheelRuts.stop([18.6, 13], [22, 13], 'pour', [9, 13], { tool: 'pail' }),
      wheelRuts.stop([18.6, 17.6], [22, 17.6], 'tend', [16, 24], { tool: 'basket' }),
      wheelRuts.stop([12.2, 15.6], [12.2, 18], 'scatter', [10, 15], { tool: 'basket', herd: 'wheelRutsHens' }), wheelRuts.by([-8.9, 10.2], 1.1, 0.05, TUB * SMALL_TUB, BACK, 'scrub', [16, 24])
    ]
  },
  drover: {
    home: wheelRuts.home(INN.at, 2, 2), hours: { rise: 6.4, home: 18.4, bed: 22.1 },
    stops: [
      wheelRuts.stop([6, 1.7], [7.6, 0.2], 'wait', [10, 16]), wheelRuts.stop([13, 12.2], [14.6, 13.4], 'pick', [4, 6]),
      wheelRuts.stop([18.4, -7.3], [18.4, -8.4], 'pick', [7, 10], { tool: 'hay', herd: 'wheelRutsCattle' }),
      wheelRuts.stop([10.2, -7.6], [13, -7.6], 'lean', [14, 22]), wheelRuts.by(WHEEL_WELL.at, WHEEL_WELL.yaw, 0, -RIM, 0, 'draw', [11, 15], { tool: 'pail' }),
      wheelRuts.stop([13.6, -7.5], [13.6, -8.6], 'pour', [8, 12], { tool: 'pail', herd: 'wheelRutsCattle' })
    ]
  }
}

export const VILLAGER = {
  radius: 0.32,
  height: 1.7,
  /** 歩く速さ (m/s)。歩きの演技の速さに近い値にする */
  walkSpeed: 1.25,
  acceleration: 4,
  turnRate: 3.2,
  /** 主人公がこの距離まで近づくと、歩みを止める (m) */
  yieldDistance: 1.9,
  /** 顔を向ける距離 (m) */
  lookDistance: 5.5,
  /** 着いたとみなす距離 (m)。手元が桶や薪割り台に合うよう、決めた位置まで歩く。blocked は、そこまで行けないときに着いたことにする距離 */
  arrive: { distance: 0.04, blocked: 0.4 },
  /** 住む家とみなす、部屋の中央までの距離と、寝台や腰掛けの脇の立ち位置を探す距離 (m) */
  home: { within: 2, beside: 2.4 },
  /** 曲がり角を過ぎたとみなす距離 (m) */
  passDistance: 0.3,
  /** 行き先に先客がいるとき、待つ距離 (m) と、あきらめて次へ回るまでの時間 (秒) */
  queue: { distance: 2.1, near: 0.75, patience: 18 },
  /** すれ違う相手を右へよける、距離 (m) と角度 (rad) */
  sidestep: { distance: 1.5, angle: 0.5 },
  /** 進めなくなったとみなす、時間 (秒) と距離 (m)。tries 回続けて道を探し直しても駄目なら、行き先へ置く */
  stuck: { after: 2.5, distance: 0.3, tries: 5 },
  /** 話し終えてから、その場に残る時間 (秒) */
  lingering: 3,
  /** 食卓を囲む間に、話す時間と黙る時間の範囲 (秒)。company は話し相手とみなす距離 (m) */
  supper: { spell: [5, 14], company: 2.6 },
  activeDistance: 95,
  impulseDamping: 8
} as const

/** 住人が歩ける所の調べ方 */
export const WALKING = {
  /** 地面を分ける升目の大きさ (m) */
  cell: 0.25,
  /** 体の半径に、物から空ける余裕を足した値と、体の高さ (m) */
  radius: 0.38,
  height: 1.7,
  /** これより低い物は、またいで越える (m) */
  foot: 0.34,
  /** これより高い段の縁は、つまずきやすいため、ほかに道があれば避ける (m) */
  kerb: 0.16,
  /** 隣の升目との高さの差の上限 (m) */
  step: 0.27,
  /** 地形からこの高さまでにある床や段に乗れる (m) */
  reachAbove: 1.3,
  /** 畑の中や、段の縁を歩く手間の倍率 */
  detourCost: 5,
  eagerness: 1.25,
  /** 立てない所を指されたとき、近くの立てる所を探す範囲 (m) */
  snap: 1.4,
  /** 1回に調べる升目の上限 */
  limit: 60000,
  /** まっすぐ歩く区間の長さの上限 (m) */
  leg: 9,
  /** 1コマに調べる升目の数。道を探している全員で分け合う */
  budget: 260
} as const
