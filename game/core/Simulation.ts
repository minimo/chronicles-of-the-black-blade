import { PLAYER_COMBAT } from '../../data/combat'
import { HOUND } from '../../data/hound'
import { PLAYER } from '../../data/player'
import { SIMULATION } from '../../data/simulation'
import { TEST_FIELD } from '../../data/testField'
import type { CharacterBody } from '../entities/CharacterBody'
import { Hound } from '../entities/Hound'
import { Player, type Bearing, type PlayerIntent } from '../entities/Player'
import type { CombatEvent } from '../systems/combatEvents'
import { resolveCombat } from '../systems/CombatSystem'
import { PhysicsWorld } from '../systems/PhysicsWorld'
import type { GameAction, Vec3 } from '../types'
import { buildFieldColliders, createFieldLayout, type FieldLayout } from '../world/fieldLayout'
import { Terrain } from '../world/Terrain'
import { createRandom, wrapAngle } from './math'

/** ゲームの進行。描画と入力機器に依存せず、単体で動かしてテストできる */
export class Simulation {
  readonly terrain = new Terrain()
  readonly layout: FieldLayout = createFieldLayout(this.terrain)
  readonly player: Player
  readonly hounds: Hound[]
  kills = 0
  private hitStop = 0

  static async create (emit: (event: CombatEvent) => void = () => {}): Promise<Simulation> {
    return new Simulation(await PhysicsWorld.create(SIMULATION.fixedStep), emit)
  }

  private constructor (readonly physics: PhysicsWorld, private readonly emit: (event: CombatEvent) => void) {
    buildFieldColliders(physics, this.terrain, this.layout)
    const { x, z, yaw } = TEST_FIELD.spawn
    const report = (event: CombatEvent) => {
      if (event.type === 'houndDeath') this.kills++
      this.emit(event)
    }
    this.player = new Player(physics, this.onGround(x, z), yaw, report)
    const random = createRandom(TEST_FIELD.seed + 2)
    this.hounds = TEST_FIELD.hounds.map((home) => new Hound(physics, this.onGround(home.x, home.z), random, report))
    // 形状クエリは直前の step で登録されたコライダーを参照する
    physics.step()
  }

  private onGround (x: number, z: number): Vec3 {
    return { x, y: this.terrain.heightAt(x, z) + PLAYER.controller.offset, z }
  }

  press (action: GameAction): void {
    this.player.press(action)
  }

  /** hidden の間、敵は主人公に気付かない (タイトル画面用) */
  step (dt: number, intent: Omit<PlayerIntent, 'assistYaw' | 'findEnemy'>, hidden = false): void {
    if (this.hitStop > 0) {
      this.hitStop -= dt
      this.player.hold()
      this.hounds.forEach((hound) => hound.hold())
      return
    }

    const { distance, angle } = PLAYER_COMBAT.assist
    const assistYaw = this.findEnemy(this.player.body.yaw, distance, angle)?.yaw ?? null
    this.player.update(dt, { ...intent, assistYaw, findEnemy: this.findEnemy })
    const target = hidden || !this.player.alive ? null : this.player.body.position
    let attackers = this.hounds.filter((hound) => hound.attacking).length
    for (const hound of this.hounds) {
      const wasAttacking = hound.attacking
      hound.update(dt, { player: target, mayAttack: attackers < HOUND.attack.simultaneous })
      if (!wasAttacking && hound.attacking) attackers++
      if (hound.readyToRespawn) hound.respawn()
    }
    this.separate()
    this.physics.step()
    this.hitStop = resolveCombat(this.player, this.hounds, this.emit)

    if (this.player.body.position.y < TEST_FIELD.killHeight) this.player.respawn()
  }

  /** キャラクター同士の重なりを、互いを押し出して解く */
  private separate (): void {
    const bodies: CharacterBody[] = this.hounds.filter((hound) => hound.alive).map((hound) => hound.body)
    // 回避中は敵の脇をすり抜け、跳んでいる間は飛び越えられるようにする
    const passing = this.player.action === 'dodge' || this.player.leapHeight > PLAYER_COMBAT.leap.clearance
    if (this.player.alive && !passing) bodies.push(this.player.body)
    for (let i = 0; i < bodies.length; i++) {
      for (let j = i + 1; j < bodies.length; j++) {
        const a = bodies[i]!
        const b = bodies[j]!
        const dx = b.position.x - a.position.x
        const dz = b.position.z - a.position.z
        const distance = Math.hypot(dx, dz)
        const overlap = a.radius + b.radius - distance
        if (overlap <= 0) continue
        const nx = distance > 1e-4 ? dx / distance : 1
        const nz = distance > 1e-4 ? dz / distance : 0
        const half = overlap / 2
        a.push(-nx * half, -nz * half)
        b.push(nx * half, nz * half)
      }
    }
  }

  private readonly findEnemy = (yaw: number, range: number, angle: number): Bearing | null => {
    const { position } = this.player.body
    let result: Bearing | null = null
    for (const hound of this.hounds) {
      if (!hound.alive) continue
      const dx = hound.body.position.x - position.x
      const dz = hound.body.position.z - position.z
      const distance = Math.hypot(dx, dz)
      const direction = Math.atan2(dx, dz)
      if (distance >= (result?.distance ?? range) || Math.abs(wrapAngle(direction - yaw)) > angle) continue
      result = { yaw: direction, distance }
    }
    return result
  }

  reset (): void {
    this.kills = 0
    this.hitStop = 0
    this.player.respawn()
    this.hounds.forEach((hound) => hound.respawn())
  }

  dispose (): void {
    this.player.dispose()
    this.hounds.forEach((hound) => hound.dispose())
    this.physics.dispose()
  }
}
