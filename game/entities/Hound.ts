import { HOUND } from '../../data/hound'
import { avoidObstacles, canPerceive } from '../ai/perception'
import { clamp, lerp, localToWorld, smoothstep, wrapAngle } from '../core/math'
import type { CombatEvent } from '../systems/combatEvents'
import type { PhysicsWorld } from '../systems/PhysicsWorld'
import type { Vec3 } from '../types'
import { CharacterBody } from './CharacterBody'
import type { Enemy, EnemyContext, EnemyHit, Hurtbox, Strike } from './Enemy'

export type HoundState = 'idle' | 'patrol' | 'alert' | 'chase' | 'circle' | 'attack' | 'stagger' | 'dead'

export interface HoundPose {
  position: Vec3
  yaw: number
  speed: number
  state: HoundState
  stateTime: number
  staggerTime: number
  sinceHit: number
  /** 目で追っている相手の方角。追っていなければ null */
  lookYaw: number | null
  /** 左から打たれたか */
  hitFromLeft: boolean
}

/** 野犬。周囲を回って隙をうかがい、身を沈めてから飛びかかる */
export class Hound implements Enemy {
  readonly body: CharacterBody
  health: number = HOUND.maxHealth

  private state: HoundState = 'idle'
  private stateTime = 0
  private previousStateTime = 0
  /** 状態を抜けるまでの時間。状態ごとに意味が決まる */
  private stateLimit = 1
  private destination: Vec3
  private circleDirection = 1
  private velocityX = 0
  private velocityZ = 0
  private strikeSpent = false
  private sinceHit = Infinity
  private lookYaw: number | null = null
  private hitFromLeft = false

  constructor (
    private readonly physics: PhysicsWorld,
    private readonly home: Vec3,
    private readonly random: () => number,
    private readonly emit: (event: CombatEvent) => void
  ) {
    this.body = new CharacterBody(
      physics, home, random() * Math.PI * 2, HOUND.body.radius, HOUND.body.height, HOUND.impulseDamping
    )
    this.destination = home
  }

  get alive (): boolean {
    return this.state !== 'dead'
  }

  get attacking (): boolean {
    return this.state === 'attack'
  }

  get threatening (): boolean {
    return !['idle', 'patrol', 'dead'].includes(this.state)
  }

  /** 倒れてから再び現れるまでの時間が過ぎたか */
  get readyToRespawn (): boolean {
    return this.state === 'dead' && this.stateTime >= HOUND.respawnTime
  }

  hold (): void {
    this.body.beginStep()
    this.previousStateTime = this.stateTime
  }

  update (dt: number, context: EnemyContext): void {
    this.hold()
    this.stateTime += dt
    this.sinceHit += dt

    const { player } = context
    if (!player && this.threatening && this.state !== 'stagger') this.enter('idle')
    const { position } = this.body
    const dx = player ? player.x - position.x : 0
    const dz = player ? player.z - position.z : 0
    const distance = Math.hypot(dx, dz)
    const toPlayer = Math.atan2(dx, dz)
    this.lookYaw = player && this.threatening ? toPlayer : null

    switch (this.state) {
      case 'idle':
      case 'patrol':
        this.wander(dt, player)
        break

      case 'alert':
        this.drive(dt, 0, 0, toPlayer)
        if (this.stateTime >= HOUND.alert) this.enter('chase')
        break

      case 'chase':
        this.run(dt, toPlayer, HOUND.chase.speed)
        if (distance > HOUND.sight.loseDistance) this.enter('idle')
        else if (distance < HOUND.chase.stopDistance && this.sees(player)) this.enter('circle')
        break

      case 'circle': {
        const { radius, speed, retreatSpeed, giveUpDistance, attackAngle } = HOUND.circle
        const ready = this.stateTime >= this.stateLimit && context.mayAttack
        // 接線方向へ回りながら、間合いを一定に保つ
        const error = clamp((distance - radius) * 0.9, -1, 1)
        const tangent = toPlayer + (Math.PI / 2) * this.circleDirection
        const heading = ready
          ? toPlayer
          : Math.atan2(
            Math.sin(tangent) + Math.sin(toPlayer) * error,
            Math.cos(tangent) + Math.cos(toPlayer) * error
          )
        const clear = avoidObstacles(this.physics, position, heading, HOUND.avoidance.probe, [])
        if (clear !== heading) this.circleDirection *= -1
        this.run(dt, heading, lerp(speed, retreatSpeed, Math.max(0, -error)))
        // 体は進む方向を向いているが、頭は主人公へ向けたまま目を離さない
        if (distance > giveUpDistance || !this.sees(player, toPlayer)) this.enter('chase')
        else if (ready && Math.abs(wrapAngle(toPlayer - this.body.yaw)) < attackAngle) this.enter('attack')
        break
      }

      case 'attack':
        this.lunge(dt, toPlayer)
        break

      case 'stagger':
        this.drive(dt, 0, 0, this.body.yaw)
        if (this.stateTime >= this.stateLimit) this.enter(player ? 'circle' : 'idle')
        break

      case 'dead':
        this.drive(dt, 0, 0, this.body.yaw)
        break
    }
  }

  private enter (state: HoundState): void {
    this.state = state
    this.stateTime = 0
    this.previousStateTime = 0
    if (state === 'idle') this.stateLimit = lerp(HOUND.patrol.idleMin, HOUND.patrol.idleMax, this.random())
    if (state === 'patrol') this.chooseDestination()
    if (state === 'alert') this.emit({ type: 'growl', position: this.body.position })
    if (state === 'circle') {
      this.stateLimit = lerp(HOUND.circle.minTime, HOUND.circle.maxTime, this.random())
      this.circleDirection = this.random() < 0.5 ? -1 : 1
    }
    if (state === 'attack') {
      this.strikeSpent = false
      this.emit({ type: 'growl', position: this.body.position })
    }
  }

  private chooseDestination (): void {
    const angle = this.random() * Math.PI * 2
    const radius = this.random() * HOUND.patrol.radius
    this.destination = {
      x: this.home.x + Math.sin(angle) * radius, y: this.home.y, z: this.home.z + Math.cos(angle) * radius
    }
    this.stateLimit = 8
  }

  private sees (player: Vec3 | null, facing = this.body.yaw): boolean {
    return player !== null && canPerceive(this.physics, this.body.position, facing, player, HOUND.sight)
  }

  private wander (dt: number, player: Vec3 | null): void {
    if (this.sees(player)) return this.enter('alert')
    if (this.state === 'idle') {
      this.drive(dt, 0, 0, this.body.yaw)
      if (this.stateTime >= this.stateLimit) this.enter('patrol')
      return
    }
    const dx = this.destination.x - this.body.position.x
    const dz = this.destination.z - this.body.position.z
    if (Math.hypot(dx, dz) < 0.6 || this.stateTime > this.stateLimit) return this.enter('idle')
    this.run(dt, Math.atan2(dx, dz), HOUND.patrol.speed)
  }

  private lunge (dt: number, toPlayer: number): void {
    const { windup, trackUntil, activeTo, duration, distance } = HOUND.attack
    const time = this.stateTime
    if (time < trackUntil) this.body.turnToward(toPlayer, HOUND.attackTurnRate * dt)
    if (this.previousStateTime < windup && time >= windup) this.emit({ type: 'lunge', position: this.body.position })
    const progress = (t: number) => smoothstep(windup - 0.02, activeTo, t)
    const step = (progress(time) - progress(this.previousStateTime)) * distance
    this.velocityX = 0
    this.velocityZ = 0
    this.body.move(dt, (Math.sin(this.body.yaw) * step) / dt, (Math.cos(this.body.yaw) * step) / dt)
    if (time >= duration) this.enter('circle')
  }

  /** 障害物を避けながら、体の向きへ走る */
  private run (dt: number, heading: number, speed: number): void {
    const { probe, angles } = HOUND.avoidance
    const yaw = avoidObstacles(this.physics, this.body.position, heading, probe, angles)
    const alignment = Math.max(0.15, Math.cos(wrapAngle(yaw - this.body.yaw)))
    this.drive(
      dt, Math.sin(this.body.yaw) * speed * alignment, Math.cos(this.body.yaw) * speed * alignment, yaw
    )
  }

  private drive (dt: number, targetX: number, targetZ: number, facing: number): void {
    if (this.alive && this.state !== 'stagger') this.body.turnToward(facing, HOUND.turnRate * dt)
    const dx = targetX - this.velocityX
    const dz = targetZ - this.velocityZ
    const ratio = Math.min(1, (HOUND.acceleration * dt) / (Math.hypot(dx, dz) || 1))
    this.velocityX += dx * ratio
    this.velocityZ += dz * ratio
    this.body.move(dt, this.velocityX, this.velocityZ)
  }

  hurtboxes (): Hurtbox[] {
    const { position, yaw } = this.body
    return HOUND.hurtboxes.map(({ part, from, to, radius, multiplier }) => ({
      part, radius, multiplier,
      from: localToWorld(from, position, yaw),
      to: localToWorld(to, position, yaw)
    }))
  }

  strike (): Strike | null {
    const { windup, activeTo, biteOffset, biteRadius, damage } = HOUND.attack
    if (this.state !== 'attack' || this.strikeSpent) return null
    if (this.stateTime < windup || this.stateTime > activeTo) return null
    return { center: localToWorld(biteOffset, this.body.position, this.body.yaw), radius: biteRadius, damage }
  }

  consumeStrike (): void {
    this.strikeSpent = true
  }

  receiveHit ({ damage, stagger, direction, knockback }: EnemyHit): void {
    if (!this.alive) return
    this.health -= damage
    this.sinceHit = 0
    this.velocityX = 0
    this.velocityZ = 0
    const { yaw } = this.body
    // 左は +X。打撃が右向きなら、左から打たれている
    this.hitFromLeft = direction.x * Math.cos(yaw) - direction.z * Math.sin(yaw) < 0
    this.body.addImpulse(direction.x * knockback, direction.z * knockback)
    if (this.health <= 0) {
      this.enter('dead')
      this.emit({ type: 'houndDeath', position: this.body.position })
      return
    }
    this.enter('stagger')
    this.stateLimit = stagger
  }

  getPose (alpha: number): HoundPose {
    return {
      position: this.body.positionAt(alpha),
      yaw: this.body.yawAt(alpha),
      speed: this.body.speed,
      state: this.state,
      stateTime: lerp(this.previousStateTime, this.stateTime, alpha),
      staggerTime: this.stateLimit,
      sinceHit: this.sinceHit,
      lookYaw: this.lookYaw,
      hitFromLeft: this.hitFromLeft
    }
  }

  respawn (): void {
    this.health = HOUND.maxHealth
    this.sinceHit = Infinity
    this.velocityX = 0
    this.velocityZ = 0
    this.body.teleport(this.home, this.random() * Math.PI * 2)
    this.enter('idle')
  }

  dispose (): void {
    this.body.dispose()
  }
}
