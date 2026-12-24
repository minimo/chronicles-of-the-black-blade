import { TEST_FIELD } from '../../data/testField'
import { clamp, smoothstep, valueNoise } from '../core/math'

/** 高さの格子。描画メッシュと物理コライダーの両方がこのデータを使う */
export class Terrain {
  readonly size = TEST_FIELD.terrain.size
  readonly segments = TEST_FIELD.terrain.segments
  readonly cell = this.size / this.segments
  /** x を外側、z を内側とする (segments + 1)^2 個の高さ */
  readonly heights: Float32Array

  constructor () {
    const count = this.segments + 1
    this.heights = new Float32Array(count * count)
    for (let ix = 0; ix < count; ix++) {
      for (let iz = 0; iz < count; iz++) {
        this.heights[ix * count + iz] = this.generate(this.coordinate(ix), this.coordinate(iz))
      }
    }
  }

  coordinate (index: number): number {
    return index * this.cell - this.size / 2
  }

  heightAtIndex (ix: number, iz: number): number {
    const max = this.segments
    return this.heights[clamp(ix, 0, max) * (max + 1) + clamp(iz, 0, max)] ?? 0
  }

  /** 描画と物理の三角形に一致する補間で地表の高さを返す */
  heightAt (x: number, z: number): number {
    const gx = clamp((x + this.size / 2) / this.cell, 0, this.segments - 1e-6)
    const gz = clamp((z + this.size / 2) / this.cell, 0, this.segments - 1e-6)
    const ix = Math.floor(gx)
    const iz = Math.floor(gz)
    const u = gx - ix
    const v = gz - iz
    const h10 = this.heightAtIndex(ix + 1, iz)
    const h01 = this.heightAtIndex(ix, iz + 1)
    // Rapier の heightfield と同じく、各セルを (1,0) と (0,1) を結ぶ対角線で分割する
    if (u + v <= 1) {
      const h00 = this.heightAtIndex(ix, iz)
      return h00 + (h10 - h00) * u + (h01 - h00) * v
    }
    const h11 = this.heightAtIndex(ix + 1, iz + 1)
    return h11 + (h01 - h11) * (1 - u) + (h10 - h11) * (1 - v)
  }

  /** 水平面からの傾斜角 (rad) */
  slopeAt (x: number, z: number): number {
    const e = this.cell / 2
    const dx = (this.heightAt(x + e, z) - this.heightAt(x - e, z)) / (2 * e)
    const dz = (this.heightAt(x, z + e) - this.heightAt(x, z - e)) / (2 * e)
    return Math.atan(Math.hypot(dx, dz))
  }

  private generate (x: number, z: number): number {
    const { flatRadius, flatBlend, noise, hills, rim, ridges } = TEST_FIELD.terrain
    const rough = smoothstep(flatRadius, flatRadius + flatBlend, Math.hypot(x, z))
    let height = (valueNoise(x * noise.scale + 50, z * noise.scale + 50) - 0.35) * noise.height * rough

    let steepness = 0
    for (const hill of hills) {
      const distance2 = (x - hill.x) ** 2 + (z - hill.z) ** 2
      const rise = hill.height * Math.exp(-distance2 / (2 * hill.spread ** 2))
      height += rise
      // 釣鐘形の斜面の傾き。歩ける丘には尾根を加えない
      steepness = Math.max(steepness, smoothstep(0.75, 1.5, (rise * Math.sqrt(distance2)) / hill.spread ** 2))
    }

    // 外周は登れない岩壁として立ち上げる
    const edge = Math.max(Math.abs(x), Math.abs(z)) + (valueNoise(x * 0.13, z * 0.13) - 0.5) * 3
    const crest = 0.8 + valueNoise(x * 0.09 + 9, z * 0.09 + 9) * 0.4
    const wall = smoothstep(rim.start, rim.end, edge)
    const ridge = 1 - Math.abs(valueNoise(x * ridges.scale + 17, z * ridges.scale + 17) * 2 - 1)
    return height + wall * rim.height * crest + (ridge - 0.5) * ridges.height * Math.max(steepness * 0.6, wall)
  }
}
