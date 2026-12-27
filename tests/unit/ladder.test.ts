import { Vector3 } from 'three'
import { beforeAll, describe, expect, it } from 'vitest'
import { FIRST_COUNTY } from '../../data/counties'
import { CLIMB, PLAYER } from '../../data/player'
import { SIMULATION } from '../../data/simulation'
import { Skeleton } from '../../game/animation/Skeleton'
import { localToWorld } from '../../game/core/math'
import { Simulation, type StepIntent } from '../../game/core/Simulation'
import { HeroMotion } from '../../game/entities/HeroMotion'
import { HANDS } from '../../game/entities/heroRig'
import type { CombatEvent } from '../../game/systems/combatEvents'
import { climberAt, holdsAt, topStation, type Ladder } from '../../game/systems/ladder'
import { loadMotions } from './loadMotions'

const DT = SIMULATION.fixedStep
const STILL: StepIntent = { x: 0, y: 0, sprint: false, guard: false, cameraYaw: 0 }
const UP: StepIntent = { ...STILL, y: 1 }
const DOWN: StepIntent = { ...STILL, y: -1 }
/** 登り切るまでと、降り切るまでの上限 (秒) */
const LIMIT = 8

let simulation: Simulation
let ladder: Ladder
let last: number

beforeAll(async () => {
  simulation = await Simulation.create(undefined, [])
  ladder = simulation.layout.ladders[0]!
  last = topStation(ladder)
})

const at = (x: number, height: number, depth: number) => localToWorld([x, height + PLAYER.controller.offset, depth], ladder.foot, ladder.yaw)

function run (seconds: number, intent: StepIntent, onStep?: () => void): void {
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    simulation.step(DT, intent)
    onStep?.()
  }
}

/** 梯子から見た主人公の位置 */
function local (): { x: number, height: number, depth: number } {
  const { x, y, z } = simulation.player.body.position
  const dx = x - ladder.foot.x
  const dz = z - ladder.foot.z
  const sin = Math.sin(ladder.yaw)
  const cos = Math.cos(ladder.yaw)
  return { x: dx * cos - dz * sin, height: y - ladder.foot.y, depth: dx * sin + dz * cos }
}

function stand (x: number, height: number, depth: number, yaw = ladder.yaw): void {
  simulation.player.respawn()
  simulation.player.placeAt(at(x, height, depth), yaw)
  run(0.2, STILL)
}
const standBelow = (x = 0.3) => stand(x, ladder.ground, -1.1)
const standAbove = (yaw = ladder.yaw + Math.PI) => stand(0, ladder.landing.height, ladder.landing.depth, yaw)

/** 目の前の梯子に手を掛ける */
function mount (intent = STILL): void {
  simulation.press('interact')
  run(DT, intent)
  expect(simulation.player.action).toBe('climb')
}

/** 上り下りが終わるまで続け、かかった時間を返す */
function finish (intent: StepIntent, onStep?: () => void): number {
  let time = 0
  while (simulation.player.action === 'climb' && time < LIMIT) {
    run(DT, intent, onStep)
    time += DT
  }
  expect(simulation.player.action).toBe('move')
  return time
}

const station = () => simulation.player.getPose(1).climb?.station ?? null

describe('見張り台の梯子', () => {
  it('下から登り、上の床に立てる', () => {
    standBelow()
    expect(simulation.reachable?.spot.kind).toBe('climb')
    mount(UP)
    expect(finish(UP)).toBeLessThan(LIMIT)
    run(0.5, STILL)
    expect(simulation.player.body.grounded).toBe(true)
    expect(local().height).toBeCloseTo(ladder.landing.height, 1)
    expect(local().depth).toBeCloseTo(ladder.landing.depth, 1)
  })

  it('上の床から降り、地面に立てる', () => {
    standAbove()
    expect(simulation.reachable?.spot.kind).toBe('descend')
    mount()
    finish(DOWN)
    run(0.5, STILL)
    expect(simulation.player.body.grounded).toBe(true)
    expect(local().height).toBeCloseTo(ladder.ground, 1)
    expect(local().depth).toBeLessThan(-CLIMB.standoff)
  })

  it('入力をやめると横木に両足を掛けて止まり、そこから逆へも動ける', () => {
    standBelow()
    mount(UP)
    run(3, UP)
    run(0.5, STILL)
    const rest = station()!
    expect(Number.isInteger(rest)).toBe(true)
    expect(rest).toBeGreaterThan(3)
    const { height } = local()
    run(1, STILL)
    expect(local().height).toBeCloseTo(height, 4)
    run(1, DOWN)
    expect(station()!).toBeLessThan(rest - 2)
    finish(DOWN)
  })

  it('床の縁へ歩いてきたまま前へ倒し続けていても、降り始めた梯子を登り直さない', () => {
    standAbove()
    mount(UP)
    run(3, UP)
    expect(station()).toBe(last - 1)
    // いったん離せば、また前へ倒して登れる
    run(0.1, STILL)
    finish(UP)
    expect(local().height).toBeCloseTo(ladder.landing.height, 1)
  })

  it('体は途中でつかえず、決まった道筋を通る', () => {
    const check = () => {
      const now = station()
      if (now === null) return
      const [, height, depth] = climberAt(ladder, now)
      expect(Math.abs(local().height - height - PLAYER.controller.offset)).toBeLessThan(0.02)
      expect(Math.abs(local().depth - depth)).toBeLessThan(0.02)
    }
    standBelow()
    mount(UP)
    finish(UP, check)
    standAbove()
    mount()
    finish(DOWN, check)
  })

  it('梯子の裏側からは登れず、すり抜けられない', () => {
    stand(0, ladder.ground, 0.9, ladder.yaw + Math.PI)
    expect(simulation.reachable?.spot.kind).not.toBe('climb')
    run(1.5, { ...UP, cameraYaw: ladder.yaw + Math.PI })
    expect(local().depth).toBeGreaterThan(0)
  })

  it.each([['左', 1, 0], ['右', -1, 0], ['奥', 0, 1]])('床の%sの手すりを越えて落ちない', (_, x, z) => {
    standAbove()
    run(2, { ...UP, cameraYaw: ladder.yaw + Math.atan2(x, z) })
    expect(simulation.player.body.grounded).toBe(true)
    expect(local().height).toBeCloseTo(ladder.landing.height, 1)
  })

  it.each([['低い段', 2], ['高い段', 5]])('%sで斬られるか手を離すかすると、梯子に引っかからず地面へ落ちる', (_, seconds) => {
    const falls = {
      hurt: () => expect(simulation.player.receiveHit(10, at(0, 0, -3))).toBe('hurt'),
      move: () => simulation.press('dodge')
    }
    for (const [action, fall] of Object.entries(falls)) {
      standBelow()
      mount(UP)
      run(seconds, UP)
      run(0.4, STILL)
      expect(local().height).toBeGreaterThan(seconds / 2)
      fall()
      run(DT, STILL)
      expect(simulation.player.action).toBe(action)
      run(1.5, STILL)
      expect(local().height).toBeCloseTo(ladder.ground, 1)
      expect(local().depth).toBeLessThan(-CLIMB.standoff)
    }
  })
})

describe('梯子に掛ける手足', () => {
  it('進み具合が少し変わる間に、体も手足も飛ばない', () => {
    const step = 0.01
    const distance = (a: readonly number[], b: readonly number[]) => Math.hypot(...a.map((value, i) => value - b[i]!))
    for (let now = step; now <= last; now += step) {
      expect(distance(climberAt(ladder, now - step), climberAt(ladder, now)), `体 ${now}`).toBeLessThan(0.04)
      const [before, after] = [holdsAt(ladder, now - step), holdsAt(ladder, now)]
      for (const part of ['feet', 'hands'] as const) {
        for (const side of [0, 1] as const) {
          const moved = distance(before[part][side].point, after[part][side].point)
          // 手足を宙に浮かせている間は、掛かっていない位置から始めてよい
          const weight = Math.min(before[part][side].weight, after[part][side].weight)
          if (weight > 0) expect(moved, `${part} ${side} ${now}`).toBeLessThan(0.06)
        }
      }
    }
  })

  it('上り下りの間、手は縦木を、足は横木を外さない', () => {
    const motions = loadMotions('hero')
    const skeleton = new Skeleton(motions)
    const motion = new HeroMotion(motions, skeleton)
    const toes = ['LeftToeBase', 'RightToeBase'].map((name) => motions.indexOf(name))
    const wrists = ['LeftHand', 'RightHand'].map((name) => motions.indexOf(name))
    const grips = [HANDS.left.grip, HANDS.right.grip]
    const worst = { feet: 0, hands: 0 }
    const watch = () => {
      const pose = simulation.player.getPose(1)
      motion.update(DT, pose)
      skeleton.update(motion.pose)
      const { climb, position, yaw } = pose
      // 乗り降りの間は、立ち姿とつなぐ途中なので除く
      if (!climb || climb.station < 1.8 || climb.station > last - 1) return
      const holds = holdsAt(ladder, climb.station)
      const gap = (x: number, y: number, z: number, point: readonly number[]) => {
        const seen = localToWorld([x, y, z], position, yaw)
        const goal = localToWorld([point[0]!, point[1]!, point[2]!], ladder.foot, ladder.yaw)
        return Math.hypot(seen.x - goal.x, seen.y - goal.y, seen.z - goal.z)
      }
      for (const side of [0, 1] as const) {
        const toe = skeleton.positions[toes[side]!]!
        const rest = skeleton.restPositions[toes[side]!]!
        worst.feet = Math.max(worst.feet, gap(toe.x, toe.y - rest.y, toe.z, holds.feet[side].point))
        const turn = skeleton.turnOf(wrists[side]!, skeleton.rotations[0]!.clone())
        const grip = new Vector3().copy(grips[side]!).applyQuaternion(turn).add(skeleton.positions[wrists[side]!]!)
        worst.hands = Math.max(worst.hands, gap(grip.x, grip.y, grip.z, holds.hands[side].point))
      }
    }
    standBelow()
    run(0.5, STILL, watch)
    mount(UP)
    finish(UP, watch)
    standAbove()
    mount()
    finish(DOWN, watch)
    expect(worst.feet).toBeLessThan(0.04)
    expect(worst.hands).toBeLessThan(0.04)
  })
})

describe('見張り台と敵', () => {
  it('床の上へは略奪者の剣が届かず、下で振り回さない。登っている間は届く', async () => {
    const events: CombatEvent[] = []
    const [x, z] = [at(0.6, 0, -2.4).x, at(0.6, 0, -2.4).z]
    const fight = await Simulation.create((event) => events.push(event), [{ kind: 'marauder', x, z, yaw: ladder.yaw }], FIRST_COUNTY)
    const step = (seconds: number) => {
      for (let i = 0; i < Math.round(seconds / DT); i++) fight.step(DT, STILL)
    }
    fight.player.placeAt(at(0, ladder.landing.height, ladder.landing.depth), ladder.yaw + Math.PI)
    step(12)
    expect(events.filter(({ type }) => type === 'swing')).toEqual([])
    expect(fight.player.health).toBe(100)
    // 上と下の体は、互いを押さない
    expect(fight.player.body.position.y - ladder.foot.y).toBeCloseTo(ladder.landing.height, 1)

    fight.player.placeAt(at(0, ladder.ground, -0.9), ladder.yaw)
    step(DT)
    fight.press('interact')
    step(12)
    expect(events.some(({ type }) => type === 'swing')).toBe(true)
    expect(fight.player.health).toBeLessThan(100)
    fight.dispose()
  })
})
