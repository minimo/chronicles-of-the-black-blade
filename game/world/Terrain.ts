import type { County } from '../../data/county'
import { distanceToPath } from '../../data/homesteads'
import { WORLD } from '../../data/world'
import { clamp, lerp, smoothstep, valueNoise, wrapAngle } from '../core/math'
import { Roads } from './Roads'

/** 郡の地形を表す、高さの格子。描画メッシュと物理コライダーの両方がこのデータを使う */
export class Terrain {
  readonly size: number
  readonly segments: number
  readonly cell = WORLD.cell
  /** 外周の岩壁が立ち上がり始める所と、立ち上がり切る所。郡の中心からの距離 (m) */
  readonly rim: { start: number, end: number }
  /** x を外側、z を内側とする (segments + 1)^2 個の高さ */
  readonly heights: Float32Array
  /** 谷と切り通しを刻む前の高さ */
  private readonly uncut: Float32Array
  readonly roads: Roads

  constructor (readonly county: County) {
    this.size = county.land.size
    this.segments = this.size / this.cell
    if (!Number.isInteger(this.segments)) throw new Error(`郡の広さが升目の倍数ではありません: ${this.size}`)
    this.rim = { start: this.size / 2 - WORLD.rim.start, end: this.size / 2 - WORLD.rim.end }
    this.roads = new Roads(county.roads, (x, z) => this.shape(x, z))
    const count = this.segments + 1
    this.heights = new Float32Array(count * count)
    for (let ix = 0; ix < count; ix++) {
      for (let iz = 0; iz < count; iz++) {
        this.heights[ix * count + iz] = this.generate(this.coordinate(ix), this.coordinate(iz))
      }
    }
    this.uncut = this.heights
    if (county.land.cuttings || county.land.gorges) this.heights = this.uncut.map((height, i) => this.carve(this.coordinate(Math.floor(i / count)), this.coordinate(i % count), height))
  }

  coordinate (index: number): number {
    return index * this.cell - this.size / 2
  }

  heightAtIndex (ix: number, iz: number, heights = this.heights): number {
    const max = this.segments
    return heights[clamp(ix, 0, max) * (max + 1) + clamp(iz, 0, max)] ?? 0
  }

  /** 描画と物理の三角形に一致する補間で地表の高さを返す */
  heightAt (x: number, z: number, heights = this.heights): number {
    const gx = clamp((x + this.size / 2) / this.cell, 0, this.segments - 1e-6)
    const gz = clamp((z + this.size / 2) / this.cell, 0, this.segments - 1e-6)
    const ix = Math.floor(gx)
    const iz = Math.floor(gz)
    const u = gx - ix
    const v = gz - iz
    const h10 = this.heightAtIndex(ix + 1, iz, heights)
    const h01 = this.heightAtIndex(ix, iz + 1, heights)
    // Rapier の heightfield と同じく、各セルを (1,0) と (0,1) を結ぶ対角線で分割する
    if (u + v <= 1) {
      const h00 = this.heightAtIndex(ix, iz, heights)
      return h00 + (h10 - h00) * u + (h01 - h00) * v
    }
    const h11 = this.heightAtIndex(ix + 1, iz + 1, heights)
    return h11 + (h01 - h11) * (1 - u) + (h10 - h11) * (1 - v)
  }

  /** 水平面からの傾斜角 (rad) */
  slopeAt (x: number, z: number, heights = this.heights): number {
    const e = this.cell / 2
    const dx = (this.heightAt(x + e, z, heights) - this.heightAt(x - e, z, heights)) / (2 * e)
    const dz = (this.heightAt(x, z + e, heights) - this.heightAt(x, z - e, heights)) / (2 * e)
    return Math.atan(Math.hypot(dx, dz))
  }

  /** 谷と切り通しを刻む前の傾斜角 (rad)。木の並びを、刻んだ後も変えないために使う */
  uncutSlopeAt (x: number, z: number): number {
    return this.slopeAt(x, z, this.uncut)
  }

  /** 谷の縁までの距離 (m)。内側は負。谷がなければ Infinity */
  distanceToGorge (x: number, z: number): number {
    return (this.county.land.gorges ?? []).reduce((nearest, { line, width, bank }) => Math.min(nearest, distanceToPath(line, x, z) - width / 2 - bank), Infinity)
  }

  /** 谷へ落ちて、助からない深さに達したか */
  isFatal (x: number, y: number, z: number): boolean {
    return (this.county.land.gorges ?? []).some(({ line, width, bank, fatal }) => y < fatal && distanceToPath(line, x, z) < width / 2 + bank)
  }

  /** 切り通しの縁までの距離 (m)。内側は負。なければ Infinity */
  distanceToCutting (x: number, z: number): number {
    return (this.county.land.cuttings ?? []).reduce((nearest, { line, width, bank }) => Math.min(nearest, distanceToPath(line, x, z) - width / 2 - bank), Infinity)
  }

  /** 切り通しを開き、谷を刻む */
  private carve (x: number, z: number, height: number): number {
    const { cuttings = [], gorges = [] } = this.county.land
    let carved = height
    for (const { line, width, bank, height: level } of cuttings) {
      const away = distanceToPath(line, x, z) - width / 2
      if (away < bank) carved = Math.min(carved, lerp(level, carved, smoothstep(0, bank, away)))
    }
    for (const { line, width, bank, floor } of gorges) {
      // 縁の凹凸は谷の内側へだけ付け、吊り橋の柱の足元を崩さない
      const away = distanceToPath(line, x, z) - width / 2 + valueNoise(x * 0.17 + 3, z * 0.17 + 3) * 2
      if (away < bank) carved = Math.min(carved, lerp(floor + valueNoise(x * 0.2, z * 0.2) * 1.6, carved, smoothstep(0, bank, away)))
    }
    return carved
  }

  private generate (x: number, z: number): number {
    const { roadFree } = this.county.land
    const height = this.shape(x, z)
    const free = roadFree ? smoothstep(roadFree.radius, roadFree.radius + roadFree.blend, Math.hypot(x - roadFree.x, z - roadFree.z)) : 1
    return free > 0 ? lerp(height, this.roads.level(x, z, height), free) : height
  }

  /** 道を通す前の地形 */
  private shape (x: number, z: number): number {
    const { undulation, uplands, flats, hills, basins, ridges } = this.county.land
    let height = 0
    for (const { scale, height: rise, offset } of undulation) height += (valueNoise(x * scale + offset, z * scale + offset) - 0.42) * rise
    for (const { x: hx, z: hz, height: rise, spread } of uplands) {
      height += rise * Math.exp(-((x - hx) ** 2 + (z - hz) ** 2) / (2 * spread ** 2))
    }
    for (const flat of flats) {
      const distance = Math.hypot(x - flat.x, z - flat.z)
      if (distance < flat.radius + flat.blend) height = lerp(flat.height, height, smoothstep(flat.radius, flat.radius + flat.blend, distance))
    }

    let steepness = 0
    for (const hill of hills) {
      const distance2 = (x - hill.x) ** 2 + (z - hill.z) ** 2
      const rise = hill.height * Math.exp(-distance2 / (2 * hill.spread ** 2))
      height += rise
      // なだらかに盛り上がる斜面の傾き。歩ける丘には尾根を加えない
      steepness = Math.max(steepness, smoothstep(0.75, 1.5, (rise * Math.sqrt(distance2)) / hill.spread ** 2) * 0.6)
    }

    for (const basin of basins) {
      const away = Math.hypot(x - basin.x, z - basin.z) + (valueNoise(x * 0.16 + 5, z * 0.16 + 5) - 0.5) * 3
      if (away <= basin.inner - 3 || away >= basin.outer) continue
      const angle = Math.abs(wrapAngle(Math.atan2(x - basin.x, z - basin.z)))
      const closed = smoothstep(basin.opening, basin.opening + basin.openingBlend, angle)
      const ring = smoothstep(basin.inner, basin.crest, away) * smoothstep(basin.outer, basin.crest + 2, away) * closed
      height += ring * basin.height
      steepness = Math.max(steepness, ring * 0.7)
    }

    // 外周は登れない岩壁として立ち上げる
    const edge = Math.max(Math.abs(x), Math.abs(z)) + (valueNoise(x * 0.06, z * 0.06) - 0.5) * 9
    const wall = smoothstep(this.rim.start, this.rim.end, edge)
    if (wall > 0) {
      const crest = 0.7 + valueNoise(x * 0.04 + 9, z * 0.04 + 9) * 0.6
      height += wall * WORLD.rim.height * crest
      steepness = Math.max(steepness, wall)
    }
    if (steepness === 0) return height
    for (const { scale, height: rise } of ridges) {
      const ridge = 1 - Math.abs(valueNoise(x * scale + 17, z * scale + 17) * 2 - 1)
      height += (ridge - 0.5) * rise * steepness
    }
    return height
  }
}
