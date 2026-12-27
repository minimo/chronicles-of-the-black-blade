import { CLIMB } from '../../data/player'
import { clamp, lerp, localToWorld, smoothstep } from '../core/math'
import type { Vec3, Vec3Tuple } from '../types'

/**
 * 登れる梯子。長さと高さは、一番下の横木の中央 (foot) から測る。
 * 向きは登る人から見た物で、+Z が奥、+X が左
 */
export interface Ladder {
  foot: Vec3
  yaw: number
  /** 横木の上下の間隔 (m) と本数 */
  spacing: number
  rungs: number
  /** 1m 登るごとに奥へ寄る長さ (m) */
  lean: number
  /** 中央から縦木までの幅と、縦木の上端の高さ (m) */
  grip: number
  top: number
  /** 手前の地面の高さ (m) */
  ground: number
  /** 登り切って立つ所の、高さと奥行き (m) */
  landing: { height: number, depth: number }
}

/**
 * 梯子の上での進み具合。0 で手前の地面、1 で一番下の横木に両足を掛けた所、そこから横木1本ごとに 1 増え、
 * 最後の1つで上の床に立つ
 */
export interface LadderPose {
  ladder: Ladder
  station: number
}

/** 手か足の位置と、そこへ合わせる割合。足は指の付け根の下、手は握りの中心で、梯子から見た座標 */
export interface Hold {
  point: Vec3Tuple
  weight: number
}

export interface Holds {
  /** どちらも左、右の順 */
  feet: [Hold, Hold]
  hands: [Hold, Hold]
}

/** 手か足が次の位置へ移る間。from と to は、進み具合の1目盛りの中での割合 */
interface Reach {
  from: number
  to: number
  goal: Vec3Tuple
}

const LEFT = 0
const RIGHT = 1

/** 足を掛ける一番下の横木。地面に埋まっている物は飛ばす */
const lowestRung = ({ ground, spacing }: Ladder): number => Math.max(0, Math.ceil((ground + CLIMB.minStep) / spacing))

/** 上の床に立ったときの進み具合。その1つ手前で、上の足が一番上の横木に掛かる */
export const topStation = (ladder: Ladder): number => ladder.rungs - lowestRung(ladder)

/** 横木の上の、足の裏が触れる高さ */
const treadOf = ({ spacing }: Ladder, rung: number): number => rung * spacing + CLIMB.tread

/** 横木に両足を掛けているときの体の位置。下の足の横木の高さに合わせる */
function hang (ladder: Ladder, rung: number): Vec3Tuple {
  const height = treadOf(ladder, rung)
  return [0, height, ladder.lean * height - CLIMB.standoff]
}

const mix = (a: Vec3Tuple, b: Vec3Tuple, vertical: number, horizontal = vertical): Vec3Tuple =>
  [lerp(a[0], b[0], horizontal), lerp(a[1], b[1], vertical), lerp(a[2], b[2], horizontal)]

/** 体の足元の位置。梯子から見た座標 */
export function climberAt (ladder: Ladder, station: number): Vec3Tuple {
  const last = topStation(ladder)
  const lowest = lowestRung(ladder)
  const { mount, land, pulse } = CLIMB.body
  if (station <= 1) {
    const ground: Vec3Tuple = [0, ladder.ground, -CLIMB.approach]
    return mix(ground, hang(ladder, lowest), smoothstep(mount.from, mount.to, station))
  }
  if (station >= last - 1) {
    const { height, depth } = ladder.landing
    const t = station - (last - 1)
    return mix(hang(ladder, lowest + last - 2), [0, height, depth], smoothstep(land.rise.from, land.rise.to, t), smoothstep(land.enter.from, land.enter.to, t))
  }
  // 体を引き上げる間は速く、手足を掛け替え終える所で少し緩める
  const step = Math.floor(station)
  const t = station - step
  return hang(ladder, lowest + step - 1 + lerp(t, smoothstep(0, 1, t), pulse))
}

/** 体の足元の、ワールド座標での位置 */
export const climberPosition = (ladder: Ladder, station: number): Vec3 => localToWorld(climberAt(ladder, station), ladder.foot, ladder.yaw)

/** 途中の位置を順にたどる。hop は、移る間に手前と上へ避ける長さ */
function travel (start: Vec3Tuple, moves: readonly Reach[], t: number, hop: { back: number, lift: number }): Vec3Tuple {
  let point = start
  for (const { from, to, goal } of moves) {
    if (t <= from) break
    const ratio = clamp((t - from) / (to - from), 0, 1)
    const arc = Math.sin(ratio * Math.PI)
    point = mix(point, goal, smoothstep(0, 1, ratio))
    point = [point[0], point[1] + hop.lift * arc, point[2] - hop.back * arc]
  }
  return point
}

/** 手足を掛ける位置。左足は偶数の横木、右足は奇数の横木に掛け、足と反対側の手を一緒に動かす */
export function holdsAt (ladder: Ladder, station: number): Holds {
  const { stance, ball, swing, hop, reach, gripRoom } = CLIMB
  const last = topStation(ladder)
  const lowest = lowestRung(ladder)
  const across = (side: number, width: number) => side === LEFT ? width : -width
  const tread = (side: number, rung: number): Vec3Tuple => [across(side, stance), treadOf(ladder, rung), ladder.lean * rung * ladder.spacing]
  const rail = (side: number, rung: number): Vec3Tuple => {
    const height = Math.min(rung * ladder.spacing + reach, ladder.top - gripRoom)
    return [across(side, ladder.grip), height, ladder.lean * height]
  }
  /** 下の横木が rung のとき、その側の足 (手は反対側) が掛かっている横木 */
  const rungOf = (side: number, rung: number) => (rung + side) % 2 === 0 ? rung : rung + 1
  const held = (side: number, weight: number, point: Vec3Tuple): Hold => ({ point, weight })
  const both = (make: (side: number) => Hold): [Hold, Hold] => [make(LEFT), make(RIGHT)]

  if (station <= 1) {
    const { feet, hands } = CLIMB.mount
    return {
      feet: both((side) => {
        const goal = rungOf(side, lowest)
        const window = goal === lowest ? feet.first : feet.second
        const start: Vec3Tuple = [across(side, stance), ladder.ground, ball - CLIMB.approach]
        return held(side, smoothstep(0, feet.settle, station), travel(start, [{ ...window, goal: tread(side, goal) }], station, hop.foot))
      }),
      hands: both((side) => {
        const { from, to } = side === LEFT ? hands.first : hands.second
        return held(side, smoothstep(from, to, station), rail(side, rungOf(1 - side, lowest)))
      })
    }
  }
  if (station >= last - 1) {
    const { feet, hands, edge } = CLIMB.land
    const { height, depth } = ladder.landing
    const rung = lowest + last - 2
    const t = station - (last - 1)
    return {
      feet: both((side) => {
        const start = rungOf(side, rung)
        const floor = (at: number): Vec3Tuple => [across(side, stance), height, at]
        const goal = floor(depth + ball)
        // 下の足は、床の縁へ踏み出してから、もう一方の足にそろえる
        const moves = start === rung
          ? [{ ...feet.first, goal: floor(ladder.lean * height + edge) }, { ...feet.third, goal }]
          : [{ ...feet.second, goal }]
        return held(side, 1 - smoothstep(1 - feet.settle, 1, t), travel(tread(side, start), moves, t, hop.landing))
      }),
      hands: both((side) => {
        const { from, to } = side === LEFT ? hands.first : hands.second
        return held(side, 1 - smoothstep(from, to, t), rail(side, rungOf(1 - side, rung)))
      })
    }
  }
  const step = Math.floor(station)
  const rung = lowest + step - 1
  const t = station - step
  return {
    feet: both((side) => {
      const start = rungOf(side, rung)
      const moves = start === rung ? [{ ...swing.foot, goal: tread(side, rung + 2) }] : []
      return held(side, 1, travel(tread(side, start), moves, t, hop.foot))
    }),
    hands: both((side) => {
      const start = rungOf(1 - side, rung)
      const moves = start === rung ? [{ ...swing.hand, goal: rail(side, rung + 2) }] : []
      return held(side, 1, travel(rail(side, start), moves, t, hop.hand))
    })
  }
}

/** 進み具合を1つ変えるのにかける時間 (秒)。乗り移る所は、横木1本よりも長い */
export function stationTime (ladder: Ladder, station: number, direction: number): number {
  const segment = direction > 0 ? Math.floor(station) : Math.ceil(station) - 1
  if (segment <= 0) return CLIMB.time.mount
  if (segment >= topStation(ladder) - 1) return CLIMB.time.land
  return direction > 0 ? CLIMB.time.up : CLIMB.time.down
}
