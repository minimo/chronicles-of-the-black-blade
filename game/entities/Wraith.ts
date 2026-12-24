import { WRAITH } from '../../data/wraith'
import { lerp, smoothstep, wrapAngle } from '../core/math'
import type { Projectiles } from '../systems/Projectiles'
import type { Vec3 } from '../types'
import type { EnemyState, Hurtbox, Strike } from './Enemy'
import { EnemyBase, type EnemyEnvironment, type Quarry } from './EnemyBase'

/** 亡霊。漂いながらゆっくり迫り、離れれば魔力の塊を放ち、近づけば輪にして弾く */
export class Wraith extends EnemyBase {
  readonly kind = 'wraith'

  constructor (environment: EnemyEnvironment, home: Vec3, yaw: number | null, private readonly projectiles: Projectiles) {
    super(environment, home, yaw, WRAITH)
  }

  /** 反撃に出ていて、よろめかないか */
  private defiant = false

  protected override get braced (): boolean {
    return this.state === 'attack' && this.defiant
  }

  protected override retaliate (): void {
    this.enter('attack', 'burst')
    this.defiant = true
  }

  protected override begin (state: EnemyState): void {
    this.defiant = false
    if (state === 'alert') this.emit({ type: 'growl', kind: 'wraith', position: this.body.position })
    if (state === 'chase') this.stateLimit = lerp(WRAITH.drift.minTime, WRAITH.drift.maxTime, this.random())
    if (state === 'attack') this.emit({ type: 'gather', position: this.body.position, seconds: this.chargeTime })
  }

  /** 技を始めてから、魔力が放たれるまでの時間 */
  private get chargeTime (): number {
    return this.move === 'cast' ? WRAITH.cast.release : WRAITH.burst.activeFrom
  }

  protected fight (dt: number, quarry: Quarry): void {
    const { direction } = quarry
    switch (this.state) {
      case 'alert':
        this.drive(dt, 0, 0, direction)
        if (this.stateTime >= WRAITH.alert) this.enter('chase')
        break
      case 'chase':
        this.drift(dt, quarry)
        break
      case 'attack':
        if (this.move === 'cast') this.cast(dt, quarry)
        else this.burst(dt, direction)
        break
      default:
        this.drive(dt, 0, 0, this.body.yaw)
        if (this.stateTime >= this.stateLimit) this.enter('chase')
    }
  }

  private drift (dt: number, { player, distance, direction, mayAttack }: Quarry): void {
    const { cast, burst, drift, sight } = WRAITH
    const speed = distance > drift.stopDistance ? drift.speed : 0
    this.run(dt, direction, speed)
    if (distance > sight.loseDistance) return this.enter('idle')
    if (Math.abs(wrapAngle(direction - this.body.yaw)) > 0.5) return
    // 懐に入られたら、溜めを待たずに弾き返す
    if (distance < burst.trigger && this.stateTime > this.stateLimit * 0.35) return this.enter('attack', 'burst')
    if (this.stateTime < this.stateLimit || !mayAttack) return
    if (distance > cast.minDistance && distance < cast.maxDistance && this.sees(player, direction)) this.enter('attack', 'cast')
  }

  private cast (dt: number, { direction, player }: Quarry): void {
    const { trackUntil, release, duration, offset } = WRAITH.cast
    this.drive(dt, 0, 0, this.stateTime < trackUntil ? direction : this.body.yaw, WRAITH.attackTurnRate)
    if (this.passed(release)) this.projectiles.launch(this.toWorld(offset, WRAITH.hover), player)
    if (this.stateTime >= duration) this.enter('chase')
  }

  private burst (dt: number, direction: number): void {
    const { trackUntil, activeFrom, duration, height } = WRAITH.burst
    this.drive(dt, 0, 0, this.stateTime < trackUntil ? direction : this.body.yaw, WRAITH.attackTurnRate)
    if (this.passed(activeFrom)) this.emit({ type: 'shock', position: this.toWorld([0, height, 0]) })
    if (this.stateTime >= duration) this.enter('chase')
  }

  protected die (): void {}

  hurtboxes (): Hurtbox[] {
    return WRAITH.hurtboxes.map(({ part, from, to, radius, multiplier }) => ({
      part, radius, multiplier, from: this.toWorld(from, WRAITH.hover), to: this.toWorld(to, WRAITH.hover)
    }))
  }

  strikes (): Strike[] {
    const { activeFrom, activeTo, radius, damage, force, height } = WRAITH.burst
    if (this.state !== 'attack' || this.move !== 'burst' || this.strikeSpent) return []
    if (this.stateTime < activeFrom || this.stateTime > activeTo) return []
    const center = this.toWorld([0, height, 0])
    return [{ from: center, to: center, radius: radius * smoothstep(activeFrom - 0.08, activeTo, this.stateTime), damage, force }]
  }
}
