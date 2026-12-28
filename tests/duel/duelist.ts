import { BEAST, type BeastMove } from '../../data/beast'
import { PLAYER_COMBAT } from '../../data/combat'
import { HOUND } from '../../data/hound'
import { MARAUDER, type MarauderAttack } from '../../data/marauder'
import { SIMULATION } from '../../data/simulation'
import { ORB, WRAITH } from '../../data/wraith'
import type { EnemyKind } from '../../data/world'
import { createRandom, wrapAngle } from '../../game/core/math'
import { Simulation, type StepIntent } from '../../game/core/Simulation'
import type { Enemy, EnemyPose } from '../../game/entities/Enemy'
import type { Piece } from '../../game/systems/gear'

const DT = SIMULATION.fixedStep
const IDLE: StepIntent = { x: 0, y: 0, sprint: false, guard: false, cameraYaw: 0 }

/** 操作役の腕前 */
export interface Habits {
  /** 敵の攻撃を見切る割合。見切れなかった攻撃は気にせず、斬り続ける */
  heed: number
  /** 見切った攻撃への応じ方。避けるか、ジャストガードを狙う */
  defence: 'dodge' | 'deflect'
}

/** 1つの条件で行う戦い */
export interface Matchup {
  foes: readonly { kind: EnemyKind, x: number, z: number, yaw: number }[]
  /** 主人公の立つ所。向きは +Z */
  start: { x: number, z: number, yaw?: number }
  habits: Habits
  /** 初めの装備に加えて身に着ける武具 */
  gear?: readonly Piece[]
}

export interface Outcome {
  won: boolean
  seconds: number
  health: number
  potions: number
  /** 傷ついた回数 */
  wounds: number
  /** 弾こうとした回数と、弾けた回数 */
  parries: number
  deflections: number
}

/** 人の操作に見立てた決まり。距離は m、時間は秒 */
const MANNER = {
  /** 相手の体の表面までの距離がこれより近ければ斬る */
  reach: 1.6,
  /** 攻撃を続けて押す間隔 */
  rhythm: 0.23,
  /** 敵が動き出してから、それに気付くまで */
  reaction: 0.2,
  /** 当たる何秒前に回避を押すか */
  dodgeLead: 0.15,
  /** 押す瞬間のずれの標準偏差 */
  jitter: 0.05,
  /** 当たるはずの時刻から、構えを解いて攻めに戻るまで */
  recover: 0.25,
  /** 弾く相手がこれより横にいれば、先に向き直る (rad) */
  facing: 0.8,
  /** 回避の分を残し、これより少なければ斬らない */
  stamina: 30,
  /** 体力がこれを下回ったら、敵の攻撃の合間に薬を飲む */
  drinkBelow: 45,
  /** これだけ続けても決着がつかなければ負けとする */
  limit: 180
} as const

/** 構えから攻撃が当たるまでの残り秒数。届かない攻撃と、攻撃していない間は null。見た目に分かる姿勢と距離だけから決める */
const IMPACT: Record<EnemyKind, (pose: EnemyPose, distance: number) => number | null> = {
  // 飛びかかる距離の分だけ、牙が届くのは判定の始まりより遅い
  hound: ({ state, stateTime }) => state === 'attack' ? HOUND.attack.windup + 0.1 - stateTime : null,
  marauder: ({ state, stateTime, move }) => state === 'attack' ? MARAUDER.attacks[move as MarauderAttack].activeFrom + 0.05 - stateTime : null,
  wraith: ({ state, stateTime, move }, distance) =>
    state === 'attack' && move === 'burst' && distance < WRAITH.burst.radius + 0.6 ? WRAITH.burst.activeFrom - stateTime : null,
  beast: ({ state, stateTime, move }, distance) => {
    if (state === 'chargeReady') return BEAST.charge.ready - stateTime + distance / BEAST.charge.speed
    if (state === 'charge') return (distance - BEAST.footprint[0].z - 1) / BEAST.charge.speed
    return state === 'attack' ? BEAST.moves[move as BeastMove].activeFrom - stateTime : null
  }
}

interface Threat {
  source: object
  /** 当たるまでの残り秒数 */
  eta: number
  yaw: number
}

/** 見つけた攻撃への構え */
interface Plan {
  heeded: boolean
  /** 当たる何秒前に押すか */
  lead: number
  age: number
  eta: number
  answered: boolean
}

/** 予備動作と距離だけを見て動く、簡単な操作役。同じ種からは同じ戦いになる */
export class Duelist {
  private readonly plans = new Map<object, Plan>()
  private readonly random: () => number
  private sinceAttack = 0
  private dodgeSide = 1
  private outcome!: Outcome

  private constructor (private readonly sim: Simulation, private readonly matchup: Matchup, seed: number) {
    this.random = createRandom(seed)
  }

  static async create (matchup: Matchup, seed = 1): Promise<Duelist> {
    let duelist: Duelist | null = null
    const sim = await Simulation.create(({ type }) => { if (type === 'heal') duelist!.outcome.potions++ }, matchup.foes)
    duelist = new Duelist(sim, matchup, seed)
    return duelist
  }

  dispose (): void {
    this.sim.dispose()
  }

  /** 体力と荷物を戻して、初めから1戦する */
  fight (): Outcome {
    const { sim } = this
    this.prepare()
    let before = sim.player.health
    let action = sim.player.action
    let steps = 0
    for (; steps * DT < MANNER.limit; steps++) {
      if (!sim.player.alive || sim.kills >= this.matchup.foes.length) break
      sim.step(DT, this.decide())
      const { player } = sim
      if (player.health < before) this.outcome.wounds++
      if (player.action === 'deflect' && action !== 'deflect') this.outcome.deflections++
      before = player.health
      action = player.action
    }
    const { player } = sim
    const won = player.alive && sim.kills >= this.matchup.foes.length
    return { ...this.outcome, won, seconds: steps * DT, health: player.health }
  }

  /** 抜刀した主人公を、敵に気付かれないうちに立たせる */
  private prepare (): void {
    const { sim, matchup: { start, gear = [] } } = this
    this.plans.clear()
    this.outcome = { won: false, seconds: 0, health: 0, potions: 0, wounds: 0, parries: 0, deflections: 0 }
    sim.reset()
    const { inventory } = sim.adventure
    for (const id of gear) {
      inventory.add(id)
      inventory.equip(id)
    }
    const x = start.x + this.random() - 0.5
    const z = start.z + this.random() - 0.5
    sim.player.body.teleport({ x, y: sim.terrain.heightAt(x, z) + 0.02, z }, start.yaw ?? 0)
    sim.physics.step()
    sim.player.press('toggleWeapon')
    for (let i = 0; i < 0.6 / DT; i++) sim.step(DT, IDLE, true)
  }

  private decide (): StepIntent {
    const { sim: { player, enemies }, matchup: { habits } } = this
    const threats = this.watch()
    // 見切った攻撃のうち、最も早く当たるもの
    const pressing = threats.filter(({ source }) => this.isHeeded(source)).sort((a, b) => a.eta - b.eta)[0]
    this.sinceAttack += DT
    if (pressing) {
      const plan = this.plans.get(pressing.source)!
      const intent = { ...IDLE, cameraYaw: pressing.yaw }
      const due = pressing.eta <= plan.lead
      if (habits.defence === 'deflect') {
        if (due && !plan.answered) this.outcome.parries++
        plan.answered ||= due
        const turning = !due && Math.abs(wrapAngle(pressing.yaw - player.body.yaw)) > MANNER.facing
        return { ...intent, guard: due, y: turning ? 1 : 0 }
      }
      if (!due || plan.answered) return intent
      plan.answered = true
      this.dodgeSide = this.random() < 0.5 ? -1 : 1
      player.press('dodge')
      return { ...intent, x: this.dodgeSide }
    }

    const alive = enemies.filter((enemy) => enemy.alive)
    const target = alive.map((enemy) => this.nearestPart(enemy)).sort((a, b) => a.gap - b.gap)[0]
    if (!target) return IDLE
    const intent = { ...IDLE, cameraYaw: target.yaw }
    if (player.action === 'drink') return intent
    if (player.health < MANNER.drinkBelow && player.potions > 0 && threats.length === 0) {
      player.press('potion')
      return intent
    }
    if (target.gap > MANNER.reach) return { ...intent, y: 1 }
    if (this.sinceAttack >= MANNER.rhythm && player.stamina >= MANNER.stamina) {
      player.press('attack')
      this.sinceAttack = 0
    }
    return intent
  }

  /** 向かってくる攻撃を集め、初めて見るものには、見切るかどうかと押す瞬間を決める */
  private watch (): Threat[] {
    const { sim: { player, enemies, projectiles } } = this
    const { x, z } = player.body.position
    const threats: Threat[] = []
    const add = (source: object, eta: number | null, from: { x: number, z: number }) => {
      if (eta !== null && eta > -MANNER.recover) threats.push({ source, eta, yaw: Math.atan2(from.x - x, from.z - z) })
    }
    for (const enemy of enemies) {
      const { position } = enemy.body
      if (enemy.alive) add(enemy, IMPACT[enemy.kind](enemy.getPose(1), Math.hypot(position.x - x, position.z - z)), position)
    }
    for (const orb of projectiles.active) add(orb, Math.hypot(orb.position.x - x, orb.position.z - z) / ORB.speed, orb.position)

    for (const source of this.plans.keys()) if (!threats.some((threat) => threat.source === source)) this.plans.delete(source)
    for (const { source, eta } of threats) {
      const plan = this.plans.get(source)
      // 残り時間が延びたら、別の攻撃が始まっている
      if (plan && eta <= plan.eta + 0.3) {
        plan.age += DT
        plan.eta = eta
      } else this.plans.set(source, { ...this.makePlan(), eta })
    }
    return threats
  }

  private makePlan (): Omit<Plan, 'eta'> {
    const { heed, defence } = this.matchup.habits
    // ジャストガードは、受付時間の真ん中で当たるように狙う
    const aim = defence === 'dodge' ? MANNER.dodgeLead : PLAYER_COMBAT.deflect.window / 2
    return { heeded: this.random() < heed, lead: aim + this.stray() * MANNER.jitter, age: 0, answered: false }
  }

  private isHeeded (source: object): boolean {
    const plan = this.plans.get(source)
    return plan !== undefined && plan.heeded && plan.age >= MANNER.reaction
  }

  /** 平均 0、標準偏差 1 の正規分布 */
  private stray (): number {
    return Math.sqrt(-2 * Math.log(1 - this.random())) * Math.cos(2 * Math.PI * this.random())
  }

  /** 敵の体のうち、最も近い所の方角と、その表面までの距離 */
  private nearestPart (enemy: Enemy): { yaw: number, gap: number } {
    const { x, z } = this.sim.player.body.position
    return enemy.footprint().map((part) => ({
      yaw: Math.atan2(part.x - x, part.z - z), gap: Math.hypot(part.x - x, part.z - z) - part.radius
    })).sort((a, b) => a.gap - b.gap)[0]!
  }
}
