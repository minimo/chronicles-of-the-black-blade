import { ORB } from '../../data/wraith'
import type { Strike, StrikeSource } from '../entities/Enemy'
import type { Vec3 } from '../types'
import type { CombatEvent } from './combatEvents'
import { Missile, toward } from './Missile'
import type { PhysicsWorld } from './PhysicsWorld'

const raise = ({ x, y, z }: Vec3): Vec3 => ({ x, y: y + ORB.aimHeight, z })

/** 亡霊の放った魔力の塊 */
class Orb extends Missile implements StrikeSource {
  /** 進んできた側。盾で受けられる向きと、押される向きになる */
  get origin (): Vec3 {
    const { position, velocity } = this
    return { x: position.x - velocity.x, y: position.y, z: position.z - velocity.z }
  }

  strikes (): Strike[] {
    const { radius, damage, force } = ORB
    return this.spent ? [] : [{ from: this.previous, to: this.position, radius, damage, force }]
  }

  consumeStrike (): void {
    this.spent = true
  }

  recoil (): void {}

  /** 弾かれても、放った亡霊は離れているためよろけない */
  reel (): void {}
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
    this.orbs.push(new Orb(from, toward(from, raise(target)), ORB.speed))
    this.emit({ type: 'orb', position: from })
  }

  hold (): void {
    this.orbs.forEach((orb) => orb.hold())
  }

  update (dt: number, target: Vec3 | null): void {
    for (const orb of this.orbs) {
      orb.hold()
      orb.age += dt
      // 近づくまでは、進む向きを少しずつ主人公へ曲げる
      if (target && toward(orb.position, raise(target)).distance >= ORB.commitDistance) orb.steer(raise(target), ORB.turnRate * dt)
      const next = orb.next(dt)
      if (orb.age > ORB.life || this.physics.sweepSphere(orb.position, next, ORB.radius * 0.5) < 1) orb.spent = true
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
}
