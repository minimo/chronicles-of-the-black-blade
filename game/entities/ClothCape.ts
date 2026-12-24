import { BufferGeometry, Float32BufferAttribute, Mesh, Quaternion, Vector3, type MeshStandardMaterial } from 'three'
import { PALETTE } from '../../data/rendering'
import type { Surface } from '../rendering/AssetLibrary'
import { createClothMaterial } from '../rendering/clothMaterial'

const COLUMNS = 12
const ROWS = 17
const LENGTH = 1.12
const TOP_WIDTH = 0.36
const BOTTOM_WIDTH = 0.86
/** 裾での画像の縦位置 */
const HEM = 2.2
const STEP = 1 / 90
const ITERATIONS = 7
const GRAVITY = -9.8
/** 1刻みごとに残る速さの割合。小さいほど空気に押されてなびく */
const AIR = 0.976
/** 体の移動に布が直接付いてくる割合。急な動きで布が跳ね上がるのを防ぐ */
const FOLLOW = 0.62
/** この距離を1度に動いたら、転移したとみなして形を作り直す */
const TELEPORT = 1.5

/** 背中の線から見て、布が前と上へはみ出してよい距離 (m)。腰より下は、脚の動きに合わせて緩める */
const FRONT_LIMIT = 0.05
const FRONT_LIMIT_BELOW = 0.16
const TOP_LIMIT = 0.12
/** はみ出した布を1刻みで戻す割合 */
const RETURN = 0.2

/** 布を留めた背中の向きと、腰の後ろの位置 */
export interface CapeFrame {
  back: Vector3
  up: Vector3
  waist: Vector3
}

/** 背負った盾。布はこの内側 (盾から見て +Z) に収まる */
export interface CapePlate {
  position: Vector3
  rotation: Quaternion
}

/**
 * 盾の内側の面 (m)。中央がくぼみ、slope の分だけ下ほど体へ寄り、下端へ向けて細くなる。
 * 布の点は数 cm おきにしかないため、点の間の面が盾を横切らないよう実物より広く厚く取る
 */
const PLATE = { halfWidth: 0.19, top: 0.42, bottom: -0.54, taperFrom: -0.08, center: 0.016, slope: 0.065, edge: 0.046 }
/** 盾の外へ出た布を1度に戻す距離 (m) */
const PLATE_STEP = 0.05

export interface CapeCollider {
  from: Vector3
  to: Vector3
  radius: number
}

/** 肩から垂れる布。格子の点を物理で動かし、体と地面から押し出す */
export class ClothCape {
  readonly object: Mesh<BufferGeometry, MeshStandardMaterial>
  private readonly points: Float32Array
  private readonly previous: Float32Array
  /** 背中側にある点は 1 */
  private readonly behind: Uint8Array
  private readonly links: { a: number, b: number, length: number, stiffness: number }[] = []
  private readonly anchors = Array.from({ length: COLUMNS + 1 }, () => new Vector3())
  private readonly lastAnchor = new Vector3()
  private readonly nearest = new Vector3()
  private readonly axis = new Vector3()
  private readonly plateInverse = new Quaternion()
  private time = 0
  private pending = 0
  private started = false

  constructor (cloth: Surface) {
    const count = (COLUMNS + 1) * (ROWS + 1)
    this.points = new Float32Array(count * 3)
    this.previous = new Float32Array(count * 3)
    this.behind = new Uint8Array(count).fill(1)
    const uvs: number[] = []
    const indices: number[] = []
    const at = (row: number, column: number) => row * (COLUMNS + 1) + column
    const widthAt = (row: number) => TOP_WIDTH + (BOTTOM_WIDTH - TOP_WIDTH) * (row / ROWS) ** 0.8
    const rowLength = LENGTH / ROWS
    for (let row = 0; row <= ROWS; row++) {
      for (let column = 0; column <= COLUMNS; column++) {
        uvs.push((column / COLUMNS) * 1.6, (row / ROWS) * HEM)
        const a = at(row, column)
        const spacing = widthAt(row) / COLUMNS
        if (column < COLUMNS) this.links.push({ a, b: at(row, column + 1), length: spacing, stiffness: 1 })
        if (row < ROWS) this.links.push({ a, b: at(row + 1, column), length: rowLength, stiffness: 1 })
        if (row < ROWS - 1) this.links.push({ a, b: at(row + 2, column), length: rowLength * 2, stiffness: 0.25 })
        if (row < ROWS && column < COLUMNS) {
          const b = at(row + 1, column)
          indices.push(a, b, a + 1, a + 1, b, b + 1)
          this.links.push({ a, b: b + 1, length: Math.hypot(spacing, rowLength), stiffness: 0.4 })
          this.links.push({ a: a + 1, b, length: Math.hypot(spacing, rowLength), stiffness: 0.4 })
        }
      }
    }
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(this.points, 3))
    geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    this.object = new Mesh(geometry, createClothMaterial(cloth, { color: PALETTE.cape, hem: HEM }))
    this.object.castShadow = true
    this.object.receiveShadow = true
    this.object.frustumCulled = false
  }

  /** place は肩の線に沿った -1〜1 の位置を、ワールド座標へ変える */
  update (
    dt: number, place: (side: number, out: Vector3) => void, body: CapeFrame, colliders: CapeCollider[], groundY: number, plate: CapePlate | null
  ): void {
    this.anchors.forEach((anchor, column) => place((column / COLUMNS) * 2 - 1, anchor))
    const middle = this.anchors[COLUMNS / 2]!
    if (!this.started || middle.distanceTo(this.lastAnchor) > TELEPORT) this.settle(body.back)
    this.pending = Math.min(this.pending + dt, STEP * 5)
    const steps = Math.floor(this.pending / STEP)
    const from = this.lastAnchor.clone()
    if (steps > 0) this.carry(middle.clone().sub(from).multiplyScalar(FOLLOW))
    for (let i = 1; i <= steps; i++) {
      // 速く動いても布が跳ねないよう、留め具の動きを刻みに分ける
      const shift = middle.clone().sub(from).multiplyScalar(i / steps - 1)
      this.step(shift, body, colliders, groundY, plate)
    }
    this.pending -= steps * STEP
    if (steps > 0) this.lastAnchor.copy(middle)
    const { position } = this.object.geometry.attributes
    ;(position!.array as Float32Array).set(this.points)
    position!.needsUpdate = true
    this.object.geometry.computeVertexNormals()
  }

  dispose (): void {
    this.object.geometry.dispose()
    this.object.material.dispose()
  }

  private settle (back: Vector3): void {
    for (let row = 0; row <= ROWS; row++) {
      for (let column = 0; column <= COLUMNS; column++) {
        const anchor = this.anchors[column]!
        const i = (row * (COLUMNS + 1) + column) * 3
        this.points[i] = anchor.x + back.x * row * 0.012
        this.points[i + 1] = anchor.y - (row / ROWS) * LENGTH * 0.98
        this.points[i + 2] = anchor.z + back.z * row * 0.012
      }
    }
    this.previous.set(this.points)
    this.lastAnchor.copy(this.anchors[COLUMNS / 2]!)
    this.started = true
  }

  private carry (offset: Vector3): void {
    for (const values of [this.points, this.previous]) {
      for (let i = 0; i < values.length; i += 3) {
        values[i] = values[i]! + offset.x
        values[i + 1] = values[i + 1]! + offset.y
        values[i + 2] = values[i + 2]! + offset.z
      }
    }
  }

  private step (shift: Vector3, body: CapeFrame, colliders: CapeCollider[], groundY: number, plate: CapePlate | null): void {
    const { points, previous } = this
    const { back } = body
    this.time += STEP
    const gust = 0.6 + Math.sin(this.time * 0.9) * 0.4 + Math.sin(this.time * 2.3) * 0.25
    for (let i = (COLUMNS + 1) * 3, n = COLUMNS + 1; i < points.length; i += 3, n++) {
      const flutter = Math.sin(this.time * 3.7 + n * 0.45) * 0.5
      const force = [
        back.x * 0.4 + (gust + flutter) * 0.6, GRAVITY, back.z * 0.4 + (gust * 0.6 + flutter) * 0.5
      ]
      for (let k = 0; k < 3; k++) {
        const value = points[i + k]!
        const velocity = Math.max(-0.09, Math.min(0.09, (value - previous[i + k]!) * AIR))
        previous[i + k] = value
        points[i + k] = value + velocity + force[k]! * STEP * STEP
      }
    }
    for (let column = 0; column <= COLUMNS; column++) {
      const anchor = this.anchors[column]!
      points[column * 3] = anchor.x + shift.x
      points[column * 3 + 1] = anchor.y + shift.y
      points[column * 3 + 2] = anchor.z + shift.z
    }
    this.keepBehind(body, shift)
    for (let round = 0; round < ITERATIONS; round++) {
      for (const link of this.links) this.relax(link.a, link.b, link.length, link.stiffness)
      if (plate && round % 2 === 0) this.keepUnder(plate, shift)
      if (round % 2 === 0) this.pushOut(colliders, groundY)
    }
    this.pushOut(colliders, groundY)
    // 体と盾の両方に挟まれた布は盾を優先する。体へ沈んだ分は盾に隠れて見えない
    if (plate) this.keepUnder(plate, shift)
  }

  /** 回転や跳躍で体の前や頭の上へ回り込んだ布を、勢いを与えずに背中側へ戻す */
  private keepBehind ({ back, up, waist }: CapeFrame, shift: Vector3): void {
    const { points, previous } = this
    const middle = this.nearest.copy(this.anchors[COLUMNS / 2]!).add(shift)
    const spine = this.axis.copy(waist).add(shift).sub(middle)
    const spineBack = spine.dot(back)
    const spineLength = Math.max(0.1, -spine.dot(up))
    for (let i = (COLUMNS + 1) * 3; i < points.length; i += 3) {
      const x = points[i]! - middle.x
      const y = points[i + 1]! - middle.y
      const z = points[i + 2]! - middle.z
      const height = x * up.x + y * up.y + z * up.z
      // 前かがみでは腰が首より後ろにあるため、首と腰を結ぶ線を基準にする
      const depth = Math.max(0, -height / spineLength)
      const limit = spineBack * Math.min(1, depth) - FRONT_LIMIT - Math.max(0, depth - 1) * FRONT_LIMIT_BELOW
      const front = Math.max(0, limit - (x * back.x + y * back.y + z * back.z)) * RETURN
      const over = Math.max(0, height - TOP_LIMIT) * RETURN
      this.behind[i / 3] = front === 0 ? 1 : 0
      if (front === 0 && over === 0) continue
      for (const values of [points, previous]) {
        values[i] = values[i]! + back.x * front - up.x * over
        values[i + 1] = values[i + 1]! + back.y * front - up.y * over
        values[i + 2] = values[i + 2]! + back.z * front - up.z * over
      }
    }
  }

  /** 背負った盾の外へ膨らんだ布を、盾と体の間へ戻す */
  private keepUnder ({ position, rotation }: CapePlate, shift: Vector3): void {
    const { points, nearest: local } = this
    const inverse = this.plateInverse.copy(rotation).invert()
    const inward = this.axis.set(0, 0, 1).applyQuaternion(rotation)
    for (let i = (COLUMNS + 1) * 3; i < points.length; i += 3) {
      local.set(points[i]!, points[i + 1]!, points[i + 2]!).sub(position).sub(shift).applyQuaternion(inverse)
      if (local.y > PLATE.top || local.y < PLATE.bottom) continue
      const taper = Math.min(1, (local.y - PLATE.bottom) / (PLATE.taperFrom - PLATE.bottom))
      const side = Math.abs(local.x) / (PLATE.halfWidth * Math.sqrt(taper) + 1e-6)
      if (side > 1) continue
      const center = PLATE.center - PLATE.slope * local.y
      const depth = center + (PLATE.edge - center) * side * side - local.z
      if (depth <= 0) continue
      // 直前の位置は動かさない。外へ向かう勢いも一緒に消え、体に押されても布に力が溜まらない
      const push = Math.min(depth, PLATE_STEP)
      points[i] = points[i]! + inward.x * push
      points[i + 1] = points[i + 1]! + inward.y * push
      points[i + 2] = points[i + 2]! + inward.z * push
    }
  }

  private relax (a: number, b: number, length: number, stiffness: number): void {
    const { points } = this
    const i = a * 3
    const j = b * 3
    const dx = points[j]! - points[i]!
    const dy = points[j + 1]! - points[i + 1]!
    const dz = points[j + 2]! - points[i + 2]!
    const distance = Math.hypot(dx, dy, dz) || 1e-6
    const fixedA = a <= COLUMNS
    const fixedB = b <= COLUMNS
    if (fixedA && fixedB) return
    const push = ((distance - length) / distance) * stiffness
    const shareA = fixedA ? 0 : fixedB ? 1 : 0.5
    const shareB = 1 - shareA
    points[i] = points[i]! + dx * push * shareA
    points[i + 1] = points[i + 1]! + dy * push * shareA
    points[i + 2] = points[i + 2]! + dz * push * shareA
    points[j] = points[j]! - dx * push * shareB
    points[j + 1] = points[j + 1]! - dy * push * shareB
    points[j + 2] = points[j + 2]! - dz * push * shareB
  }

  private pushOut (colliders: CapeCollider[], groundY: number): void {
    const { points } = this
    for (let i = (COLUMNS + 1) * 3; i < points.length; i += 3) {
      for (const { from, to, radius } of colliders) {
        // 前へ回り込んだ布は、体に引っかからず背中へ戻れるようにする
        if (!this.behind[i / 3]) break
        this.axis.copy(to).sub(from)
        this.nearest.set(points[i]! - from.x, points[i + 1]! - from.y, points[i + 2]! - from.z)
        const t = Math.max(0, Math.min(1, this.nearest.dot(this.axis) / (this.axis.lengthSq() || 1)))
        this.nearest.addScaledVector(this.axis, -t)
        const distance = this.nearest.length()
        if (distance >= radius || distance < 1e-5) continue
        const push = (radius - distance) / distance
        points[i] = points[i]! + this.nearest.x * push
        points[i + 1] = points[i + 1]! + this.nearest.y * push
        points[i + 2] = points[i + 2]! + this.nearest.z * push
      }
      if (points[i + 1]! < groundY + 0.02) points[i + 1] = groundY + 0.02
    }
  }
}
