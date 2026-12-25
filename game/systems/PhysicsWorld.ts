import RAPIER from '@dimforge/rapier3d-compat'
import type { Vec3 } from '../types'

/** 下位16ビットが衝突相手、上位16ビットが所属 */
const WORLD_GROUP = 0x0001
const CHARACTER_GROUP = 0x0002
/** 松明の柱など、人は止まるがカメラと視線は遮らない細い物 */
const THIN_GROUP = 0x0004
const THIN_FILTER = ((THIN_GROUP << 16) | 0xffff) >>> 0
const CHARACTER_FILTER = (CHARACTER_GROUP << 16) | WORLD_GROUP | THIN_GROUP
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

  addCylinder (center: Vec3, radius: number, height: number, thin = false): void {
    const desc = RAPIER.ColliderDesc.cylinder(height / 2, radius).setTranslation(center.x, center.y, center.z)
    if (thin) desc.setCollisionGroups(THIN_FILTER)
    this.raw.createCollider(desc)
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

  /** 2点間を地形や構造物が遮っていないか */
  hasLineOfSight (from: Vec3, to: Vec3): boolean {
    const direction = { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z }
    return this.raw.castRay(new RAPIER.Ray(from, direction), 1, true, undefined, WORLD_ONLY) === null
  }

  dispose (): void {
    this.raw.free()
  }
}
