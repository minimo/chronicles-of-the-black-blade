import type { County } from '../../data/county'
import { WORLD } from '../../data/world'
import { clamp, lerp, smoothstep } from '../core/math'

interface Segment {
  line: number
  ax: number
  az: number
  bx: number
  bz: number
  /** 両端での道の高さ */
  ha: number
  hb: number
}

/** 道の点を取る間隔 (m) と、高低をならす前後の点の数 */
const STEP = 4
const SMOOTHING = 4
/** 近くの道だけを調べるための区画の大きさ (m) */
const CELL = 20
/** これより遠い道は調べない (m) */
const REACH = 14

function curve (a: number, b: number, c: number, d: number, t: number): number {
  return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t)
}

/** 人の通う道。道までの距離と、ならした後の高さを答える */
export class Roads {
  private readonly cells = new Map<number, Segment[]>()

  /** heightAt は道を通す前の地形の高さ */
  constructor (lines: County['roads'], heightAt: (x: number, z: number) => number) {
    lines.forEach((line, index) => {
      const points = this.resample(line)
      let heights = points.map(({ x, z }) => heightAt(x, z))
      // 端の高さを保ったまま、道なりの凹凸をならす
      for (let pass = 0; pass < 2; pass++) {
        heights = heights.map((_, i) => {
          const near = Math.min(SMOOTHING, i, heights.length - 1 - i)
          let sum = 0
          for (let k = -near; k <= near; k++) sum += heights[i + k]!
          return sum / (near * 2 + 1)
        })
      }
      for (let i = 1; i < points.length; i++) {
        const [a, b] = [points[i - 1]!, points[i]!]
        this.register({ line: index, ax: a.x, az: a.z, bx: b.x, bz: b.z, ha: heights[i - 1]!, hb: heights[i]! })
      }
    })
  }

  /** 最も近い道の中心までの距離 (m)。近くに無ければ Infinity */
  distanceTo (x: number, z: number): number {
    return this.nearest(x, z).reduce((best, { distance }) => Math.min(best, distance), Infinity)
  }

  /** 道のそばの地面を、道の高さへ近づける */
  level (x: number, z: number, height: number): number {
    const { width, shoulder } = WORLD.roads
    let weight = 0
    let sum = 0
    let strongest = 0
    for (const { distance, height: road } of this.nearest(x, z)) {
      const share = smoothstep(shoulder, width, distance)
      // 交わる所では、近い方の道の高さを重んじる
      weight += share * share
      sum += road * share * share
      strongest = Math.max(strongest, share)
    }
    return weight > 0 ? lerp(height, sum / weight, strongest) : height
  }

  /** 近くを通る道ごとの、最も近い点 */
  private nearest (x: number, z: number): { line: number, distance: number, height: number }[] {
    const found: { line: number, distance: number, height: number }[] = []
    for (const { line, ax, az, bx, bz, ha, hb } of this.cells.get(this.key(Math.floor(x / CELL), Math.floor(z / CELL))) ?? []) {
      const dx = bx - ax
      const dz = bz - az
      const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1)
      const distance = Math.hypot(x - ax - dx * t, z - az - dz * t)
      if (distance > REACH) continue
      const known = found.find((item) => item.line === line)
      if (!known) found.push({ line, distance, height: lerp(ha, hb, t) })
      else if (distance < known.distance) {
        known.distance = distance
        known.height = lerp(ha, hb, t)
      }
    }
    return found
  }

  private key (cx: number, cz: number): number {
    return cx * 1000 + cz
  }

  private register (segment: Segment): void {
    const { ax, az, bx, bz } = segment
    const range = (a: number, b: number) => [Math.floor((Math.min(a, b) - REACH) / CELL), Math.floor((Math.max(a, b) + REACH) / CELL)] as const
    const [x0, x1] = range(ax, bx)
    const [z0, z1] = range(az, bz)
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const list = this.cells.get(this.key(cx, cz))
        if (list) list.push(segment)
        else this.cells.set(this.key(cx, cz), [segment])
      }
    }
  }

  private resample (line: readonly (readonly [number, number])[]): { x: number, z: number }[] {
    const points = [{ x: line[0]![0], z: line[0]![1] }]
    for (let i = 1; i < line.length; i++) {
      const at = (k: number) => line[clamp(k, 0, line.length - 1)]!
      const [a, b, c, d] = [at(i - 2), at(i - 1), at(i), at(i + 1)]
      const count = Math.max(1, Math.round(Math.hypot(c[0] - b[0], c[1] - b[1]) / STEP))
      for (let k = 1; k <= count; k++) {
        points.push({ x: curve(a[0], b[0], c[0], d[0], k / count), z: curve(a[1], b[1], c[1], d[1], k / count) })
      }
    }
    return points
  }
}
