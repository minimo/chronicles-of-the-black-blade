import type RAPIER from '@dimforge/rapier3d-compat'
import { DOOR } from '../../data/dwellings'
import { lerp, localToWorld, moveToward, smoothstep } from '../core/math'
import type { CombatEvent } from '../systems/combatEvents'
import type { PhysicsWorld } from '../systems/PhysicsWorld'
import type { Vec3 } from '../types'
import type { Doorway } from '../world/worldLayout'

/** 人が近づくと内側へ開き、離れると閉じる戸。閉じている間だけ、体とカメラを遮る */
export class Door {
  /** 0 で閉じ、1 で開ききる */
  private ratio = 0
  private previous = 0
  private open = false
  private readonly colliders: RAPIER.Collider[]

  constructor (physics: PhysicsWorld, readonly doorway: Doorway, private readonly emit: (event: CombatEvent) => void) {
    this.colliders = doorway.leaves.map(({ position, yaw, width, height }) => physics.addDoor(
      localToWorld([width / 2, height / 2, 0], position, yaw), { x: width, y: height, z: DOOR.thickness }, yaw
    ))
  }

  /** ヒットストップ中もこれを呼び、描画の揺れを防ぐ */
  hold (): void {
    this.previous = this.ratio
  }

  update (dt: number, visitors: readonly Vec3[]): void {
    this.hold()
    const { center } = this.doorway
    const limit = this.open ? DOOR.closeBeyond : DOOR.openWithin
    const open = visitors.some(({ x, y, z }) => Math.abs(y - center.y) < DOOR.reach && Math.hypot(x - center.x, z - center.z) < limit)
    if (open !== this.open) {
      this.open = open
      this.emit({ type: open ? 'openDoor' : 'closeDoor', position: { ...center, y: center.y + 1 } })
    }
    this.ratio = moveToward(this.ratio, open ? 1 : 0, dt / (open ? DOOR.openTime : DOOR.closeTime))
    const shut = this.ratio === 0
    for (const collider of this.colliders) if (collider.isEnabled() !== shut) collider.setEnabled(shut)
  }

  /** 戸板の開いた角度 (rad)。開き始めと閉じ際を緩める */
  angleAt (alpha: number): number {
    return smoothstep(0, 1, lerp(this.previous, this.ratio, alpha)) * DOOR.angle
  }

  get closed (): boolean {
    return this.ratio === 0
  }

  reset (): void {
    this.open = false
    this.ratio = this.previous = 0
    this.colliders.forEach((collider) => collider.setEnabled(true))
  }
}
