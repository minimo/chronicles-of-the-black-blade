import { depthInside, type Area } from '../../data/homesteads'
import { WALKING } from '../../data/routines'
import type { PhysicsWorld } from '../systems/PhysicsWorld'

export interface Spot2 {
  x: number
  z: number
}

const { cell, radius, height, foot, kerb, step, reachAbove, detourCost, eagerness, snap, limit, leg } = WALKING
/** 升目の番号を1つの整数にまとめる幅。世界の端から端までを覆う */
const SPAN = 8192
const HALF = SPAN / 2
const NEIGHBOURS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const

const keyOf = (ix: number, iz: number) => (ix + HALF) * SPAN + iz + HALF
const columnOf = (key: number) => Math.floor(key / SPAN) - HALF
const rowOf = (key: number) => (key % SPAN) - HALF
const indexOf = (value: number) => Math.round(value / cell)

/** 小さい順に取り出す待ち行列 */
class Queue {
  private readonly keys: number[] = []
  private readonly costs: number[] = []

  get size (): number {
    return this.keys.length
  }

  push (key: number, cost: number): void {
    const { keys, costs } = this
    let i = keys.length
    while (i > 0) {
      const parent = (i - 1) >> 1
      if (costs[parent]! <= cost) break
      keys[i] = keys[parent]!
      costs[i] = costs[parent]!
      i = parent
    }
    keys[i] = key
    costs[i] = cost
  }

  pop (): number {
    const { keys, costs } = this
    const first = keys[0]!
    const key = keys.pop()!
    const cost = costs.pop()!
    const { length } = keys
    if (length === 0) return first
    let i = 0
    while (true) {
      let child = i * 2 + 1
      if (child >= length) break
      if (child + 1 < length && costs[child + 1]! < costs[child]!) child++
      if (costs[child]! >= cost) break
      keys[i] = keys[child]!
      costs[i] = costs[child]!
      i = child
    }
    keys[i] = key
    costs[i] = cost
    return first
  }
}

/** 1回分の道探し。何コマかに分けて進める */
export class PathSearch {
  /** 見つかった道。曲がり角と行き先を順に並べる。探している間と、見つからなかったときは null */
  path: Spot2[] | null = null
  done = false
  private readonly queue = new Queue()
  private readonly costs = new Map<number, number>()
  private readonly parents = new Map<number, number>()
  private readonly closed = new Set<number>()
  private readonly goal: number | null

  constructor (private readonly finder: PathFinder, from: Spot2, private readonly to: Spot2) {
    const start = finder.nearest(from)
    this.goal = finder.nearest(to)
    if (start === null || this.goal === null) {
      this.done = true
      return
    }
    this.costs.set(start, 0)
    this.queue.push(start, 0)
  }

  /** もう使わない道探しを打ち切る */
  cancel (): void {
    this.done = true
  }

  /** count 個の升目まで調べ、調べた数を返す */
  advance (count: number): number {
    const { queue, closed, costs, parents, finder, goal } = this
    let used = 0
    for (; used < count && !this.done; used++) {
      if (queue.size === 0 || closed.size > limit) {
        this.done = true
        break
      }
      const key = queue.pop()
      if (closed.has(key)) continue
      closed.add(key)
      if (key === goal) {
        this.path = this.trace(key)
        this.done = true
        break
      }
      const [ix, iz] = [columnOf(key), rowOf(key)]
      const base = costs.get(key)!
      const level = finder.levelAt(ix, iz)!
      for (const [dx, dz] of NEIGHBOURS) {
        const next = keyOf(ix + dx, iz + dz)
        if (closed.has(next)) continue
        const there = finder.levelAt(ix + dx, iz + dz)
        if (there === null || Math.abs(there - level) > step) continue
        const cost = base + (dx !== 0 && dz !== 0 ? Math.SQRT2 : 1) * finder.weightAt(ix + dx, iz + dz)
        if (cost >= (costs.get(next) ?? Infinity)) continue
        costs.set(next, cost)
        parents.set(next, key)
        queue.push(next, cost + this.remaining(ix + dx, iz + dz))
      }
    }
    return used
  }

  /** 行き先までの見積もり。少し大きめに取り、行き先へ向かう升目から先に調べる */
  private remaining (ix: number, iz: number): number {
    const dx = Math.abs(columnOf(this.goal!) - ix)
    const dz = Math.abs(rowOf(this.goal!) - iz)
    return (Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz)) * eagerness
  }

  /** 升目の列から、まっすぐ歩ける所の途中の点を省く */
  private trace (last: number): Spot2[] {
    const keys = [last]
    for (let key = this.parents.get(last); key !== undefined; key = this.parents.get(key)) keys.push(key)
    const points = keys.reverse().map((key) => ({ x: columnOf(key) * cell, z: rowOf(key) * cell }))
    const path: Spot2[] = []
    let at = 0
    while (at < points.length - 1) {
      let next = at + 1
      for (let far = next + 1; far < points.length; far++) {
        if (Math.hypot(points[far]!.x - points[at]!.x, points[far]!.z - points[at]!.z) > leg || !this.finder.isStraight(points[at]!, points[far]!)) break
        next = far
      }
      path.push(points[next]!)
      at = next
    }
    // 最後だけは、升目ではなく行き先そのものへ歩く
    path.pop()
    return [...path, { x: this.to.x, z: this.to.z }]
  }
}

/**
 * 集落の住人の道を探す。地面を升目に分け、当たり判定を実際に調べて、立てる所だけをつなぐ。
 * 調べた升目は覚えておくため、2回目からは速い。戸は人が近づけば開くため、ふさがっているとはみなさない
 */
export class PathFinder {
  /** 升目ごとの足元の高さ。立てない所は null */
  private readonly levels = new Map<number, number | null>()
  /** 立てるが、脇に段のある升目 */
  private readonly kerbs = new Set<number>()
  /** 順番を待つ道探し。先頭から1つずつ片付ける */
  private waiting: PathSearch[] = []

  /** avoided は、通れるが、できれば踏み込まない畑 */
  constructor (
    private readonly physics: PhysicsWorld, private readonly heightAt: (x: number, z: number) => number, private readonly avoided: readonly Area[]
  ) {}

  /** 道探しを頼む。結果は、何コマか後に done になってから読む */
  search (from: Spot2, to: Spot2): PathSearch {
    const search = new PathSearch(this, from, to)
    this.waiting.push(search)
    return search
  }

  /** 頼まれた道探しを、1コマ分だけ進める。大勢が一度に動き出しても、1コマの手間は変わらない */
  update (): void {
    let left: number = WALKING.budget
    while (left > 0 && this.waiting.length > 0) {
      const [search] = this.waiting
      left -= search!.advance(left)
      if (search!.done) this.waiting.shift()
    }
  }

  /** 足元の高さ。床や段の上も含む */
  floorAt (x: number, z: number): number {
    return this.physics.floorHeight(x, z, this.heightAt(x, z) + reachAbove) ?? this.heightAt(x, z)
  }

  levelAt (ix: number, iz: number): number | null {
    const key = keyOf(ix, iz)
    const known = this.levels.get(key)
    if (known !== undefined) return known
    const [x, z] = [ix * cell, iz * cell]
    const y = this.floorAt(x, z)
    const level = this.physics.isRoomFor({ x, y: y + foot, z }, radius, height - foot) ? y : null
    this.levels.set(key, level)
    if (level !== null && !this.physics.isRoomFor({ x, y: y + kerb, z }, radius, foot - kerb)) this.kerbs.add(key)
    return level
  }

  /** 歩く手間の倍率。levelAt で調べた升目に使う */
  weightAt (ix: number, iz: number): number {
    if (this.kerbs.has(keyOf(ix, iz))) return detourCost
    return this.avoided.some((area) => depthInside(area, ix * cell, iz * cell) > 0) ? detourCost : 1
  }

  /** 立てる所のうち、最も近い升目。within (m) より遠ければ null。accept を渡すと、条件に合う所だけから選ぶ */
  nearest ({ x, z }: Spot2, within: number = snap, accept?: (spot: { x: number, y: number, z: number }) => boolean): number | null {
    const [cx, cz] = [indexOf(x), indexOf(z)]
    const reach = Math.ceil(within / cell)
    let best: number | null = null
    let shortest = within
    for (let ix = cx - reach; ix <= cx + reach; ix++) {
      for (let iz = cz - reach; iz <= cz + reach; iz++) {
        const away = Math.hypot(ix * cell - x, iz * cell - z)
        if (away >= shortest) continue
        const level = this.levelAt(ix, iz)
        if (level === null || accept?.({ x: ix * cell, y: level, z: iz * cell }) === false) continue
        shortest = away
        best = keyOf(ix, iz)
      }
    }
    return best
  }

  spotOf (key: number): { x: number, y: number, z: number } {
    const [ix, iz] = [columnOf(key), rowOf(key)]
    return { x: ix * cell, y: this.levelAt(ix, iz)!, z: iz * cell }
  }

  /** 2点の間を、よけずにまっすぐ歩けるか */
  isStraight (a: Spot2, b: Spot2): boolean {
    const length = Math.hypot(b.x - a.x, b.z - a.z)
    const count = Math.ceil(length / (cell * 0.8))
    let before = this.levelAt(indexOf(a.x), indexOf(a.z))
    const free = this.weightAt(indexOf(a.x), indexOf(a.z)) > 1
    for (let i = 1; i <= count; i++) {
      const [ix, iz] = [indexOf(a.x + ((b.x - a.x) * i) / count), indexOf(a.z + ((b.z - a.z) * i) / count)]
      const level = this.levelAt(ix, iz)
      if (level === null || before === null || Math.abs(level - before) > step) return false
      if (!free && this.weightAt(ix, iz) > 1) return false
      before = level
    }
    return true
  }
}
