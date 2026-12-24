import { PLAYER_COMBAT } from '../../data/combat'
import { PLAYER } from '../../data/player'
import { SIMULATION } from '../../data/simulation'
import { WORLD, type EnemySpawn } from '../../data/world'
import { Beast } from '../entities/Beast'
import type { Enemy } from '../entities/Enemy'
import type { EnemyEnvironment } from '../entities/EnemyBase'
import { Hound } from '../entities/Hound'
import { Marauder } from '../entities/Marauder'
import { Player, type Bearing, type PlayerIntent } from '../entities/Player'
import { Wraith } from '../entities/Wraith'
import type { CombatEvent } from '../systems/combatEvents'
import { resolveCombat } from '../systems/CombatSystem'
import { PhysicsWorld } from '../systems/PhysicsWorld'
import { Projectiles } from '../systems/Projectiles'
import type { GameAction, Vec3 } from '../types'
import { Terrain } from '../world/Terrain'
import { buildWorldColliders, createWorldLayout, type WorldLayout } from '../world/worldLayout'
import { createRandom, wrapAngle } from './math'

/** ゲームの進行。描画と入力機器に依存せず、単体で動かしてテストできる */
export class Simulation {
  readonly terrain = new Terrain()
  readonly layout: WorldLayout = createWorldLayout(this.terrain)
  readonly player: Player
  readonly enemies: Enemy[]
  readonly projectiles: Projectiles
  kills = 0
  private hitStop = 0

  /** spawns は敵の配置。渡さなければ世界の配置を使う */
  static async create (
    emit: (event: CombatEvent) => void = () => {}, spawns: readonly EnemySpawn[] = WORLD.enemies
  ): Promise<Simulation> {
    return new Simulation(await PhysicsWorld.create(SIMULATION.fixedStep), emit, spawns)
  }

  private constructor (
    readonly physics: PhysicsWorld, private readonly emit: (event: CombatEvent) => void, spawns: readonly EnemySpawn[]
  ) {
    buildWorldColliders(physics, this.terrain, this.layout)
    const { x, z, yaw } = WORLD.spawn
    const report = (event: CombatEvent) => {
      if (event.type === 'foeDeath') this.kills++
      this.emit(event)
    }
    this.player = new Player(physics, this.onGround(x, z), yaw, report)
    this.projectiles = new Projectiles(physics, report)
    const environment = { physics, random: createRandom(WORLD.seed + 2), emit: report }
    this.enemies = spawns.map((spawn) => this.createEnemy(spawn, environment))
    // 形状クエリは直前の step で登録されたコライダーを参照する
    physics.step()
  }

  private createEnemy (spawn: EnemySpawn, environment: EnemyEnvironment): Enemy {
    const { kind, x, z } = spawn
    const yaw = spawn.yaw ?? null
    const home = this.onGround(x, z)
    switch (kind) {
      case 'hound': return new Hound(environment, home, yaw)
      case 'marauder': return new Marauder(environment, home, yaw)
      case 'wraith': return new Wraith(environment, home, yaw, this.projectiles)
      case 'beast': return new Beast(environment, home, yaw)
    }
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
      this.enemies.forEach((enemy) => enemy.hold())
      this.projectiles.hold()
      return
    }

    const { distance, angle } = PLAYER_COMBAT.assist
    const assistYaw = this.findEnemy(this.player.body.yaw, distance, angle)?.yaw ?? null
    this.player.update(dt, { ...intent, assistYaw, findEnemy: this.findEnemy })
    const target = hidden || !this.player.alive ? null : this.player.body.position
    this.updateEnemies(dt, target)
    this.projectiles.update(dt, target)
    this.separate()
    this.physics.step()
    this.hitStop = resolveCombat(this.player, this.near(SIMULATION.combatDistance), this.emit, this.projectiles.active)
    this.projectiles.sweep()

    if (this.player.body.position.y < WORLD.killHeight) this.player.respawn()
  }

  private updateEnemies (dt: number, target: Vec3 | null): void {
    const { activeDistance, respawnDistance } = SIMULATION
    const attackers = new Map<string, number>()
    const countOf = (kind: string) => attackers.get(kind) ?? 0
    for (const { kind, attacking } of this.enemies) if (attacking) attackers.set(kind, countOf(kind) + 1)
    const playerSwinging = this.player.action === 'attack'
    for (const enemy of this.enemies) {
      const distance = this.distanceTo(enemy)
      if (distance > activeDistance) enemy.rest(dt)
      else {
        const wasAttacking = enemy.attacking
        enemy.update(dt, { player: target, mayAttack: countOf(enemy.kind) < enemy.simultaneous, playerSwinging })
        if (!wasAttacking && enemy.attacking) attackers.set(enemy.kind, countOf(enemy.kind) + 1)
      }
      if (enemy.readyToRespawn && distance > respawnDistance) enemy.respawn()
    }
  }

  private distanceTo ({ body }: Enemy): number {
    const { x, z } = this.player.body.position
    return Math.hypot(body.position.x - x, body.position.z - z)
  }

  private near (distance: number): Enemy[] {
    return this.enemies.filter((enemy) => this.distanceTo(enemy) < distance)
  }

  /** キャラクター同士の重なりを、互いを押し出して解く。動かない相手とは、もう一方だけが下がる */
  private separate (): void {
    const bodies = this.near(SIMULATION.activeDistance).filter((enemy) => enemy.solid)
      .map((enemy) => ({ body: enemy.body, circles: enemy.footprint(), movable: enemy.movable }))
    // 回避中は敵の脇をすり抜け、跳んでいる間は飛び越えられるようにする
    const { player } = this
    const passing = player.action === 'dodge' || player.leapHeight > PLAYER_COMBAT.leap.clearance
    if (player.alive) {
      const { position: { x, z }, radius } = player.body
      const own = { body: player.body, circles: [{ x, z, radius }], movable: true }
      // 大きな獣の体は、すり抜けも飛び越えもできない
      if (passing) bodies.filter(({ movable }) => !movable).forEach((other) => pushApart(own, other))
      else bodies.push(own)
    }
    for (let i = 0; i < bodies.length; i++) {
      for (let j = i + 1; j < bodies.length; j++) pushApart(bodies[i]!, bodies[j]!)
    }
  }

  private readonly findEnemy = (yaw: number, range: number, angle: number): Bearing | null => {
    const { position } = this.player.body
    let result: Bearing | null = null
    for (const enemy of this.enemies) {
      if (!enemy.alive) continue
      // 大きな相手は、最も近い体の部分を狙う
      for (const { x, z } of enemy.footprint()) {
        const dx = x - position.x
        const dz = z - position.z
        const distance = Math.hypot(dx, dz)
        const direction = Math.atan2(dx, dz)
        if (distance >= (result?.distance ?? range) || Math.abs(wrapAngle(direction - yaw)) > angle) continue
        result = { yaw: direction, distance }
      }
    }
    return result
  }

  reset (): void {
    this.kills = 0
    this.hitStop = 0
    this.player.respawn()
    this.projectiles.clear()
    this.enemies.forEach((enemy) => enemy.respawn())
  }

  dispose (): void {
    this.player.dispose()
    this.enemies.forEach((enemy) => enemy.dispose())
    this.physics.dispose()
  }
}

interface Occupant {
  body: Enemy['body']
  circles: { x: number, z: number, radius: number }[]
  movable: boolean
}

function pushApart (a: Occupant, b: Occupant): void {
  if (!a.movable && !b.movable) return
  // 最も深く重なっている所だけを解く
  let deepest = 0
  let nx = 1
  let nz = 0
  for (const first of a.circles) {
    for (const second of b.circles) {
      const dx = second.x - first.x
      const dz = second.z - first.z
      const distance = Math.hypot(dx, dz)
      const overlap = first.radius + second.radius - distance
      if (overlap <= deepest) continue
      deepest = overlap
      nx = distance > 1e-4 ? dx / distance : 1
      nz = distance > 1e-4 ? dz / distance : 0
    }
  }
  if (deepest <= 0) return
  const share = a.movable && b.movable ? 0.5 : 1
  if (a.movable) a.body.push(-nx * deepest * share, -nz * deepest * share)
  if (b.movable) b.body.push(nx * deepest * share, nz * deepest * share)
}
