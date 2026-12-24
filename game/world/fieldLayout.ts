import rockHulls from '../../data/rockHulls.json'
import { TEST_FIELD, type BlockSpec, type RampSpec } from '../../data/testField'
import { createRandom, lerp } from '../core/math'
import type { PhysicsWorld } from '../systems/PhysicsWorld'
import type { Vec3, Vec3Tuple } from '../types'
import type { Terrain } from './Terrain'

export interface TreePlacement extends Vec3 {
  scale: number
  yaw: number
  variant: number
}

export interface RockPlacement {
  /** 見た目の岩の名前。凸包は同じ岩から作ってある */
  model: string
  position: Vec3
  yaw: number
  scale: number
  /** ワールド座標の凸包の頂点 */
  points: Float32Array
}

export interface FieldLayout {
  blocks: BlockSpec[]
  trees: TreePlacement[]
  rocks: RockPlacement[]
}

export const TREE_VARIANTS = 3
const HULLS = rockHulls as unknown as Record<string, Vec3Tuple[]>
const ROCK_MODELS = Object.keys(HULLS)

/** 乱数で決まる配置を含め、描画と物理の両方が参照する配置を確定する */
export function createFieldLayout (terrain: Terrain): FieldLayout {
  const random = createRandom(TEST_FIELD.seed)
  return {
    blocks: [...TEST_FIELD.walls, TEST_FIELD.platform, ...TEST_FIELD.stairs],
    trees: placeTrees(terrain, random),
    rocks: [...placeRocks(terrain, random), ...placeCrags(terrain, random), ...placeOutcrops(terrain, random)]
  }
}

function pointInRing (random: () => number, min: number, max: number): { x: number, z: number } {
  const angle = random() * Math.PI * 2
  const radius = Math.sqrt(lerp(min * min, max * max, random()))
  return { x: Math.cos(angle) * radius, z: Math.sin(angle) * radius }
}

function placeTrees (terrain: Terrain, random: () => number): TreePlacement[] {
  const { count, ring, grove, spacing, maxSlope, scale } = TEST_FIELD.trees
  const trees: TreePlacement[] = []
  for (let attempt = 0; attempt < count * 12 && trees.length < count; attempt++) {
    const inGrove = random() < grove.share
    const local = inGrove ? pointInRing(random, 0, grove.radius) : pointInRing(random, ring.min, ring.max)
    const x = local.x + (inGrove ? grove.x : 0)
    const z = local.z + (inGrove ? grove.z : 0)
    if (Math.max(Math.abs(x), Math.abs(z)) > ring.max || Math.hypot(x, z) < ring.min) continue
    if (terrain.slopeAt(x, z) > maxSlope) continue
    if (trees.some((tree) => Math.hypot(tree.x - x, tree.z - z) < spacing)) continue
    trees.push({
      x, z, y: terrain.heightAt(x, z) - 0.1,
      scale: lerp(scale.min, scale.max, random()),
      yaw: random() * Math.PI * 2,
      variant: Math.floor(random() * TREE_VARIANTS)
    })
  }
  return trees
}

/** 遺構や開始地点に岩が重ならないかを、余裕を持たせた距離で判定する */
function isNearStructure (x: number, z: number, margin: number): boolean {
  const { walls, platform, stairs, ramp, pillars, torches, spawn, props } = TEST_FIELD
  return [...walls, platform, ...stairs].some((block) =>
    Math.abs(x - block.x) < block.width / 2 + margin && Math.abs(z - block.z) < block.depth / 2 + margin
  ) ||
    props.some((prop) => Math.hypot(x - prop.x, z - prop.z) < prop.collider.width / 2 + margin) ||
    [...pillars, ...torches, spawn].some((point) => Math.hypot(x - point.x, z - point.z) < 1 + margin) ||
    Math.hypot(x - ramp.x, z - ramp.z) < ramp.length + margin
}

function placeRocks (terrain: Terrain, random: () => number): RockPlacement[] {
  const { count, ring, spacing, radius } = TEST_FIELD.rocks
  const centers: { x: number, z: number }[] = []
  const rocks: RockPlacement[] = []
  for (let attempt = 0; attempt < count * 12 && rocks.length < count; attempt++) {
    const { x, z } = pointInRing(random, ring.min, ring.max)
    const size = lerp(radius.min, radius.max, random() ** 2)
    if (isNearStructure(x, z, size + 1)) continue
    if (centers.some((center) => Math.hypot(center.x - x, center.z - z) < spacing)) continue
    centers.push({ x, z })
    rocks.push(createRock(terrain, random, x, z, size * 2, 0.16))
  }
  return rocks
}

/** 外周の斜面に大岩を埋め、岩壁らしい輪郭を作る */
function placeCrags (terrain: Terrain, random: () => number): RockPlacement[] {
  return TEST_FIELD.crags.flatMap(({ count, from, to, sink, scale }) => Array.from({ length: count }, (_, i) => {
    const along = ((i + random() * 0.7) / count) * 8
    const edge = lerp(from, to, random())
    const side = Math.floor(along / 2)
    const offset = ((along % 2) - 1) * edge
    const [x, z] = side === 0 ? [offset, -edge] : side === 1 ? [edge, offset] : side === 2 ? [-offset, edge] : [-edge, -offset]
    return createRock(terrain, random, x, z, lerp(scale.min, scale.max, random()) * 2, sink)
  }))
}

/** 急な丘を岩で覆い、岩山に見せる */
function placeOutcrops (terrain: Terrain, random: () => number): RockPlacement[] {
  return TEST_FIELD.outcrops.flatMap(({ x, z, count, from, to, sink, scale }) => Array.from({ length: count }, (_, i) => {
    const angle = i * 2.4 + random() * 0.8
    const away = lerp(from, to, Math.sqrt((i + 0.5) / count))
    return createRock(
      terrain, random, x + Math.sin(angle) * away, z + Math.cos(angle) * away, lerp(scale.min, scale.max, random()) * 2, sink
    )
  }))
}

/** 実物の岩を選び、幅が size (m) になる倍率で、sink の割合だけ地面へ埋める */
function createRock (terrain: Terrain, random: () => number, x: number, z: number, size: number, sink: number): RockPlacement {
  const model = ROCK_MODELS[Math.floor(random() * ROCK_MODELS.length)]!
  const hull = HULLS[model]!
  const reach = Math.max(...hull.map(([px, , pz]) => Math.hypot(px, pz))) * 2
  const height = Math.max(...hull.map(([, py]) => py))
  const scale = size / reach
  const yaw = random() * Math.PI * 2
  // 斜面で低い側が宙に浮かないよう、周囲で最も低い地面に合わせる
  const ground = Math.min(...Array.from({ length: 8 }, (_, i) => {
    const angle = (i / 8) * Math.PI * 2
    return terrain.heightAt(x + Math.sin(angle) * size * 0.36, z + Math.cos(angle) * size * 0.36)
  }))
  const position = { x, y: ground - height * scale * sink, z }
  const sin = Math.sin(yaw)
  const cos = Math.cos(yaw)
  const points = new Float32Array(hull.length * 3)
  hull.forEach(([px, py, pz], i) => {
    points[i * 3] = x + (px * cos + pz * sin) * scale
    points[i * 3 + 1] = position.y + py * scale
    points[i * 3 + 2] = z + (pz * cos - px * sin) * scale
  })
  return { model, position, yaw, scale, points }
}

/** 斜路のくさび形の頂点。下端2点、上端の底面2点、上端2点の順 */
export function createRampPoints (ramp: RampSpec, groundY: number): Float32Array {
  const sin = Math.sin(ramp.yaw)
  const cos = Math.cos(ramp.yaw)
  const toWorld = (side: number, forward: number, up: number) => [
    ramp.x + side * cos + forward * sin,
    groundY + up,
    ramp.z - side * sin + forward * cos
  ]
  const w = ramp.width / 2
  const l = ramp.length / 2
  return new Float32Array([
    toWorld(-w, -l, 0), toWorld(w, -l, 0),
    toWorld(-w, l, 0), toWorld(w, l, 0),
    toWorld(-w, l, ramp.height), toWorld(w, l, ramp.height)
  ].flat())
}

export function buildFieldColliders (physics: PhysicsWorld, terrain: Terrain, layout: FieldLayout): void {
  physics.addHeightfield(terrain.segments, terrain.size, terrain.heights)

  for (const block of layout.blocks) {
    const y = (block.base ?? terrain.heightAt(block.x, block.z)) + block.height / 2
    physics.addBox(
      { x: block.x, y, z: block.z },
      { x: block.width, y: block.height, z: block.depth },
      block.yaw
    )
  }

  const { ramp, pillars, torches, torch, trees, props } = TEST_FIELD
  physics.addConvexHull(createRampPoints(ramp, terrain.heightAt(ramp.x, ramp.z)))
  for (const pillar of pillars) {
    const y = terrain.heightAt(pillar.x, pillar.z) + pillar.height / 2
    physics.addCylinder({ x: pillar.x, y, z: pillar.z }, pillar.radius, pillar.height)
  }
  for (const point of torches) {
    const y = terrain.heightAt(point.x, point.z) + torch.height / 2
    physics.addCylinder({ x: point.x, y, z: point.z }, torch.poleRadius * 2, torch.height, true)
  }
  for (const { x, z, yaw, collider } of props) {
    physics.addBox(
      { x, y: terrain.heightAt(x, z) + collider.height / 2, z },
      { x: collider.width, y: collider.height, z: collider.depth }, yaw
    )
  }
  for (const tree of layout.trees) {
    const height = trees.colliderHeight * tree.scale
    physics.addCylinder({ x: tree.x, y: tree.y + height / 2, z: tree.z }, trees.trunkRadius * tree.scale, height)
  }
  for (const rock of layout.rocks) physics.addConvexHull(rock.points)

  // 岩壁を越えた場合に備えた外周の見えない壁
  const half = terrain.size / 2 - 1
  const wallHeight = 80
  for (const sign of [-1, 1]) {
    physics.addBox({ x: sign * half, y: 0, z: 0 }, { x: 1, y: wallHeight, z: terrain.size })
    physics.addBox({ x: 0, y: 0, z: sign * half }, { x: terrain.size, y: wallHeight, z: 1 })
  }
}
