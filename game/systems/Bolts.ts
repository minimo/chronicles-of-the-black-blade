import { MAGIC } from '../../data/magic'
import { closestSegmentPoints } from '../core/math'
import type { Enemy } from '../entities/Enemy'
import type { Vec3 } from '../types'
import type { CombatEvent } from './combatEvents'
import { Missile, toward } from './Missile'
import type { PhysicsWorld } from './PhysicsWorld'

const { bolt: BOLT } = MAGIC

class Bolt extends Missile {
  constructor (from: Vec3, direction: Vec3, readonly target: Enemy | null) {
    super(from, direction, BOLT.speed)
  }

  /** 直前の更新から進んだ分の軌跡 */
  get path (): [Vec3, Vec3] {
    return [this.previous, this.position]
  }
}

const aimAt = ({ body, markerHeight }: Enemy): Vec3 => {
  const { x, y, z } = body.position
  return { x, y: y + Math.min(BOLT.aimHeight, markerHeight * 0.55), z }
}

/** 主人公の撃つ魔力の弾丸。狙った敵へわずかに曲がり、壁や地面では弾ける */
export class Bolts {
  private bolts: Bolt[] = []

  constructor (private readonly physics: PhysicsWorld, private readonly emit: (event: CombatEvent) => void) {}

  get active (): readonly Bolt[] {
    return this.bolts
  }

  /** target がなければ、yaw の方向へまっすぐ飛ばす */
  launch (from: Vec3, yaw: number, target: Enemy | null): void {
    if (this.bolts.length >= BOLT.pool) return
    const direction = target ? toward(from, aimAt(target)) : { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) }
    this.bolts.push(new Bolt(from, direction, target))
    this.emit({ type: 'bolt', position: from })
  }

  hold (): void {
    this.bolts.forEach((bolt) => bolt.hold())
  }

  update (dt: number): void {
    for (const bolt of this.bolts) {
      bolt.hold()
      bolt.age += dt
      if (bolt.target?.alive) bolt.steer(aimAt(bolt.target), BOLT.turnRate * dt)
      const next = bolt.next(dt)
      if (bolt.age > BOLT.life || this.physics.sweepSphere(bolt.position, next, BOLT.radius * 0.5) < 1) bolt.spent = true
      else bolt.position = next
    }
  }

  /** 敵への命中を調べる。scale は与えるダメージの倍率 */
  resolve (enemies: readonly Enemy[], scale: number): void {
    for (const bolt of this.bolts) {
      if (bolt.spent) continue
      const [from, to] = bolt.path
      for (const enemy of enemies) {
        if (!enemy.alive) continue
        const touched = enemy.hurtboxes().filter((box) =>
          closestSegmentPoints(from, to, box.from, box.to).distance <= box.radius + BOLT.radius)
        if (touched.length === 0) continue
        const box = touched.reduce((best, item) => (item.multiplier > best.multiplier ? item : best))
        const length = Math.hypot(bolt.velocity.x, bolt.velocity.z) || 1
        const direction = { x: bolt.velocity.x / length, y: 0, z: bolt.velocity.z / length }
        const outcome = enemy.receiveHit({
          part: box.part, damage: BOLT.damage * scale * box.multiplier, stagger: BOLT.stagger, heavy: false, direction, knockback: BOLT.knockback
        })
        if (outcome !== 'hurt') this.emit({ type: outcome === 'deflected' ? 'deflect' : 'guard', position: bolt.position, direction })
        bolt.spent = true
        break
      }
    }
  }

  sweep (): void {
    if (!this.bolts.some((bolt) => bolt.spent)) return
    this.bolts.filter((bolt) => bolt.spent).forEach(({ position }) => this.emit({ type: 'boltBurst', position }))
    this.bolts = this.bolts.filter((bolt) => !bolt.spent)
  }

  clear (): void {
    this.bolts = []
  }
}
