import { Vector3 } from 'three'
import { clamp, lerp } from '../core/math'

/** 布の下にある、太さを持つ線分 */
export interface Limb {
  from: Vector3
  to: Vector3
  radius: number
}

/** 布を掛ける範囲。x は ±half、z は head から foot まで */
export interface Spread {
  half: number
  head: number
  foot: number
}

export interface Cloth {
  step: number
  /** 下に何もない所での高さ */
  surface: number
  /** 垂れ下がる強さ (1/m) */
  sag: number
}

/** 高さを均す回数と、早く落ち着かせるための行き過ぎの割合 */
const ROUNDS = 160
const OVERSHOOT = 1.75

/** 横たわる体に掛けた布の高さ。体に載った所は体に沿い、離れた所は自重でたるんで寝る面へ降りる */
export class Drape {
  private readonly columns: number
  private readonly rows: number
  private readonly heights: Float32Array
  /** 体の高さ。布はこれより下がらない */
  private readonly body: Float32Array

  constructor (limbs: readonly Limb[], private readonly spread: Spread, private readonly cloth: Cloth) {
    const { half, head, foot } = spread
    const { step, surface } = cloth
    this.columns = Math.ceil(half * 2 / step) + 1
    this.rows = Math.ceil((foot - head) / step) + 1
    this.body = new Float32Array(this.columns * this.rows).fill(surface)
    for (const limb of limbs) this.lay(limb)
    this.heights = this.body.slice()
    this.settle()
  }

  /** 布の高さ */
  heightAt (x: number, z: number): number {
    return this.read(this.heights, x, z)
  }

  /** 布が体から浮いている高さ */
  slackAt (x: number, z: number): number {
    return this.heightAt(x, z) - this.read(this.body, x, z)
  }

  /** 周りより窪んでいるほど大きい値 (m) */
  hollowAt (x: number, z: number, reach: number): number {
    const around = this.heightAt(x - reach, z) + this.heightAt(x + reach, z) + this.heightAt(x, z - reach) + this.heightAt(x, z + reach)
    return around / 4 - this.heightAt(x, z)
  }

  private xOf (column: number): number {
    return lerp(-this.spread.half, this.spread.half, column / (this.columns - 1))
  }

  private zOf (row: number): number {
    return lerp(this.spread.head, this.spread.foot, row / (this.rows - 1))
  }

  private lay ({ from, to, radius }: Limb): void {
    const dx = to.x - from.x
    const dz = to.z - from.z
    const length = dx * dx + dz * dz
    for (let row = 0; row < this.rows; row++) {
      for (let column = 0; column < this.columns; column++) {
        const x = this.xOf(column) - from.x
        const z = this.zOf(row) - from.z
        const t = length > 0 ? clamp((x * dx + z * dz) / length, 0, 1) : 0
        const rest = radius * radius - (x - dx * t) ** 2 - (z - dz * t) ** 2
        if (rest <= 0) continue
        const i = row * this.columns + column
        this.body[i] = Math.max(this.body[i]!, lerp(from.y, to.y, t) + Math.sqrt(rest))
      }
    }
  }

  /** 四方へ引かれながら自重で沈み、体に当たって止まる形へ近づける */
  private settle (): void {
    const { heights, body, columns, rows, cloth: { step, surface, sag } } = this
    const sink = sag * step * step / 4
    for (let round = 0; round < ROUNDS; round++) {
      for (let row = 0; row < rows; row++) {
        for (let column = 0; column < columns; column++) {
          const i = row * columns + column
          const own = heights[i]!
          // 脇と足元の端は、寝る面へ引かれる。襟元は引かれない
          const left = column > 0 ? heights[i - 1]! : surface
          const right = column < columns - 1 ? heights[i + 1]! : surface
          const above = row > 0 ? heights[i - columns]! : own
          const below = row < rows - 1 ? heights[i + columns]! : surface
          heights[i] = Math.max(body[i]!, own + OVERSHOOT * ((left + right + above + below) / 4 - sink - own))
        }
      }
    }
  }

  private read (field: Float32Array, x: number, z: number): number {
    const { half, head, foot } = this.spread
    const u = clamp((x + half) / (half * 2), 0, 1) * (this.columns - 1)
    const v = clamp((z - head) / (foot - head), 0, 1) * (this.rows - 1)
    const column = Math.min(Math.floor(u), this.columns - 2)
    const row = Math.min(Math.floor(v), this.rows - 2)
    const at = (r: number, c: number) => field[(row + r) * this.columns + column + c]!
    return lerp(lerp(at(0, 0), at(0, 1), u - column), lerp(at(1, 0), at(1, 1), u - column), v - row)
  }
}
