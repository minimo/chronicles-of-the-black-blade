import type { Point } from '../../data/county'
import { PLAYER } from '../../data/player'
import type { Simulation } from '../../game/core/Simulation'

export interface Walked {
  /** 1m 間隔の格子で、歩いて届いた所か */
  reached: (x: number, z: number) => boolean
  /** 届いた所のうち、郡の中心から最も離れた所までの、東西か南北の距離 (m) */
  farthest: number
}

/** 主人公と同じ太さの球を膝の高さで滑らせ、通れて、登れる傾きの所だけへ広げる */
export function walkFrom ({ terrain, physics }: Simulation, from: Point): Walked {
  const { capsule, controller } = PLAYER
  const { size } = terrain
  const cell = (x: number, z: number) => Math.round(z + size / 2) * (size + 1) + Math.round(x + size / 2)
  const steep = Math.tan(controller.maxClimbAngle)
  const reached = new Uint8Array((size + 1) ** 2)
  const heights = new Map<number, number>()
  const start = { x: Math.round(from.x), z: Math.round(from.z) }
  const queue = [start]
  let farthest = 0
  reached[cell(start.x, start.z)] = 1
  heights.set(cell(start.x, start.z), terrain.heightAt(start.x, start.z))
  for (let head = 0; head < queue.length; head++) {
    const { x, z } = queue[head]!
    const y = heights.get(cell(x, z))!
    farthest = Math.max(farthest, Math.abs(x), Math.abs(z))
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = x + dx
      const nz = z + dz
      if (Math.abs(nx) > size / 2 - 3 || Math.abs(nz) > size / 2 - 3 || reached[cell(nx, nz)]) continue
      const next = terrain.heightAt(nx, nz)
      if (next - y > steep) continue
      const lift = capsule.radius + 0.5
      if (physics.sweepSphere({ x, y: y + lift, z }, { x: nx, y: next + lift, z: nz }, capsule.radius) < 1) continue
      reached[cell(nx, nz)] = 1
      heights.set(cell(nx, nz), next)
      queue.push({ x: nx, z: nz })
    }
  }
  return { reached: (x, z) => reached[cell(x, z)] === 1, farthest }
}
