import { MAP } from '../../data/map'
import { clamp, createRandom, smoothstep, valueNoise } from '../core/math'
import type { Terrain } from './Terrain'
import type { WorldLayout } from './worldLayout'

/** 地図に収める範囲の半分 (m) */
export const mapExtent = ({ size }: Terrain): number => size / 2 - MAP.margin

/** 羊皮紙に描いた地図。起伏は地形から、道と森と建物は配置から描く */
export function paintMap (canvas: HTMLCanvasElement, terrain: Terrain, layout: WorldLayout): void {
  const { size, colors } = MAP
  const extent = mapExtent(terrain)
  const { roads, ruins } = terrain.county
  canvas.width = canvas.height = size
  const context = canvas.getContext('2d')
  if (!context) return
  paintRelief(context, terrain)
  // 北 (-Z) が上
  const at = (value: number) => ((value / extent + 1) / 2) * size
  const scale = size / (extent * 2)

  context.lineCap = context.lineJoin = 'round'
  context.strokeStyle = colors.road
  context.lineWidth = 2.6
  context.setLineDash([7, 5])
  for (const line of roads) {
    context.beginPath()
    line.forEach(([x, z], i) => { i === 0 ? context.moveTo(at(x), at(z)) : context.lineTo(at(x), at(z)) })
    context.stroke()
  }
  context.setLineDash([])

  // 木は1本ずつの筆の跡で表す
  context.strokeStyle = colors.tree
  context.lineWidth = 1.1
  for (const { x, z, scale: tall } of layout.trees) {
    const height = 4.2 * tall
    context.beginPath()
    context.moveTo(at(x) - 2, at(z))
    context.lineTo(at(x), at(z) - height)
    context.lineTo(at(x) + 2, at(z))
    context.stroke()
  }
  context.fillStyle = colors.rock
  for (const { position, scale: wide } of layout.rocks) {
    context.beginPath()
    context.arc(at(position.x), at(position.z), Math.max(0.8, wide * 0.7), 0, Math.PI * 2)
    context.fill()
  }

  context.fillStyle = colors.wall
  const block = (x: number, z: number, width: number, depth: number, yaw: number) => {
    context.save()
    context.translate(at(x), at(z))
    context.rotate(-yaw)
    context.fillRect((-width * scale) / 2, (-depth * scale) / 2, width * scale, depth * scale)
    context.restore()
  }
  ruins?.walls.forEach(({ x, z, width, depth, yaw = 0 }) => block(x, z, width, depth, yaw))
  for (const { position: { x, z }, yaw, solid, scale: wide } of Object.values(layout.sites).flat()) {
    for (const [dx, , dz, width, , depth, turn] of solid?.boxes ?? []) {
      const sin = Math.sin(yaw)
      const cos = Math.cos(yaw)
      block(x + (dx! * cos + dz! * sin) * wide, z + (dz! * cos - dx! * sin) * wide, width! * wide, depth! * wide, yaw + turn!)
    }
    // 円い塔。井戸や木箱などの細い円柱は、小さすぎるので描かない
    const tower = Math.max(0, ...(solid?.cylinders ?? []).map(([, , , radius]) => radius! * wide))
    if (tower < MAP.towerRadius) continue
    context.beginPath()
    context.arc(at(x), at(z), tower * scale, 0, Math.PI * 2)
    context.fill()
  }
}

function paintRelief (context: CanvasRenderingContext2D, terrain: Terrain): void {
  const { size, colors: { paper, shadow, light }, shading, contour } = MAP
  const extent = mapExtent(terrain)
  const image = context.createImageData(size, size)
  const random = createRandom(29)
  const step = (extent * 2) / size
  const heights = new Float32Array((size + 1) * (size + 1))
  for (let iz = 0; iz <= size; iz++) {
    for (let ix = 0; ix <= size; ix++) heights[iz * (size + 1) + ix] = terrain.heightAt(ix * step - extent, iz * step - extent)
  }
  for (let iz = 0; iz < size; iz++) {
    for (let ix = 0; ix < size; ix++) {
      const h = heights[iz * (size + 1) + ix]!
      const east = heights[iz * (size + 1) + ix + 1]!
      const south = heights[(iz + 1) * (size + 1) + ix]!
      // 左上から光を当てる
      const slope = clamp((((h - east) + (h - south)) / step) * -shading * 0.5, -1, 1)
      const line = Math.floor(h / contour) !== Math.floor(east / contour) || Math.floor(h / contour) !== Math.floor(south / contour) ? 0.16 : 0
      const stain = (valueNoise(ix * 0.011, iz * 0.011) - 0.5) * 0.3 + (valueNoise(ix * 0.09, iz * 0.09) - 0.5) * 0.08
      const edge = Math.min(ix, iz, size - ix, size - iz) / size
      const dark = clamp(Math.max(0, -slope) * 0.7 + line + stain + (1 - smoothstep(0, 0.09, edge)) * 0.4 + (random() - 0.5) * 0.04, 0, 1)
      const bright = Math.max(0, slope) * 0.5
      const index = (iz * size + ix) * 4
      for (let k = 0; k < 3; k++) {
        const base = paper[k]! + (light[k]! - paper[k]!) * bright
        image.data[index + k] = base + (shadow[k]! - base) * dark
      }
      image.data[index + 3] = 255
    }
  }
  context.putImageData(image, 0, 0)
}
