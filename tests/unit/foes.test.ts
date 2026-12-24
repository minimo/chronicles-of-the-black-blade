import { afterEach, describe, expect, it } from 'vitest'
import { BEAST } from '../../data/beast'
import { PLAYER_COMBAT } from '../../data/combat'
import { MARAUDER } from '../../data/marauder'
import { SIMULATION } from '../../data/simulation'
import { ORB, WRAITH } from '../../data/wraith'
import type { EnemyKind } from '../../data/world'
import { Simulation } from '../../game/core/Simulation'
import type { Enemy, EnemyHit } from '../../game/entities/Enemy'
import type { PlayerIntent } from '../../game/entities/Player'
import type { CombatEvent } from '../../game/systems/combatEvents'

const DT = SIMULATION.fixedStep
type Intent = Omit<PlayerIntent, 'assistYaw' | 'findEnemy'>
const IDLE: Intent = { x: 0, y: 0, sprint: false, guard: false, cameraYaw: 0 }

let sim: Simulation
let events: CombatEvent[]

afterEach(() => sim.dispose())

/** 開けた場所に主人公を立たせ、distance だけ北に敵を1体、主人公へ向けて置く */
async function face (kind: EnemyKind, distance: number, player = { x: 0, z: 12 }): Promise<Enemy> {
  events = []
  sim = await Simulation.create((event) => events.push(event), [{ kind, x: player.x, z: player.z + distance, yaw: Math.PI }])
  place(player.x, player.z, 0)
  return sim.enemies[0]!
}

function place (x: number, z: number, yaw: number): void {
  sim.player.body.teleport({ x, y: sim.terrain.heightAt(x, z) + 0.02, z }, yaw)
  sim.physics.step()
}

function run (seconds: number, intent: Partial<Intent> = {}, onStep?: () => boolean | void): void {
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    sim.step(DT, { ...IDLE, ...intent })
    if (onStep?.()) return
  }
}

const stateOf = (enemy: Enemy) => enemy.getPose(1).state
const count = (type: CombatEvent['type']) => events.filter((event) => event.type === type).length
const blow = (over: Partial<EnemyHit> = {}): EnemyHit => ({
  part: 'body', damage: 20, stagger: 0.4, heavy: false, direction: { x: 0, y: 0, z: 1 }, knockback: 2, ...over
})
/** 敵が state になるまで進める */
function until (enemy: Enemy, state: string, seconds = 20): void {
  run(seconds, {}, () => {
    sim.player.health = PLAYER_COMBAT.maxHealth
    return stateOf(enemy) === state
  })
  expect(stateOf(enemy)).toBe(state)
}
const distanceTo = (enemy: Enemy) =>
  Math.hypot(enemy.body.position.x - sim.player.body.position.x, enemy.body.position.z - sim.player.body.position.z)

describe('略奪者', () => {
  it('気付くと駆け寄り、間合いを計ってから、予備動作のある攻撃で斬る', async () => {
    const foe = await face('marauder', 13)
    const states: string[] = []
    let started = 0
    let struck = 0
    for (let i = 0; i < 60 * 25 && sim.player.health === PLAYER_COMBAT.maxHealth; i++) {
      sim.step(DT, IDLE)
      if (states.at(-1) !== stateOf(foe)) {
        states.push(stateOf(foe))
        if (stateOf(foe) === 'attack') started = i
      }
      struck = i
    }
    expect(states.join(' ')).toMatch(/alert chase circle.* attack/)
    expect(sim.player.health).toBeLessThan(PLAYER_COMBAT.maxHealth)
    expect((struck - started) * DT).toBeGreaterThan(0.5)
  })

  it('刃が届かなければ、攻撃の最中に近くにいても傷つかない', async () => {
    const foe = await face('marauder', 2)
    until(foe, 'attack')
    // 背後へ回り込んで、踏み込みの外に立つ
    const { position, yaw } = foe.body
    place(position.x - Math.sin(yaw) * 1.2, position.z - Math.cos(yaw) * 1.2, 0)
    let hurt = 0
    run(0.95, {}, () => { hurt = Math.max(hurt, PLAYER_COMBAT.maxHealth - sim.player.health) })
    expect(hurt).toBe(0)
  })

  it('構えた盾は正面の攻撃を防ぎ、続けて受けるか強い攻撃を受けると崩れる', async () => {
    const foe = await face('marauder', 2.6)
    const guard = () => {
      // 構えは確率で決まるため、振り始めを見せ続けて待つ
      for (let i = 0; i < 40 && stateOf(foe) !== 'guard'; i++) {
        sim.player.health = PLAYER_COMBAT.maxHealth
        until(foe, 'circle')
        foe.update(DT, { player: sim.player.body.position, mayAttack: false, playerSwinging: false })
        foe.update(DT, { player: sim.player.body.position, mayAttack: false, playerSwinging: true })
      }
      expect(stateOf(foe)).toBe('guard')
      run(MARAUDER.guard.raiseTime + 0.05)
    }
    guard()
    expect(foe.receiveHit(blow())).toBe('guarded')
    expect(foe.health).toBe(MARAUDER.maxHealth)
    expect(stateOf(foe)).toBe('guardHit')
    foe.receiveHit(blow())
    expect(stateOf(foe)).toBe('guardBreak')
    // 崩れている間は防げない
    expect(foe.receiveHit(blow())).toBe('hurt')

    guard()
    expect(foe.receiveHit(blow({ heavy: true }))).toBe('guarded')
    expect(stateOf(foe)).toBe('guardBreak')

    guard()
    expect(foe.receiveHit(blow({ direction: { x: 0, y: 0, z: -1 } }))).toBe('hurt')
  })

  it('続けて斬られると、よろめかずに斬り返す', async () => {
    const foe = await face('marauder', 2.4)
    until(foe, 'circle')
    for (let i = 0; i < MARAUDER.composure.hits; i++) {
      foe.receiveHit(blow({ damage: 10 }))
      expect(stateOf(foe)).toBe('stagger')
      run(0.2)
    }
    foe.receiveHit(blow({ damage: 10 }))
    expect(stateOf(foe)).toBe('attack')
    run(0.1)
    foe.receiveHit(blow({ damage: 10 }))
    expect(stateOf(foe)).toBe('attack')
  })

  it('倒れ込むまでは体が通り道をふさぎ、横たわれば通れる', async () => {
    const foe = await face('marauder', 1.6)
    foe.receiveHit(blow({ damage: 999, knockback: 0 }))
    expect([foe.alive, foe.solid, foe.movable]).toEqual([false, true, false])
    run(1, { y: 1 })
    expect(distanceTo(foe)).toBeGreaterThan(0.6)
    run(MARAUDER.fallTime)
    expect(foe.solid).toBe(false)
  })

  it('剣の攻撃は盾を構えて防げて、受け止められると下がる', async () => {
    const foe = await face('marauder', 2.4)
    sim.player.press('toggleWeapon')
    run(0.6, { guard: true })
    let guarded = false
    run(20, { guard: true }, () => {
      const { x, z } = foe.body.position
      sim.player.body.turnToward(Math.atan2(x - sim.player.body.position.x, z - sim.player.body.position.z), 1)
      guarded = count('guard') > 0
      return guarded
    })
    expect(guarded).toBe(true)
    expect(sim.player.health).toBe(PLAYER_COMBAT.maxHealth)
  })
})

describe('亡霊', () => {
  it('ゆっくり迫りながら、溜めてから魔力の塊を放ち、当たると傷つける', async () => {
    const foe = await face('wraith', 9)
    let gathered = -1
    let launched = -1
    let fastest = 0
    run(25, {}, () => {
      if (gathered < 0 && count('gather')) gathered = foe.getPose(1).stateTime
      if (launched < 0 && count('orb')) launched = foe.getPose(1).stateTime
      fastest = Math.max(fastest, foe.body.speed)
      return sim.player.health < PLAYER_COMBAT.maxHealth
    })
    expect(launched - gathered).toBeGreaterThan(0.8)
    expect(fastest).toBeLessThan(2)
    expect(sim.player.health).toBe(PLAYER_COMBAT.maxHealth - ORB.damage)
    expect(sim.projectiles.active).toHaveLength(0)
  })

  it('魔力の塊は、引きつけて横へ走れば避けられ、壁に当たると消える', async () => {
    await face('wraith', 60)
    const { x, y, z } = sim.player.body.position
    sim.projectiles.launch({ x, y: y + 1.3, z: z + 9 }, sim.player.body.position)
    run(4.5, { x: 1 })
    expect(sim.player.health).toBe(PLAYER_COMBAT.maxHealth)
    expect(sim.projectiles.active).toHaveLength(0)

    // 広間の壁の向こうから放つ
    place(-4.4, -6, 0)
    sim.projectiles.launch({ x: -4.4, y: 1.3, z: -13 }, sim.player.body.position)
    run(3)
    expect(sim.player.health).toBe(PLAYER_COMBAT.maxHealth)
    expect(count('orbBurst')).toBe(2)
  })

  it('魔力の塊は盾で受けられる', async () => {
    await face('wraith', 60)
    sim.player.press('toggleWeapon')
    run(0.6)
    run(0.3, { guard: true })
    const { x, y, z } = sim.player.body.position
    sim.projectiles.launch({ x, y: y + 1.3, z: z + 5 }, sim.player.body.position)
    run(1.5, { guard: true })
    expect(count('guard')).toBe(1)
    expect(sim.player.health).toBe(PLAYER_COMBAT.maxHealth)
  })

  it('懐に入られると、溜めた後に周りを弾き、離れていれば当たらない', async () => {
    const foe = await face('wraith', 2)
    run(20, {}, () => count('shock') > 0)
    expect(foe.getPose(1).stateTime).toBeGreaterThan(0.7)
    run(0.3)
    expect(sim.player.health).toBe(PLAYER_COMBAT.maxHealth - WRAITH.burst.damage)

    sim.reset()
    events.length = 0
    place(0, 12, 0)
    run(20, {}, () => count('gather') > 0)
    place(0, foe.body.position.z - WRAITH.burst.radius - 0.8, 0)
    run(1.2)
    expect(count('shock') + count('orb')).toBe(1)
    if (count('shock')) expect(sim.player.health).toBe(PLAYER_COMBAT.maxHealth)
  })
})

describe('鐘喰い', () => {
  const LAIR = { x: 20, z: -200 }

  it('咆哮で気付きを知らせ、離れた相手には構えてから突進する', async () => {
    const foe = await face('beast', 16, LAIR)
    const states: string[] = []
    let ready = 0
    run(30, {}, () => {
      if (states.at(-1) !== stateOf(foe)) states.push(stateOf(foe))
      if (stateOf(foe) === 'chargeReady') ready += DT
      return sim.player.health < 70
    })
    expect(count('roar')).toBeGreaterThan(0)
    expect(states.join(' ')).toMatch(/^(idle )?alert chase.* chargeReady charge/)
    expect(ready).toBeGreaterThan(1)
    expect(sim.player.health).toBeLessThan(70)
  })

  it('正面では前脚、後ろに回ると尾で攻撃する', async () => {
    const foe = await face('beast', 4, LAIR)
    const moves = new Set<string>()
    run(40, {}, () => {
      sim.player.health = PLAYER_COMBAT.maxHealth
      const { state, move } = foe.getPose(1)
      if (state === 'attack') moves.add(move)
      return moves.has('swipeL') || moves.has('swipeR')
    })
    expect([...moves].some((move) => move.startsWith('swipe'))).toBe(true)
    run(40, {}, () => {
      sim.player.health = PLAYER_COMBAT.maxHealth
      const { state, move, position, yaw } = foe.getPose(1)
      if (state === 'attack') moves.add(move)
      else place(position.x - Math.sin(yaw) * 4.5, position.z - Math.cos(yaw) * 4.5, 0)
      return moves.has('tailSweep')
    })
    expect(moves.has('tailSweep')).toBe(true)
  })

  it('頭、胴、脚、尾に別々の当たり判定があり、体の外形に沿う', async () => {
    const foe = await face('beast', 12, LAIR)
    const boxes = foe.hurtboxes()
    expect(new Set(boxes.map(({ part }) => part))).toEqual(new Set(['head', 'body', 'leg', 'tail']))
    const best = (part: string) => boxes.find((box) => box.part === part)!
    expect(best('head').multiplier).toBeGreaterThan(best('body').multiplier)
    expect(best('leg').multiplier).toBeLessThan(best('body').multiplier)
    const { position } = foe.body
    // 主人公 (-Z) を向いているため、頭は手前、尾は奥にある
    expect(best('head').from.z).toBeLessThan(position.z - 1.5)
    expect(best('tail').to.z).toBeGreaterThan(position.z + 2)
    expect(best('head').from.y - position.y).toBeGreaterThan(1.5)
    for (const { to, radius } of boxes.filter(({ part }) => part === 'leg')) {
      expect(to.y - position.y).toBeLessThan(radius + 0.35)
    }
  })

  it('脚を攻め続けると倒れ、倒れている間は受けるダメージが増える', async () => {
    const foe = await face('beast', 12, LAIR)
    until(foe, 'chase')
    foe.receiveHit(blow({ part: 'leg', damage: BEAST.topple.limit * 0.6 }))
    expect(stateOf(foe)).not.toBe('topple')
    foe.receiveHit(blow({ part: 'leg', damage: BEAST.topple.limit * 0.6 }))
    expect(stateOf(foe)).toBe('topple')
    const { health } = foe
    foe.receiveHit(blow({ part: 'head', damage: 20 }))
    expect(health - foe.health).toBeCloseTo(20 * BEAST.topple.damageRatio)
    const { x, z } = foe.body.position
    run(BEAST.topple.duration - 0.2, {}, () => { sim.player.health = PLAYER_COMBAT.maxHealth })
    expect(stateOf(foe)).toBe('topple')
    expect(Math.hypot(foe.body.position.x - x, foe.body.position.z - z)).toBeLessThan(0.3)
    until(foe, 'chase', 1)
  })

  it('突進は岩壁を突き抜けず、ぶつかるとひるむ', async () => {
    // ねぐらの壁を背にして立つ
    const foe = await face('beast', 14, { x: 20, z: -214 })
    let deepest = Infinity
    let crashed = false
    run(60, {}, () => {
      sim.player.health = PLAYER_COMBAT.maxHealth
      const { position } = foe.body
      deepest = Math.min(deepest, position.y - sim.terrain.heightAt(position.x, position.z))
      const before = crashed
      crashed ||= events.at(-1)?.type === 'stomp' && stateOf(foe) === 'stagger'
      // 突進が始まったら脇へ退き、壁へ向かわせる
      if (stateOf(foe) === 'charge') place(20 + 8, -214, 0)
      else if (stateOf(foe) === 'chase' && foe.getPose(1).stateTime < DT * 2) place(20, -219, 0)
      return crashed && !before
    })
    expect(deepest).toBeGreaterThan(-0.15)
    expect(crashed).toBe(true)
  })

  it('主人公の体を押しのけ、回避や跳躍でも体を通り抜けられない', async () => {
    const foe = await face('beast', 6, LAIR)
    let nearest = Infinity
    run(8, { y: 1 }, () => {
      sim.player.health = PLAYER_COMBAT.maxHealth
      sim.player.press('dodge')
      const { x, z } = sim.player.body.position
      for (const circle of foe.footprint()) {
        nearest = Math.min(nearest, Math.hypot(circle.x - x, circle.z - z) - circle.radius - sim.player.body.radius)
      }
    })
    expect(nearest).toBeGreaterThan(-0.35)
    expect(distanceTo(foe)).toBeGreaterThan(1)
  })

  it('ねぐらから遠く離れると、追うのをやめる', async () => {
    const foe = await face('beast', 10, LAIR)
    until(foe, 'chase')
    place(20, -200 + 10 + BEAST.territory + 6, 0)
    run(0.5, {}, () => { sim.player.health = PLAYER_COMBAT.maxHealth })
    expect(foe.threatening).toBe(false)
  })
})
