import RAPIER from '@dimforge/rapier3d-compat'
import type { Vec3 } from '../types'

/** 下位16ビットが衝突相手、上位16ビットが所属 */
const WORLD_GROUP = 0x0001
const CHARACTER_GROUP = 0x0002
/** 松明の柱など、人は止まるがカメラと視線は遮らない細い物 */
const THIN_GROUP = 0x0004
const THIN_FILTER = ((THIN_GROUP << 16) | 0xffff) >>> 0
const CHARACTER_FILTER = (CHARACTER_GROUP << 16) | WORLD_GROUP | THIN_GROUP
/** 道探しだけが名乗る所属。戸はこれを相手にしないため、閉じていても通れるとみなされる */
const PATH_GROUP = 0x0008
const DOOR_FILTER = ((WORLD_GROUP << 16) | (0xffff & ~PATH_GROUP)) >>> 0
const PATH_ONLY = ((PATH_GROUP << 16) | WORLD_GROUP | THIN_GROUP) >>> 0
/** 固定の地形と構造物だけを調べるクエリ用 */
export const WORLD_ONLY = (0xffff << 16 | WORLD_GROUP) >>> 0

const IDENTITY = { x: 0, y: 0, z: 0, w: 1 }

/** Rapier の生成、固定コライダーの登録、形状クエリをまとめる */
export class PhysicsWorld {
  private constructor (readonly raw: RAPIER.World) {}

  static async create (timestep: number): Promise<PhysicsWorld> {
    await RAPIER.init()
    // 主人公はキネマティック制御で、重力は移動ロジック側で扱う
    const world = new RAPIER.World({ x: 0, y: 0, z: 0 })
    world.timestep = timestep
    return new PhysicsWorld(world)
  }

  addBox (center: Vec3, size: Vec3, yaw = 0, thin = false): RAPIER.Collider {
    const desc = RAPIER.ColliderDesc.cuboid(size.x / 2, size.y / 2, size.z / 2)
      .setTranslation(center.x, center.y, center.z)
      .setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) })
    if (thin) desc.setCollisionGroups(THIN_FILTER)
    return this.raw.createCollider(desc)
  }

  /** 人が近づくと開く戸板 */
  addDoor (center: Vec3, size: Vec3, yaw: number): RAPIER.Collider {
    const collider = this.addBox(center, size, yaw)
    collider.setCollisionGroups(DOOR_FILTER)
    return collider
  }

  addCylinder (center: Vec3, radius: number, height: number, thin = false): void {
    const desc = RAPIER.ColliderDesc.cylinder(height / 2, radius).setTranslation(center.x, center.y, center.z)
    if (thin) desc.setCollisionGroups(THIN_FILTER)
    this.raw.createCollider(desc)
  }

  /** 手すりなどの細い棒。人は止まるが、カメラと視線は遮らない */
  addBar (from: Vec3, to: Vec3, radius: number): void {
    const along = { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z }
    const length = Math.hypot(along.x, along.y, along.z)
    // +Y を棒の向きへ回す。真下を向く棒は、両端を入れ替えて渡す
    const w = 1 + along.y / length
    const scale = 1 / Math.hypot(along.z / length, along.x / length, w)
    this.raw.createCollider(
      RAPIER.ColliderDesc.capsule(length / 2, radius)
        .setTranslation((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2)
        .setRotation({ x: (along.z / length) * scale, y: 0, z: (-along.x / length) * scale, w: w * scale })
        .setCollisionGroups(THIN_FILTER)
    )
  }

  addConvexHull (points: Float32Array): void {
    const desc = RAPIER.ColliderDesc.convexHull(points)
    if (!desc) throw new Error('凸包コライダーを生成できませんでした')
    this.raw.createCollider(desc)
  }

  /** heights は x 方向を外側、z 方向を内側とする (segments + 1)^2 個の配列 */
  addHeightfield (segments: number, size: number, heights: Float32Array): void {
    this.raw.createCollider(
      RAPIER.ColliderDesc.heightfield(
        segments,
        segments,
        heights,
        { x: size, y: 1, z: size },
        RAPIER.HeightFieldFlags.FIX_INTERNAL_EDGES
      )
    )
  }

  addCharacter (center: Vec3, radius: number, height: number): {
    body: RAPIER.RigidBody
    collider: RAPIER.Collider
  } {
    const body = this.raw.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(center.x, center.y, center.z)
    )
    const collider = this.raw.createCollider(
      RAPIER.ColliderDesc.capsule(height / 2 - radius, radius).setCollisionGroups(CHARACTER_FILTER),
      body
    )
    return { body, collider }
  }

  step (): void {
    this.raw.step()
  }

  /** 球を from から to へ動かし、最初に衝突するまでの割合 [0, 1] を返す */
  sweepSphere (from: Vec3, to: Vec3, radius: number): number {
    const velocity = { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z }
    const hit = this.raw.castShape(
      from, IDENTITY, velocity, new RAPIER.Ball(radius),
      0, 1, true, undefined, WORLD_ONLY
    )
    return hit ? hit.time_of_impact : 1
  }

  /** 真下へのレイキャストで地表の高さを返す */
  groundHeight (x: number, z: number, fromY: number): number | null {
    const hit = this.raw.castRay(new RAPIER.Ray({ x, y: fromY, z }, { x: 0, y: -1, z: 0 }), 200, true, undefined, WORLD_ONLY)
    return hit ? fromY - hit.timeOfImpact : null
  }

  /** 真下の足場の高さ。家具の上も含み、戸板は無視する */
  floorHeight (x: number, z: number, fromY: number): number | null {
    const hit = this.raw.castRay(new RAPIER.Ray({ x, y: fromY, z }, { x: 0, y: -1, z: 0 }), 200, true, undefined, PATH_ONLY)
    return hit ? fromY - hit.timeOfImpact : null
  }

  /** 足元を foot とする円柱が、地形や構造物にぶつからずに収まるか。戸板は無視する */
  isRoomFor (foot: Vec3, radius: number, height: number): boolean {
    const center = { x: foot.x, y: foot.y + height / 2, z: foot.z }
    return this.raw.intersectionWithShape(center, IDENTITY, new RAPIER.Cylinder(height / 2, radius), undefined, PATH_ONLY) === null
  }

  /** 2点間を地形や構造物が遮っていないか */
  hasLineOfSight (from: Vec3, to: Vec3): boolean {
    const direction = { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z }
    return this.raw.castRay(new RAPIER.Ray(from, direction), 1, true, undefined, WORLD_ONLY) === null
  }

  dispose (): void {
    this.raw.free()
  }
}
