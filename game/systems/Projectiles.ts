import { ORB } from '../../data/wraith'
import { clamp, lerp } from '../core/math'
import type { Strike, StrikeSource } from '../entities/Enemy'
import type { Vec3 } from '../types'
import type { CombatEvent } from './combatEvents'
import type { PhysicsWorld } from './PhysicsWorld'

/** 飛んでいく魔力の塊 */
class Orb implements StrikeSource {
  age = 0
  spent = false
  private previous: Vec3

  constructor (public position: Vec3, public velocity: Vec3) {
    this.previous = position
  }

  /** 進んできた側。盾で受けられる向きと、押される向きになる */
  get origin (): Vec3 {
    const { position, velocity } = this
    return { x: position.x - velocity.x, y: position.y, z: position.z - velocity.z }
  }

  hold (): void {
    this.previous = this.position
  }

  strikes (): Strike[] {
    const { radius, damage, force } = ORB
    return this.spent ? [] : [{ from: this.previous, to: this.position, radius, damage, force }]
  }

  consumeStrike (): void {
    this.spent = true
  }

  recoil (): void {}

  positionAt (alpha: number): Vec3 {
    const { previous, position } = this
    return {
      x: lerp(previous.x, position.x, alpha), y: lerp(previous.y, position.y, alpha), z: lerp(previous.z, position.z, alpha)
    }
  }
}

/** 亡霊の放った魔力の塊を動かす。壁や地面に当たれば弾けて消える */
export class Projectiles {
  private orbs: Orb[] = []

  constructor (private readonly physics: PhysicsWorld, private readonly emit: (event: CombatEvent) => void) {}

  get active (): readonly Orb[] {
    return this.orbs
  }

  launch (from: Vec3, target: Vec3): void {
    if (this.orbs.length >= ORB.pool) return
    this.orbs.push(new Orb(from, scale(toward(from, target), ORB.speed)))
    this.emit({ type: 'orb', position: from })
  }

  hold (): void {
    this.orbs.forEach((orb) => orb.hold())
  }

  update (dt: number, target: Vec3 | null): void {
    for (const orb of this.orbs) {
      orb.hold()
      orb.age += dt
      if (target) this.steer(orb, target, dt)
      const { position, velocity } = orb
      const next = { x: position.x + velocity.x * dt, y: position.y + velocity.y * dt, z: position.z + velocity.z * dt }
      if (orb.age > ORB.life || this.physics.sweepSphere(position, next, ORB.radius * 0.5) < 1) orb.spent = true
      else orb.position = next
    }
  }

  /** 当たったものと消えたものを片付ける。命中の判定の後に呼ぶ */
  sweep (): void {
    if (!this.orbs.some((orb) => orb.spent)) return
    this.orbs.filter((orb) => orb.spent).forEach(({ position }) => this.emit({ type: 'orbBurst', position }))
    this.orbs = this.orbs.filter((orb) => !orb.spent)
  }

  clear (): void {
    this.orbs = []
  }

  /** 近づくまでは、進む向きを少しずつ主人公へ曲げる */
  private steer (orb: Orb, target: Vec3, dt: number): void {
    const wanted = toward(orb.position, target)
    if (wanted.distance < ORB.commitDistance) return
    const current = scale(orb.velocity, 1 / ORB.speed)
    const angle = Math.acos(clamp(current.x * wanted.x + current.y * wanted.y + current.z * wanted.z, -1, 1))
    if (angle < 1e-3) return
    const t = Math.min(1, (ORB.turnRate * dt) / angle)
    const mixed = { x: lerp(current.x, wanted.x, t), y: lerp(current.y, wanted.y, t), z: lerp(current.z, wanted.z, t) }
    orb.velocity = scale(mixed, ORB.speed / Math.hypot(mixed.x, mixed.y, mixed.z))
  }
}

function toward (from: Vec3, target: Vec3): Vec3 & { distance: number } {
  const dx = target.x - from.x
  const dy = target.y + ORB.aimHeight - from.y
  const dz = target.z - from.z
  const distance = Math.hypot(dx, dy, dz) || 1
  return { x: dx / distance, y: dy / distance, z: dz / distance, distance }
}

const scale = ({ x, y, z }: Vec3, by: number): Vec3 => ({ x: x * by, y: y * by, z: z * by })
