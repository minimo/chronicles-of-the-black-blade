import { HOUND } from '../../data/hound'
import { avoidObstacles } from '../ai/perception'
import { clamp, lerp, smoothstep, wrapAngle } from '../core/math'
import type { Vec3 } from '../types'
import type { EnemyState, Hurtbox, Strike } from './Enemy'
import { EnemyBase, type EnemyEnvironment, type Quarry } from './EnemyBase'

/** 野犬。周囲を回って隙をうかがい、身を沈めてから飛びかかる */
export class Hound extends EnemyBase {
  readonly kind = 'hound'
  private circleDirection = 1

  constructor (environment: EnemyEnvironment, home: Vec3, yaw: number | null) {
    super(environment, home, yaw, HOUND)
  }

  protected override begin (state: EnemyState): void {
    if (state === 'alert' || state === 'attack') this.emit({ type: 'growl', kind: 'hound', position: this.body.position })
    if (state !== 'circle') return
    this.stateLimit = lerp(HOUND.circle.minTime, HOUND.circle.maxTime, this.random())
    this.circleDirection = this.random() < 0.5 ? -1 : 1
  }

  protected fight (dt: number, quarry: Quarry): void {
    const { player, distance, direction } = quarry
    switch (this.state) {
      case 'alert':
        this.drive(dt, 0, 0, direction)
        if (this.stateTime >= HOUND.alert) this.enter('chase')
        break
      case 'chase':
        this.run(dt, direction, HOUND.chase.speed)
        if (distance > HOUND.sight.loseDistance) this.enter('idle')
        else if (distance < HOUND.chase.stopDistance && this.sees(player)) this.enter('circle')
        break
      case 'circle':
        this.circle(dt, quarry)
        break
      case 'attack':
        this.lunge(dt, direction)
        break
      default:
        this.drive(dt, 0, 0, this.body.yaw)
        if (this.stateTime >= this.stateLimit) this.enter('circle')
    }
  }

  private circle (dt: number, { player, distance, direction, mayAttack }: Quarry): void {
    const { radius, speed, retreatSpeed, giveUpDistance, attackAngle } = HOUND.circle
    const ready = this.stateTime >= this.stateLimit && mayAttack
    // 接線方向へ回りながら、間合いを一定に保つ
    const error = clamp((distance - radius) * 0.9, -1, 1)
    const tangent = direction + (Math.PI / 2) * this.circleDirection
    const heading = ready
      ? direction
      : Math.atan2(Math.sin(tangent) + Math.sin(direction) * error, Math.cos(tangent) + Math.cos(direction) * error)
    const clear = avoidObstacles(this.physics, this.body.position, heading, HOUND.avoidance.probe, [])
    if (clear !== heading) this.circleDirection *= -1
    this.run(dt, heading, lerp(speed, retreatSpeed, Math.max(0, -error)))
    // 体は進む方向を向いているが、頭は主人公へ向けたまま目を離さない
    if (distance > giveUpDistance || !this.sees(player, direction)) this.enter('chase')
    else if (ready && Math.abs(wrapAngle(direction - this.body.yaw)) < attackAngle) this.enter('attack')
  }

  private lunge (dt: number, direction: number): void {
    const { windup, trackUntil, activeTo, duration, distance } = HOUND.attack
    if (this.stateTime < trackUntil) this.body.turnToward(direction, HOUND.attackTurnRate * dt)
    if (this.passed(windup)) this.emit({ type: 'lunge', kind: 'hound', position: this.body.position })
    const progress = (time: number) => smoothstep(windup - 0.02, activeTo, time)
    this.step(dt, (progress(this.stateTime) - progress(this.previousStateTime)) * distance)
    if (this.stateTime >= duration) this.enter('circle')
  }

  protected die (): void {}

  hurtboxes (): Hurtbox[] {
    return HOUND.hurtboxes.map(({ part, from, to, radius, multiplier }) => ({
      part, radius, multiplier, from: this.toWorld(from), to: this.toWorld(to)
    }))
  }

  strikes (): Strike[] {
    const { windup, activeTo, biteOffset, biteRadius, damage, force } = HOUND.attack
    if (this.state !== 'attack' || this.strikeSpent || this.stateTime < windup || this.stateTime > activeTo) return []
    const bite = this.toWorld(biteOffset)
    return [{ from: bite, to: bite, radius: biteRadius, damage, force }]
  }
}
