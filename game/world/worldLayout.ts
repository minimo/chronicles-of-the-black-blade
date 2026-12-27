import { ROOM_ECHO, ROOM_MODELS } from '../../data/dwellings'
import { depthInside, distanceToPath, gatherHomesteads } from '../../data/homesteads'
import type { ChestId, InscriptionId } from '../../data/places'
import { CLIMB } from '../../data/player'
import rockHulls from '../../data/rockHulls.json'
import structureParts from '../../data/structureParts.json'
import structureSolids from '../../data/structureSolids.json'
import { WORLD, type BlockSpec, type Placement, type RampSpec, type Solid } from '../../data/world'
import { createRandom, lerp, localToWorld, wrapAngle } from '../core/math'
import type { Ladder } from '../systems/ladder'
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

/** 地面の高さまで決まった構造物や小物 */
export interface PlacedObject {
  model: string
  position: Vec3
  yaw: number
  scale: number
  solid: Solid | null
  /** 足元の当たり判定が収まる、中心からの半径 (m) */
  reach: number
}

/** 構造物が地面を塞ぐ範囲。上から見た直方体 */
export interface Footprint {
  x: number
  z: number
  width: number
  depth: number
  yaw: number
}

/** 戸板1枚。position は蝶番の足元、yaw は閉じたときの向き、swing は内側へ開くときに回る向き */
export interface DoorLeaf {
  model: string
  position: Vec3
  yaw: number
  swing: number
  width: number
  height: number
}

/** 1つの戸口。納屋では2枚の戸板が一緒に開く */
export interface Doorway {
  center: Vec3
  leaves: DoorLeaf[]
}

/** 腰掛けか寝台。position は、座れば足元、寝れば寝る面の中央 */
export interface Perch {
  position: Vec3
  yaw: number
}

/** 寝台。幅は m */
export interface Bed extends Perch {
  width: number
}

/** 井戸。pulley は縄を掛ける軸木の下 */
export interface Well {
  position: Vec3
  yaw: number
  pulley: Vec3
}

/** 入ることのできる建物の中。center は床の中央 */
export interface Room {
  center: Vec3
  yaw: number
  width: number
  depth: number
  height: number
  /** 家具。建物と一体なら null */
  furniture: PlacedObject | null
  /** 炉の火の位置。炉のない建物では null */
  hearth: Vec3 | null
  /** 壁に掛けた松明の炎の位置 */
  lamps: Vec3[]
  /** 残響の強さ */
  echo: number
  beds: Bed[]
  seats: Perch[]
  /** 建物の模型の名前 */
  house: string
}

export interface WorldLayout {
  blocks: BlockSpec[]
  trees: TreePlacement[]
  rocks: RockPlacement[]
  /** 場所ごとの構造物。描画と当たり判定で同じ配置を使う */
  sites: Record<string, PlacedObject[]>
  furnishings: PlacedObject[]
  /** 街道の祠に納めた小さな女神像 */
  idols: PlacedObject[]
  masonry: PlacedObject[]
  chests: (PlacedObject & { id: ChestId })[]
  tablets: (PlacedObject & { id: InscriptionId })[]
  rooms: Room[]
  doorways: Doorway[]
  /** 煙の出る所 */
  chimneys: { model: string, position: Vec3 }[]
  wells: Well[]
  ladders: Ladder[]
  /** 吊り橋の、修理の段階ごとの姿。当たり判定はどれも同じで、初めの1つだけを使う */
  bridge: PlacedObject[]
  footprints: Footprint[]
}

export const TREE_VARIANTS = 3
/** これより高い所にある当たり判定は、地面を塞いでいないとみなす (m) */
const OVERHEAD = 1.2
const HULLS = rockHulls as unknown as Record<string, Vec3Tuple[]>
const ROCK_MODELS = Object.keys(HULLS)
type Spot = [x: number, y: number, z: number, turn: number]
/** 戸、部屋、炉、煙突の位置。座標は物の足元が原点 */
interface Parts {
  doors?: { model: string, x: number, y: number, z: number, yaw: number, swing: number, width: number, height: number }[]
  room?: { width: number, depth: number, floor: number, height: number }
  hearth?: Vec3Tuple
  chimney?: Vec3Tuple
  pulley?: Vec3Tuple
  lamps?: Vec3Tuple[]
  /** 位置と、体の正面か足の向く角度。寝台は幅も持つ */
  beds?: [...Spot, number][]
  seats?: Spot[]
  /** 正面から奥へ登る梯子。foot は一番下の横木、landing は登り切って立つ所 */
  ladder?: { foot: Vec3Tuple, spacing: number, rungs: number, lean: number, grip: number, top: number, landing: Vec3Tuple }
}
const PARTS = structureParts as unknown as Record<string, Parts | undefined>
/** 後から足した物や畑の周りで、木と岩を取り除く幅 (m) */
const YARD_MARGIN = 1.2
const SOLIDS = { ...structureSolids, ...WORLD.solids } as unknown as Record<string, Solid | undefined>

/** 乱数で決まる配置を含め、描画と物理の両方が参照する配置を確定する */
export function createWorldLayout (terrain: Terrain): WorldLayout {
  const { county } = terrain
  const { ruins } = county
  const place = (list: readonly Placement[]) => list.map((item) => placeObject(terrain, item))
  const shrines = county.shrines.map(({ x, z, yaw }) => ({ model: 'shrine', x, z, yaw, sink: 0.05 }))
  const sites = Object.fromEntries(Object.entries({ ...county.sites, shrines }).map(([name, list]) => [name, place(list)]))
  const yards = Object.fromEntries(Object.entries(county.homesteads).map(([name, { structures }]) => [`${name}Yard`, place(structures)]))
  const { plots, pens, paths } = gatherHomesteads(county.homesteads)
  const furnishings = place(county.furnishings)
  const masonry = place(county.masonry)
  // 祠の中の小さな女神像。広場の像と同じ形で、当たり判定はそれを納める祠が兼ねる
  const idols = place(county.shrines.map(({ x, z, yaw }) =>
    ({ model: 'statue', x: x + Math.sin(yaw) * 0.03, z: z + Math.cos(yaw) * 0.03, yaw, scale: 0.34, sink: -0.44 }))).map((idol) => ({ ...idol, solid: null }))
  const chests = Object.entries(county.chests).map(([id, { x, y, z, yaw }]) => ({ id: id as ChestId, ...placeObject(terrain, { model: 'chest', x, y, z, yaw }) }))
  const tablets = Object.entries(county.inscriptions).map(([id, { x, z, yaw }]) =>
    ({ id: id as InscriptionId, ...placeObject(terrain, { model: 'tablet', x, z, yaw, sink: 0.04 }) }))
  const bridge = (county.bridge?.stages ?? []).map(({ model }) => placeObject(terrain, { ...county.bridge!, model }))
  const blocks = ruins ? [...ruins.walls, ruins.platform, ...ruins.stairs] : []
  const objects = [...Object.values(sites).flat(), ...furnishings, ...masonry, ...chests, ...tablets]
  const isCleared = ({ x, z }: { x: number, z: number }) => county.cleared.some((area) => Math.hypot(x - area.x, z - area.z) < area.radius)
  const isFree = createSpaceCheck(
    terrain, blocks, objects.filter(({ position }) => !isCleared(position)), county.torches.filter((torch) => !isCleared(torch))
  )
  // 暮らしの設備は、木と岩の並びが決まった後で置く。初めから避けて並べると、離れた森や岩の並びまで変わってしまう
  const late = Object.values(yards).flat()
  const isOpen = (spot: { x: number, z: number }) => !isCleared(spot) && terrain.distanceToCutting(spot.x, spot.z) > YARD_MARGIN &&
    !late.some(({ position, reach }) => Math.hypot(position.x - spot.x, position.z - spot.z) < reach + YARD_MARGIN) &&
    [...plots, ...pens].every((area) => depthInside(area, spot.x, spot.z) < -YARD_MARGIN) &&
    paths.every((path) => distanceToPath(path, spot.x, spot.z) > YARD_MARGIN)
  const buildings = Object.entries(county.sites).flatMap(([name, list]) => list.map((spec, i) => ({ spec, placed: sites[name]![i]! })))
  const rooms = buildings.flatMap(({ spec, placed }) => createRoom(spec, placed))
  const placed = [...buildings.map(({ placed }) => placed), ...late]
  const random = createRandom(county.rocks.seed)
  return {
    blocks, furnishings, idols, masonry, chests, tablets, rooms, bridge,
    sites: { ...sites, ...yards },
    doorways: placed.flatMap(createDoorway),
    ladders: placed.flatMap((object) => createLadder(terrain, object)),
    wells: placed.flatMap(({ model, position, yaw, scale }) => {
      const pulley = PARTS[model]?.pulley
      return pulley ? [{ position, yaw, pulley: localToWorld(scaled(pulley, scale), position, yaw) }] : []
    }),
    chimneys: placed.flatMap(({ model, position, yaw, scale }) => {
      const chimney = PARTS[model]?.chimney
      return chimney ? [{ model, position: localToWorld(scaled(chimney, scale), position, yaw) }] : []
    }),
    trees: placeTrees(terrain, isFree).filter((tree) => isOpen(tree) && terrain.distanceToGorge(tree.x, tree.z) > YARD_MARGIN),
    rocks: [...placeRocks(terrain, random, isFree), ...placeCrags(terrain, random), ...placeOutcrops(terrain, random)]
      .filter(({ position }) => isOpen(position)),
    footprints: [
      ...blocks.map(({ x, z, width, depth, yaw = 0 }) => ({ x, z, width, depth, yaw })),
      ...(ruins?.pillars ?? []).map(({ x, z, radius }) => ({ x, z, width: radius * 2, depth: radius * 2, yaw: 0 })),
      ...(ruins ? [{ x: ruins.ramp.x, z: ruins.ramp.z, width: ruins.ramp.width, depth: ruins.ramp.length, yaw: 0 }] : []),
      ...[...objects, ...late, ...bridge.slice(0, 1)].flatMap(footprintsOf)
    ]
  }
}

function placeObject (terrain: Terrain, { model, x, z, y = terrain.heightAt(x, z), yaw = 0, scale = 1, sink = 0 }: Placement): PlacedObject {
  const solid = SOLIDS[model] ?? null
  const position = { x, y: y - sink, z }
  const placed = { model, position, yaw, scale, solid, reach: 0 }
  const footprints = footprintsOf(placed)
  // 部屋のある建物は、壁や段ごとではなく、床の大きさで測る
  const floor = PARTS[model]?.room && footprints.reduce((a, b) => (b.width * b.depth > a.width * a.depth ? b : a))
  placed.reach = (floor ? [floor] : footprints).reduce(
    (reach, item) => Math.max(reach, Math.hypot(item.x - x, item.z - z) + Math.hypot(item.width, item.depth) / 2), 0.4
  )
  return placed
}

const scaled = ([x, y, z]: Vec3Tuple, scale: number): Vec3Tuple => [x * scale, y * scale, z * scale]

function createRoom ({ room }: Placement, { model, position, yaw, scale }: PlacedObject): Room[] {
  const parts = PARTS[model]
  if (!parts?.room) return []
  const { width, depth, floor, height } = parts.room
  const furniture = room ?? ROOM_MODELS[model]
  if (furniture === undefined) throw new Error(`部屋の家具が決まっていません: ${model}`)
  const perch = ([x, y, z, turn]: Spot): Perch => ({ position: localToWorld([x * scale, y * scale, z * scale], position, yaw), yaw: yaw + turn })
  const { beds = [], seats = [] } = PARTS[furniture ?? model] ?? {}
  return [{
    beds: beds.map(([x, y, z, turn, width]) => ({ ...perch([x, y, z, turn]), width: width * scale })), seats: seats.map(perch),
    house: model, yaw, width: width * scale, depth: depth * scale, height: height * scale,
    center: { ...position, y: position.y + floor * scale },
    furniture: furniture === null ? null : { model: furniture, position, yaw, scale, solid: SOLIDS[furniture] ?? null, reach: 0 },
    hearth: parts.hearth ? localToWorld(scaled(parts.hearth, scale), position, yaw) : null,
    lamps: (parts.lamps ?? []).map((lamp) => localToWorld(scaled(lamp, scale), position, yaw)),
    echo: ROOM_ECHO[model] ?? 0
  }]
}

function createDoorway ({ model, position, yaw, scale }: PlacedObject): Doorway[] {
  const doors = PARTS[model]?.doors
  if (!doors) return []
  const leaves = doors.map(({ x, y, z, yaw: turn, width, height, ...door }): DoorLeaf => ({
    ...door, position: localToWorld([x * scale, y * scale, z * scale], position, yaw), yaw: yaw + turn, width: width * scale, height: height * scale
  }))
  const middles = leaves.map((leaf) => localToWorld([leaf.width / 2, 0, 0], leaf.position, leaf.yaw))
  const mean = (axis: 'x' | 'y' | 'z') => middles.reduce((sum, point) => sum + point[axis], 0) / middles.length
  return [{ center: { x: mean('x'), y: mean('y'), z: mean('z') }, leaves }]
}

function createLadder (terrain: Terrain, { model, position, yaw, scale }: PlacedObject): Ladder[] {
  const ladder = PARTS[model]?.ladder
  if (!ladder) return []
  const foot = localToWorld(scaled(ladder.foot, scale), position, yaw)
  // 登る人は、正面から奥を向く
  const heading = wrapAngle(yaw + Math.PI)
  const front = localToWorld([0, 0, -CLIMB.approach], foot, heading)
  return [{
    foot, yaw: heading, spacing: ladder.spacing * scale, rungs: ladder.rungs, lean: ladder.lean, grip: ladder.grip * scale,
    top: (ladder.top - ladder.foot[1]) * scale, ground: terrain.heightAt(front.x, front.z) - foot.y,
    landing: { height: (ladder.landing[1] - ladder.foot[1]) * scale, depth: (ladder.foot[2] - ladder.landing[2]) * scale }
  }]
}

/** 位置が部屋の中にあれば、その部屋を返す */
export function roomAt (rooms: readonly Room[], { x, y, z }: Vec3): Room | null {
  return rooms.find(({ center, yaw, width, depth, height }) =>
    depthInside({ x: center.x, z: center.z, width, depth, yaw }, x, z) > 0 && y > center.y - 0.3 && y < center.y + height) ?? null
}

function footprintsOf ({ position, yaw, scale, solid }: Omit<PlacedObject, 'reach'>): Footprint[] {
  if (!solid) return []
  const at = (x: number, z: number, width: number, depth: number, turn = 0): Footprint => {
    const center = localToWorld([x * scale, 0, z * scale], position, yaw)
    return { x: center.x, z: center.z, width: width * scale, depth: depth * scale, yaw: yaw + turn }
  }
  const bounds = (hull: readonly Vec3Tuple[]) => {
    const [xs, zs] = [hull.map(([x]) => x), hull.map(([, , z]) => z)]
    const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)]
    return at((x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0)
  }
  return [
    ...(solid.boxes ?? []).filter(([, y, , , height]) => y! - height! / 2 < OVERHEAD)
      .map(([x, , z, width, , depth, turn]) => at(x!, z!, width!, depth!, turn)),
    ...(solid.cylinders ?? []).filter(([, y, , , height]) => y! - height! / 2 < OVERHEAD)
      .map(([x, , z, radius]) => at(x!, z!, radius! * 2, radius! * 2)),
    ...(solid.hulls ?? []).filter((hull) => Math.min(...hull.map(([, y]) => y)) < OVERHEAD).map(bounds)
  ]
}

/** 道や構造物から離れているかを調べる関数を作る */
type SpaceCheck = (x: number, z: number, road: number, structure: number) => boolean

function createSpaceCheck (
  terrain: Terrain, blocks: readonly BlockSpec[], objects: readonly PlacedObject[], torches: readonly { x: number, z: number }[]
): SpaceCheck {
  const { ruins, spawn } = terrain.county
  const points = [...(ruins?.pillars ?? []), ...torches, spawn]
  return (x, z, road, structure) => {
    if (terrain.roads.distanceTo(x, z) < road) return false
    if (objects.some(({ position, reach }) => Math.hypot(x - position.x, z - position.z) < reach + structure)) return false
    if (points.some((point) => Math.hypot(x - point.x, z - point.z) < 1 + structure)) return false
    if (!ruins || Math.hypot(x - ruins.x, z - ruins.z) > ruins.radius) return true
    return !blocks.some((block) =>
      Math.abs(x - block.x) < block.width / 2 + structure && Math.abs(z - block.z) < block.depth / 2 + structure
    ) && Math.hypot(x - ruins.ramp.x, z - ruins.ramp.z) >= ruins.ramp.length + structure
  }
}

function placeTrees (terrain: Terrain, isFree: SpaceCheck): TreePlacement[] {
  const { spacing, maxSlope, scale, clearance } = WORLD.forests
  const { seed, groves, open } = terrain.county.forests
  const random = createRandom(seed)
  const limit = terrain.rim.start
  const trees: TreePlacement[] = []
  for (const { x: gx, z: gz, radius, count } of groves) {
    let placed = 0
    for (let attempt = 0; attempt < count * 6 && placed < count; attempt++) {
      const angle = random() * Math.PI * 2
      // 森の縁へ向かってまばらにする
      const away = radius * random() ** 0.62
      const x = gx + Math.sin(angle) * away
      const z = gz + Math.cos(angle) * away
      if (Math.max(Math.abs(x), Math.abs(z)) > limit) continue
      if (open.some((area) => Math.hypot(x - area.x, z - area.z) < area.radius)) continue
      if (terrain.uncutSlopeAt(x, z) > maxSlope) continue
      if (trees.some((tree) => Math.abs(tree.x - x) < spacing && Math.hypot(tree.x - x, tree.z - z) < spacing)) continue
      if (!isFree(x, z, clearance.road, clearance.structure)) continue
      trees.push({
        x, z, y: terrain.heightAt(x, z) - 0.1,
        scale: lerp(scale.min, scale.max, random()),
        yaw: random() * Math.PI * 2,
        variant: Math.floor(random() * TREE_VARIANTS)
      })
      placed++
    }
  }
  return trees
}

function placeRocks (terrain: Terrain, random: () => number, isFree: SpaceCheck): RockPlacement[] {
  const { spacing, radius, clearance } = WORLD.rocks
  const { count } = terrain.county.rocks
  const limit = terrain.rim.start
  const centers: { x: number, z: number }[] = []
  const rocks: RockPlacement[] = []
  for (let attempt = 0; attempt < count * 8 && rocks.length < count; attempt++) {
    const x = (random() * 2 - 1) * limit
    const z = (random() * 2 - 1) * limit
    const size = lerp(radius.min, radius.max, random() ** 2)
    if (!isFree(x, z, clearance.road + size, clearance.structure + size)) continue
    if (centers.some((center) => Math.hypot(center.x - x, center.z - z) < spacing)) continue
    centers.push({ x, z })
    rocks.push(createRock(terrain, random, x, z, size * 2, 0.16))
  }
  return rocks
}

/** 外周の斜面に大岩を埋め、岩壁らしい輪郭を作る */
function placeCrags (terrain: Terrain, random: () => number): RockPlacement[] {
  const half = terrain.size / 2
  return WORLD.rocks.crags.flatMap(({ density, from, to, sink, scale }) => {
    const count = Math.round(terrain.size * 4 * density)
    return Array.from({ length: count }, (_, i) => {
      const along = ((i + random() * 0.7) / count) * 8
      const edge = lerp(half - from, half - to, random())
      const side = Math.floor(along / 2)
      const offset = ((along % 2) - 1) * edge
      const [x, z] = side === 0 ? [offset, -edge] : side === 1 ? [edge, offset] : side === 2 ? [-offset, edge] : [-edge, -offset]
      return createRock(terrain, random, x, z, lerp(scale.min, scale.max, random()) * 2, sink, true)
    })
  })
}

/** 急な丘や、ねぐらを囲む壁を岩で覆う */
function placeOutcrops (terrain: Terrain, random: () => number): RockPlacement[] {
  return terrain.county.rocks.outcrops.flatMap(({ x, z, count, from, to, sink, scale, opening }) => Array.from({ length: count }, (_, i) => {
    const spread = i * 2.4 + random() * 0.8
    const angle = opening > 0 ? lerp(opening, Math.PI * 2 - opening, (i + random() * 0.6) / count) : spread
    const away = lerp(from, to, opening > 0 ? random() : Math.sqrt((i + 0.5) / count))
    return createRock(
      terrain, random, x + Math.sin(angle) * away, z + Math.cos(angle) * away, lerp(scale.min, scale.max, random()) * 2, sink, sink > 0.5
    )
  }))
}

/**
 * 実物の岩を選び、幅が size (m) になる倍率で、sink の割合だけ地面へ埋める。
 * cliff の岩は崖に刺さって見えるよう、中心の高さに合わせる
 */
function createRock (
  terrain: Terrain, random: () => number, x: number, z: number, size: number, sink: number, cliff = false
): RockPlacement {
  const model = ROCK_MODELS[Math.floor(random() * ROCK_MODELS.length)]!
  const hull = HULLS[model]!
  const reach = Math.max(...hull.map(([px, , pz]) => Math.hypot(px, pz))) * 2
  const height = Math.max(...hull.map(([, py]) => py))
  const scale = size / reach
  const yaw = random() * Math.PI * 2
  // 斜面で低い側が宙に浮かないよう、周囲で最も低い地面に合わせる
  const ground = cliff ? terrain.heightAt(x, z) : Math.min(...Array.from({ length: 8 }, (_, i) => {
    const angle = (i / 8) * Math.PI * 2
    return terrain.heightAt(x + Math.sin(angle) * size * 0.36, z + Math.cos(angle) * size * 0.36)
  }))
  const position = { x, y: ground - height * scale * sink, z }
  return { model, position, yaw, scale, points: transformPoints(hull, position, yaw, scale) }
}

function transformPoints (points: readonly Vec3Tuple[], position: Vec3, yaw: number, scale: number): Float32Array {
  const out = new Float32Array(points.length * 3)
  points.forEach(([px, py, pz], i) => {
    const point = localToWorld([px * scale, py * scale, pz * scale], position, yaw)
    out.set([point.x, point.y, point.z], i * 3)
  })
  return out
}

/** 斜路のくさび形の頂点。下端2点、上端の底面2点、上端2点の順 */
export function createRampPoints (ramp: RampSpec, groundY: number): Float32Array {
  const w = ramp.width / 2
  const l = ramp.length / 2
  return transformPoints(
    [[-w, 0, -l], [w, 0, -l], [-w, 0, l], [w, 0, l], [-w, ramp.height, l], [w, ramp.height, l]],
    { x: ramp.x, y: groundY, z: ramp.z }, ramp.yaw, 1
  )
}

export function buildWorldColliders (physics: PhysicsWorld, terrain: Terrain, layout: WorldLayout): void {
  physics.addHeightfield(terrain.segments, terrain.size, terrain.heights)

  for (const block of layout.blocks) {
    const y = (block.base ?? terrain.heightAt(block.x, block.z)) + block.height / 2
    physics.addBox(
      { x: block.x, y, z: block.z },
      { x: block.width, y: block.height, z: block.depth },
      block.yaw
    )
  }

  const { ruins, torches } = terrain.county
  const { torch, forests } = WORLD
  if (ruins) physics.addConvexHull(createRampPoints(ruins.ramp, terrain.heightAt(ruins.ramp.x, ruins.ramp.z)))
  for (const pillar of ruins?.pillars ?? []) {
    const y = terrain.heightAt(pillar.x, pillar.z) + pillar.height / 2
    physics.addCylinder({ x: pillar.x, y, z: pillar.z }, pillar.radius, pillar.height)
  }
  for (const point of torches) {
    const y = terrain.heightAt(point.x, point.z) + torch.height / 2
    physics.addCylinder({ x: point.x, y, z: point.z }, torch.poleRadius * 2, torch.height, true)
  }
  const { sites, furnishings, masonry, chests, tablets, bridge } = layout
  for (const object of [...Object.values(sites).flat(), ...furnishings, ...masonry, ...chests, ...tablets, ...bridge.slice(0, 1)]) addSolid(physics, object)
  for (const { furniture } of layout.rooms) if (furniture) addSolid(physics, furniture, true)
  for (const tree of layout.trees) {
    const height = forests.colliderHeight * tree.scale
    physics.addCylinder({ x: tree.x, y: tree.y + height / 2, z: tree.z }, forests.trunkRadius * tree.scale, height)
  }
  for (const rock of layout.rocks) physics.addConvexHull(rock.points)

  // 岩壁を越えた場合に備えた外周の見えない壁
  const half = terrain.size / 2 - 1
  const wallHeight = 240
  for (const sign of [-1, 1]) {
    physics.addBox({ x: sign * half, y: 0, z: 0 }, { x: 1, y: wallHeight, z: terrain.size })
    physics.addBox({ x: 0, y: 0, z: sign * half }, { x: terrain.size, y: wallHeight, z: 1 })
  }
}

/** thin の物は、人は止まるがカメラと視線は遮らない */
function addSolid (physics: PhysicsWorld, { model, position, yaw, scale, solid }: PlacedObject, thin = WORLD.thinModels.includes(model)): void {
  if (!solid) return
  const at = (x: number, y: number, z: number) => localToWorld([x * scale, y * scale, z * scale], position, yaw)
  for (const [x, y, z, width, height, depth, turn] of solid.boxes ?? []) {
    physics.addBox(at(x!, y!, z!), { x: width! * scale, y: height! * scale, z: depth! * scale }, wrapAngle(yaw + turn!), thin)
  }
  for (const [x, y, z, radius, height] of solid.cylinders ?? []) {
    physics.addCylinder(at(x!, y!, z!), radius! * scale, height! * scale, thin)
  }
  for (const hull of solid.hulls ?? []) physics.addConvexHull(transformPoints(hull, position, yaw, scale))
  for (const [x0, y0, z0, x1, y1, z1, radius] of solid.bars ?? []) physics.addBar(at(x0!, y0!, z0!), at(x1!, y1!, z1!), radius! * scale)
}
