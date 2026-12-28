import type { EnemyKind } from '../../data/world'
import { avoidObstacles, canPerceive, type Sight } from '../ai/perception'
import { lerp, localToWorld, wrapAngle } from '../core/math'
import type { CombatEvent } from '../systems/combatEvents'
import type { PhysicsWorld } from '../systems/PhysicsWorld'
import type { Vec3, Vec3Tuple } from '../types'
import { CharacterBody } from './CharacterBody'
import type { Enemy, EnemyContext, EnemyHit, EnemyHitResult, EnemyPose, EnemyState, Hurtbox, Strike } from './Enemy'

/** これより少ない体力は、計算の端数とみなす */
const TRACE = 1e-6

/** どの敵にも共通する調整値 */
export interface EnemySettings {
  maxHealth: number
  body: { radius: number, height: number }
  sight: Sight & { loseDistance: number }
  patrol: { radius: number, speed: number, idleMin: number, idleMax: number }
  acceleration: number
  turnRate: number
  impulseDamping: number
  avoidance: { probe: number, angles: readonly number[] }
  /** 倒れ始めてから、地面に横たわるまでの時間 (秒) */
  fallTime: number
  respawnTime: number
  /** 続けて hits 回よろめかされたら、踏みとどまって反撃する。recovery は数え直すまでの時間 (秒) */
  composure?: { hits: number, recovery: number }
  /** 攻撃を弾かれたとき、よろける時間 (秒) と押される強さ */
  reel: { duration: number, knockback: number }
  simultaneous: number
  markerHeight: number
}

export interface EnemyEnvironment {
  physics: PhysicsWorld
  random: () => number
  emit: (event: CombatEvent) => void
}

/** 主人公との位置関係 */
export interface Quarry {
  player: Vec3
  distance: number
  /** 主人公のいる方角 */
  direction: number
  mayAttack: boolean
  playerSwinging: boolean
}

/** 見失った後、1秒ごとに取り戻す体力の割合 */
const RECOVERY = 0.05
const CALM: readonly EnemyState[] = ['idle', 'patrol', 'dead']
/** 自分の意思で動けない状態 */
const HELPLESS: readonly EnemyState[] = ['stagger', 'guardBreak', 'reel', 'topple', 'dead']

/** 敵に共通する状態機械、移動、被弾の処理。待機と巡回はここで行い、戦い方は種類ごとに決める */
export abstract class EnemyBase implements Enemy {
  abstract readonly kind: EnemyKind
  readonly body: CharacterBody
  health: number

  protected state: EnemyState = 'idle'
  protected stateTime = 0
  protected previousStateTime = 0
  /** 状態を抜けるまでの時間。状態ごとに意味が決まる */
  protected stateLimit = 1
  protected move = ''
  protected velocityX = 0
  protected velocityZ = 0
  protected strikeSpent = false
  protected readonly random: () => number
  protected readonly emit: (event: CombatEvent) => void
  protected readonly physics: PhysicsWorld
  private destination: Vec3
  private sinceHit = Infinity
  private staggers = 0
  private lookYaw: number | null = null
  private hitFromLeft = false
  private absent = false

  constructor (
    environment: EnemyEnvironment, protected readonly home: Vec3, private readonly homeYaw: number | null,
    private readonly settings: EnemySettings
  ) {
    const { physics, random, emit } = environment
    this.physics = physics
    this.random = random
    this.emit = emit
    this.health = settings.maxHealth
    this.body = new CharacterBody(
      physics, home, homeYaw ?? random() * Math.PI * 2, settings.body.radius, settings.body.height, settings.impulseDamping
    )
    this.destination = home
  }

  get alive (): boolean {
    return this.state !== 'dead'
  }

  get present (): boolean {
    return !this.absent
  }

  get movable (): boolean {
    return this.alive
  }

  get solid (): boolean {
    return this.present && (this.alive || this.stateTime < this.settings.fallTime)
  }

  get attacking (): boolean {
    return this.state === 'attack'
  }

  get threatening (): boolean {
    return !CALM.includes(this.state)
  }

  get simultaneous (): number {
    return this.settings.simultaneous
  }

  get markerHeight (): number {
    return this.settings.markerHeight
  }

  get origin (): Vec3 {
    return this.body.position
  }

  /** 倒れてから再び現れるまでの時間が過ぎたか */
  get readyToRespawn (): boolean {
    return this.absent || (this.state === 'dead' && this.stateTime >= this.settings.respawnTime)
  }

  hold (): void {
    this.body.beginStep()
    this.previousStateTime = this.stateTime
  }

  rest (dt: number): void {
    this.hold()
    if (!this.alive) this.stateTime += dt
  }

  update (dt: number, { player, mayAttack, playerSwinging }: EnemyContext): void {
    this.hold()
    this.stateTime += dt
    this.sinceHit += dt
    if (this.sinceHit > (this.settings.composure?.recovery ?? 0)) this.staggers = 0
    const helpless = HELPLESS.includes(this.state)
    if (!player && this.threatening && !helpless) this.enter('idle')

    const { position } = this.body
    const dx = player ? player.x - position.x : 0
    const dz = player ? player.z - position.z : 0
    const direction = Math.atan2(dx, dz)
    this.lookYaw = player && this.threatening ? direction : null
    if (this.state === 'dead') this.drive(dt, 0, 0, this.body.yaw)
    else if (!this.threatening) this.wander(dt, player)
    else if (player) this.fight(dt, { player, distance: Math.hypot(dx, dz), direction, mayAttack, playerSwinging })
    else {
      this.drive(dt, 0, 0, this.body.yaw)
      if (this.stateTime >= this.stateLimit) this.enter('idle')
    }
  }

  /** 気付いた後の行動 */
  protected abstract fight (dt: number, quarry: Quarry): void
  protected abstract die (): void

  /** 今の動作が、攻撃を受けても止まらないか */
  protected get braced (): boolean {
    return false
  }

  /** 続けてよろめかされた後の反撃 */
  protected retaliate (): void {}

  /** 状態に入ったときの準備。種類ごとの状態はここに足す */
  protected begin (_state: EnemyState): void {}

  protected enter (state: EnemyState, move = ''): void {
    const { idleMin, idleMax } = this.settings.patrol
    this.state = state
    this.move = move
    this.stateTime = 0
    this.previousStateTime = 0
    this.strikeSpent = false
    if (state === 'idle') this.stateLimit = lerp(idleMin, idleMax, this.random())
    if (state === 'patrol') this.chooseDestination()
    this.begin(state)
  }

  /** この更新で time を通り過ぎたか */
  protected passed (time: number): boolean {
    return this.previousStateTime < time && this.stateTime >= time
  }

  protected sees (player: Vec3 | null, facing = this.body.yaw): boolean {
    return player !== null && canPerceive(this.physics, this.body.position, facing, player, this.settings.sight)
  }

  private chooseDestination (): void {
    const { radius, speed } = this.settings.patrol
    const angle = this.random() * Math.PI * 2
    const away = this.random() * radius
    this.destination = { x: this.home.x + Math.sin(angle) * away, y: this.home.y, z: this.home.z + Math.cos(angle) * away }
    // 追いかけて遠くへ来ていても、戻り切れるだけの時間を取る
    const { position } = this.body
    this.stateLimit = 4 + (Math.hypot(this.destination.x - position.x, this.destination.z - position.z) / speed) * 1.5
  }

  private wander (dt: number, player: Vec3 | null): void {
    this.health = Math.min(this.settings.maxHealth, this.health + this.settings.maxHealth * RECOVERY * dt)
    if (this.sees(player)) return this.enter('alert')
    if (this.state === 'idle') {
      this.drive(dt, 0, 0, this.body.yaw)
      if (this.stateTime >= this.stateLimit) this.enter('patrol')
      return
    }
    const dx = this.destination.x - this.body.position.x
    const dz = this.destination.z - this.body.position.z
    if (Math.hypot(dx, dz) < 0.6 || this.stateTime > this.stateLimit) return this.enter('idle')
    this.run(dt, Math.atan2(dx, dz), this.settings.patrol.speed)
  }

  /** 障害物を避けながら、体の向きへ走る */
  protected run (dt: number, heading: number, speed: number, turnRate = this.settings.turnRate): void {
    const { probe, angles } = this.settings.avoidance
    const yaw = avoidObstacles(this.physics, this.body.position, heading, probe, angles)
    const alignment = Math.max(0.15, Math.cos(wrapAngle(yaw - this.body.yaw)))
    this.drive(
      dt, Math.sin(this.body.yaw) * speed * alignment, Math.cos(this.body.yaw) * speed * alignment, yaw, turnRate
    )
  }

  /** 速度を目標へ近づけて動き、体を facing へ向ける */
  protected drive (dt: number, targetX: number, targetZ: number, facing: number, turnRate = this.settings.turnRate): void {
    if (!HELPLESS.includes(this.state)) this.body.turnToward(facing, turnRate * dt)
    const dx = targetX - this.velocityX
    const dz = targetZ - this.velocityZ
    const ratio = Math.min(1, (this.settings.acceleration * dt) / (Math.hypot(dx, dz) || 1))
    this.velocityX += dx * ratio
    this.velocityZ += dz * ratio
    this.body.move(dt, this.velocityX, this.velocityZ)
  }

  /** 演技の踏み込みに従って、体の向きへ決まった距離だけ進む */
  protected step (dt: number, distance: number): void {
    this.velocityX = 0
    this.velocityZ = 0
    this.body.move(dt, (Math.sin(this.body.yaw) * distance) / dt, (Math.cos(this.body.yaw) * distance) / dt)
  }

  protected toWorld (local: Vec3Tuple, lift = 0): Vec3 {
    const { position, yaw } = this.body
    return localToWorld([local[0], local[1] + lift, local[2]], position, yaw)
  }

  footprint (): { x: number, z: number, radius: number }[] {
    const { position: { x, z }, radius } = this.body
    return [{ x, z, radius }]
  }

  abstract hurtboxes (): Hurtbox[]
  abstract strikes (): Strike[]

  consumeStrike (): void {
    this.strikeSpent = true
  }

  recoil (direction: Vec3): void {
    this.body.addImpulse(direction.x * 4, direction.z * 4)
  }

  reel (direction: Vec3): void {
    if (!this.alive) return
    const { duration, knockback } = this.settings.reel
    this.velocityX = 0
    this.velocityZ = 0
    this.body.addImpulse(direction.x * knockback, direction.z * knockback)
    this.enter('reel')
    this.stateLimit = duration
  }

  receiveHit (hit: EnemyHit): EnemyHitResult {
    if (!this.alive) return 'hurt'
    const { direction, damage } = hit
    this.health -= damage
    // 倍率を掛けた端数で、ちょうど倒せる攻撃の後に、目に見えない体力が残らないようにする
    if (this.health < TRACE) this.health = 0
    this.sinceHit = 0
    const { yaw } = this.body
    // 左は +X。打撃が右向きなら、左から打たれている
    this.hitFromLeft = direction.x * Math.cos(yaw) - direction.z * Math.sin(yaw) < 0
    if (this.health === 0) {
      this.enter('dead')
      this.emit({ type: 'foeDeath', kind: this.kind, position: this.body.position, home: this.home })
      this.die()
    } else this.endure(hit)
    return 'hurt'
  }

  /** 倒れなかった被弾への反応。標準では押されてよろめく */
  protected endure ({ direction, knockback, stagger }: EnemyHit): void {
    this.velocityX = 0
    this.velocityZ = 0
    if (this.braced) return
    this.body.addImpulse(direction.x * knockback, direction.z * knockback)
    const { composure } = this.settings
    if (composure && ++this.staggers > composure.hits) {
      this.staggers = 0
      return this.retaliate()
    }
    // 弾かれてよろけている間に斬られても、立ち直りは早まらない
    const reeling = this.state === 'reel' ? this.stateLimit - this.stateTime : 0
    this.enter('stagger')
    this.stateLimit = Math.max(stagger, reeling)
  }

  getPose (alpha: number): EnemyPose {
    const yaw = this.body.yawAt(alpha)
    return {
      position: this.body.positionAt(alpha),
      yaw,
      speed: this.body.speed,
      state: this.state,
      stateTime: lerp(this.previousStateTime, this.stateTime, alpha),
      stateLimit: this.stateLimit,
      move: this.move,
      sinceHit: this.sinceHit,
      lookYaw: this.lookYaw,
      hitFromLeft: this.hitFromLeft,
      moveAngle: Math.hypot(this.velocityX, this.velocityZ) > 0.05 ? wrapAngle(Math.atan2(this.velocityX, this.velocityZ) - yaw) : 0
    }
  }

  banish (): void {
    this.health = 0
    this.absent = true
    this.enter('dead')
  }

  respawn (): void {
    this.absent = false
    this.health = this.settings.maxHealth
    this.sinceHit = Infinity
    this.velocityX = 0
    this.velocityZ = 0
    this.body.teleport(this.home, this.homeYaw ?? this.random() * Math.PI * 2)
    this.enter('idle')
  }

  dispose (): void {
    this.body.dispose()
  }
}
