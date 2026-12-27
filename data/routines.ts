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
  herd?: string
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

/** 集落の中心から見た位置で居場所を書くための道具。Herd は、その郡の群れの名前 */
export const stationsFrom = <Herd extends string>({ x, z }: { x: number, z: number }) => ({
  /** 場所 [dx, dz] に立ち、toward のほうを向く */
  stop: ([dx, dz]: Offset, toward: Offset, pastime: Pastime, stay: Stop['stay'], more: Pick<Stop, 'tool'> & { herd?: Herd } = {}): Stop =>
    ({ x: x + dx, z: z + dz, yaw: Math.atan2(toward[0] - dx, toward[1] - dz), pastime, stay, ...more }),
  /** 建物の正面から見た位置に立ち、建物の yaw から turn だけ回った向きを向く */
  by: ([dx, dz]: Offset, yaw: number, side: number, front: number, turn: number, pastime: Pastime, stay: Stop['stay'], more: Pick<Stop, 'tool'> & { herd?: Herd } = {}): Stop =>
    ({ ...within(x + dx, z + dz, yaw, side, front), yaw: yaw + turn, pastime, stay, ...more }),
  home: ([dx, dz]: Offset, bed: number, seat: number): Routine['home'] => ({ x: x + dx, z: z + dz, bed, seat })
})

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
  /** 接地して仕事中の住人が足場を確かめる間隔。距離 (m) と固定更新の回数 */
  standing: { middle: 16, far: 38, middleSteps: 3, farSteps: 6, stillSpeed: 0.01 },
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
