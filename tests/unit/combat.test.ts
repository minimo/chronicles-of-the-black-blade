import { Vector3 } from 'three'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ATTACKS, PLAYER_COMBAT, type AttackId } from '../../data/combat'
import { HERO_ANIMATION } from '../../data/heroAnimation'
import { HOUND } from '../../data/hound'
import { SIMULATION } from '../../data/simulation'
import { closestSegmentPoints, createRandom, wrapAngle } from '../../game/core/math'
import { Simulation } from '../../game/core/Simulation'
import { AdventurerView } from '../../game/entities/AdventurerView'
import { SWORD_GRIP } from '../../game/entities/heroRig'
import type { Enemy, StrikeSource } from '../../game/entities/Enemy'
import type { PlayerIntent } from '../../game/entities/Player'
import { bladeSegment, sampleAdvance, sampleAttack } from '../../game/systems/attackMotion'
import type { CombatEvent } from '../../game/systems/combatEvents'
import { resolveCombat } from '../../game/systems/CombatSystem'
import PATHS from '../../data/attackPaths.json'
import { loadMotions } from './loadMotions'

const DT = SIMULATION.fixedStep
/** 主人公の剣と防御は、野犬だけの小さな群れで確かめる */
const HOUNDS = [{ x: 24, z: 24 }, { x: -20, z: 20 }, { x: 5, z: -30 }].map((at) => ({ kind: 'hound' as const, ...at }))
const ATTACK_IDS = Object.keys(ATTACKS) as AttackId[]
/** 攻撃の演技が、1回の更新で進む時間 */
const ATTACK_DT = DT * PLAYER_COMBAT.attackSpeed
/** 攻撃の演技の時刻まで進むのに、実際にかかる時間 */
const elapsed = (time: number) => time / PLAYER_COMBAT.attackSpeed

let sim: Simulation
let events: CombatEvent[]

beforeEach(async () => {
  events = []
  sim = await Simulation.create((event) => events.push(event), HOUNDS)
})

afterEach(() => sim.dispose())

type Intent = Omit<PlayerIntent, 'assistYaw' | 'findEnemy'>
const IDLE: Intent = { x: 0, y: 0, sprint: false, guard: false, cameraYaw: 0 }

function run (seconds: number, intent: Partial<Intent> = {}, onStep?: () => void, hidden = true): void {
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    sim.step(DT, { ...IDLE, ...intent }, hidden)
    onStep?.()
  }
}

function place (body: { teleport: (p: { x: number, y: number, z: number }, yaw: number) => void }, x: number, z: number, yaw: number): void {
  body.teleport({ x, y: sim.terrain.heightAt(x, z) + 0.02, z }, yaw)
  sim.physics.step()
}

/** 主人公を開けた場所に +Z 向きで立たせ、抜刀させる */
function ready (): void {
  place(sim.player.body, 0, 12, 0)
  sim.player.press('toggleWeapon')
  run(0.6)
  expect(sim.player.armed).toBe(true)
}

/** 野犬を1匹だけ主人公の前に置く。他は遠くに残す */
function houndAt (distance: number, side = 0): Enemy {
  const hound = sim.enemies[0]!
  const { x, z } = sim.player.body.position
  place(hound.body, x + side, z + distance, Math.PI)
  return hound
}

describe('線分の距離', () => {
  it('交差、平行、点の場合を正しく求める', () => {
    const at = (x: number, y: number, z: number) => ({ x, y, z })
    expect(closestSegmentPoints(at(-1, 0, 0), at(1, 0, 0), at(0, 1, -1), at(0, 1, 1)).distance).toBeCloseTo(1)
    expect(closestSegmentPoints(at(0, 0, 0), at(1, 0, 0), at(3, 0, 0), at(4, 0, 0)).distance).toBeCloseTo(2)
    expect(closestSegmentPoints(at(0, 0, 0), at(0, 0, 0), at(0, 3, 0), at(0, 5, 0)).distance).toBeCloseTo(3)
  })
})

describe('攻撃データ', () => {
  it.each(ATTACK_IDS)('%s の時刻が 予備動作 → 判定 → 派生 → 終了 の順に並ぶ', (id) => {
    const a = ATTACKS[id]
    expect(a.activeFrom).toBeGreaterThanOrEqual(0.15)
    expect(a.activeTo).toBeGreaterThan(a.activeFrom)
    expect(Math.min(a.comboFrom, a.cancelFrom)).toBeGreaterThan(a.activeTo)
    expect(a.moveFrom).toBeGreaterThan(a.cancelFrom)
    expect(a.duration).toBeGreaterThan(a.moveFrom)
    expect((PATHS[id].grip.length - 1) * PATHS[id].step).toBeCloseTo(a.duration, 5)
  })

  /** 判定中の、画面上の手と剣と、判定の軌道とのずれの最大 (m)。step は1コマで演技が進む時間 */
  function mismatch (id: AttackId, step: number): { hand: number, tip: number } {
    const view = new AdventurerView(loadMotions('hero'))
    const attack = ATTACKS[id]
    const position = { x: 3, y: 1, z: -2 }
    const yaw = 0.7
    let worstHand = 0
    let worstTip = 0
    for (let time = 0; time <= attack.activeTo + 0.001; time += step) {
      view.update(DT, {
        position, yaw, speed: 0, yawRate: 0, verticalSpeed: 0, grounded: true,
        action: 'attack', actionTime: time, attack: id, spell: 'bolt', gesture: 'touch', armed: true, inCombat: false, wantsMove: false, moveAngle: 0
      })
      if (time < attack.activeFrom) continue
      view.object.updateMatrixWorld(true)
      const { base, tip } = bladeSegment(id, time, position, yaw)
      const { bladeFrom, bladeTo } = PLAYER_COMBAT.sword
      const axis = new Vector3().subVectors(tip as Vector3, base as Vector3).divideScalar(bladeTo - bladeFrom)
      const grip = new Vector3().copy(base as Vector3).addScaledVector(axis, -bladeFrom)
      const hand = view.rig.sword.localToWorld(new Vector3(0, SWORD_GRIP, 0))
      const visualTip = view.rig.sword.localToWorld(new Vector3(0, SWORD_GRIP - bladeTo, 0))
      worstHand = Math.max(worstHand, hand.distanceTo(grip))
      worstTip = Math.max(worstTip, visualTip.distanceTo(tip as Vector3))
    }
    view.dispose()
    return { hand: worstHand, tip: worstTip }
  }

  it.each(ATTACK_IDS)('%s の判定中、画面上の手と剣が判定の軌道に一致する', (id) => {
    const recorded = mismatch(id, DT)
    expect(recorded.tip).toBeLessThan(0.01)
    expect(recorded.hand).toBeLessThan(0.05)
    // 速めて再生すると、記録した時刻の間を読む。姿勢と軌道は別々に補間するので、わずかにずれる
    const played = mismatch(id, ATTACK_DT)
    expect(played.tip).toBeLessThan(0.03)
    expect(played.hand).toBeLessThan(0.05)
  })

  it.each(ATTACK_IDS)('%s は、直前の姿勢とのつなぎを判定が出る前に終える', (id) => {
    const duration = id === 'light3' ? HERO_ANIMATION.combo.spinBlend : HERO_ANIMATION.blend.attack
    expect(duration).toBeLessThan(elapsed(ATTACKS[id].activeFrom))
  })

  it.each(ATTACK_IDS)('%s の切っ先は判定中に急に飛ばず、広い範囲を通る', (id) => {
    const { activeFrom, activeTo } = ATTACKS[id]
    const tip = (time: number) => {
      const { grip, blade } = sampleAttack(id, time)
      return new Vector3(...grip).addScaledVector(new Vector3(...blade), PLAYER_COMBAT.sword.bladeTo)
    }
    let travelled = 0
    for (let time = activeFrom; time < activeTo - 1e-6; time += ATTACK_DT) {
      const step = tip(time).distanceTo(tip(Math.min(activeTo, time + ATTACK_DT)))
      // 1ステップの軌道を分割して調べるので、分割した幅が刃の太さより狭ければすり抜けない
      expect(step / PLAYER_COMBAT.sword.sweepSteps).toBeLessThan(PLAYER_COMBAT.sword.radius * 1.5)
      travelled += step
    }
    expect(travelled).toBeGreaterThan(1.6)
  })
})

describe('抜刀と攻撃', () => {
  it('納刀中に攻撃を押すと、抜刀してからそのまま斬りかかる', () => {
    place(sim.player.body, 0, 12, 0)
    sim.player.press('attack')
    const actions: string[] = []
    run(0.6, {}, () => { if (actions.at(-1) !== sim.player.action) actions.push(sim.player.action) })
    expect(actions).toEqual(['draw', 'attack'])
  })

  /** 行動の移り変わり。攻撃は種類の名前にする */
  const record = (seconds: number, intent: Partial<Intent> = {}): string[] => {
    const actions: string[] = []
    run(seconds, intent, () => {
      const { action, attack } = sim.player.getPose(1)
      const name = action === 'attack' ? attack : action
      if (actions.at(-1) !== name) actions.push(name)
    })
    return actions
  }

  it('drawOrAttack は、納刀中なら抜くだけで止まり、構えていれば3段つながる', () => {
    place(sim.player.body, 0, 12, 0)
    sim.player.press('drawOrAttack')
    expect(record(1.5)).toEqual(['draw', 'move'])
    expect(sim.player.armed).toBe(true)
    const chain: string[] = []
    for (let i = 0; i < 3; i++) {
      sim.player.press('drawOrAttack')
      chain.push(...record(0.45))
    }
    expect(chain.filter((name, i) => name !== chain[i - 1])).toEqual(['light1', 'light2', 'light3'])
  })

  it('抜いている途中にもう一度 drawOrAttack を押すと、抜き終わってから攻撃する', () => {
    place(sim.player.body, 0, 12, 0)
    sim.player.press('drawOrAttack')
    run(0.1)
    sim.player.press('drawOrAttack')
    expect(record(0.6)).toEqual(['draw', 'light1'])
  })

  it('納刀中に強攻撃を押すと、抜刀してすぐに強攻撃を出す', () => {
    place(sim.player.body, 0, 12, 0)
    sim.player.press('heavy')
    expect(record(PLAYER_COMBAT.draw.duration)).toEqual(['draw', 'heavy'])
  })

  it('sheatheOrPotion は、構えていれば納めるだけで、納刀中ならポーションを飲む', () => {
    ready()
    sim.player.health = 40
    sim.player.press('sheatheOrPotion')
    expect(record(1.2)).toEqual(['sheathe', 'move'])
    expect(sim.player.armed).toBe(false)
    expect(sim.player.potions).toBe(PLAYER_COMBAT.potion.count)
    sim.player.press('sheatheOrPotion')
    expect(record(PLAYER_COMBAT.potion.duration + 0.1)).toEqual(['drink', 'move'])
    expect(sim.player.potions).toBe(PLAYER_COMBAT.potion.count - 1)
    expect(sim.player.health).toBeGreaterThan(40)
  })

  it.each([0.05, 0.3, 0.6])('構えていても sheatheOrPotion を %s 秒の間隔で2回押せば、納めてから飲む', (interval) => {
    ready()
    sim.player.health = 40
    sim.player.press('sheatheOrPotion')
    run(interval)
    sim.player.press('sheatheOrPotion')
    expect(record(1)).toEqual(['sheathe', 'move', 'drink'])
  })

  it('抜き始めたら構えたとみなし、納め始めたら納刀とみなす', () => {
    place(sim.player.body, 0, 12, 0)
    expect(sim.player.readied).toBe(false)
    sim.player.press('drawOrAttack')
    run(0.1)
    expect([sim.player.armed, sim.player.readied]).toEqual([false, true])
    run(1)
    expect(sim.player.readied).toBe(true)
    sim.player.press('sheathe')
    run(0.1)
    expect([sim.player.armed, sim.player.readied]).toEqual([true, false])
  })

  it('sheathe は納めるだけで、傷ついていてもポーションを飲まない', () => {
    ready()
    sim.player.health = 40
    for (let i = 0; i < 2; i++) {
      sim.player.press('sheathe')
      run(0.3)
    }
    run(1)
    sim.player.press('sheathe')
    expect(record(1)).toEqual(['move'])
    expect(sim.player.armed).toBe(false)
    expect(sim.player.potions).toBe(PLAYER_COMBAT.potion.count)
  })

  it.each(['sheathe', 'sheatheOrPotion'] as const)('納める剣も飲む必要もないときの %s は、直後の抜刀を取り消さない', (action) => {
    place(sim.player.body, 0, 12, 0)
    sim.player.press(action)
    run(0.1)
    expect(sim.player.action).toBe('move')
    expect(record(1, { guard: true })).toEqual(['draw', 'guard'])
    expect(record(1)).toEqual(['move'])
    expect(sim.player.armed).toBe(true)
  })

  it('先行入力で3段つながり、4段目には直接つながらない', () => {
    ready()
    const chain: AttackData[] = []
    type AttackData = typeof sim.player.currentAttack
    let last: AttackData | null = null
    for (let i = 0; i < 4; i++) {
      sim.player.press('attack')
      run(0.45, {}, () => {
        const current = sim.player.action === 'attack' ? sim.player.currentAttack : null
        if (current && current !== last) chain.push(current)
        last = current
      })
    }
    expect(chain.slice(0, 3)).toEqual([ATTACKS.light1, ATTACKS.light2, ATTACKS.light3])
  })

  it('1回の入力では1回しか攻撃しない', () => {
    ready()
    sim.player.press('attack')
    run(2)
    expect(events.filter((event) => event.type === 'swing')).toHaveLength(1)
  })

  it('攻撃中は入力方向へ歩けず、踏み込みの距離だけ正面へ進む', () => {
    ready()
    const start = { ...sim.player.body.position }
    sim.player.press('attack')
    // 判定が始まってから横へ入力しても、軌道は変わらない
    run(elapsed(ATTACKS.light1.activeFrom) + DT)
    run(elapsed(ATTACKS.light1.moveFrom - ATTACKS.light1.activeFrom) - DT * 3, { x: 1 })
    const { x, z } = sim.player.body.position
    expect(sim.player.action).toBe('attack')
    expect(z - start.z).toBeCloseTo(sampleAdvance('light1', sim.player.getPose(1).actionTime), 1)
    expect(Math.abs(x - start.x)).toBeLessThan(0.02)
  })

  it.each(['light1', 'heavy'] as const)('%s は、演技を速めた分だけ早く振り、早く動ける', (id) => {
    ready()
    sim.player.press(id === 'heavy' ? 'heavy' : 'attack')
    let step = 0
    let swung = 0
    let moved = 0
    run(2, { y: 1 }, () => {
      step++
      if (!swung && events.some((event) => event.type === 'swing')) swung = step * DT
      if (!moved && swung && sim.player.action === 'move') moved = step * DT
    })
    // 押した次の更新で始まる
    expect(Math.abs(swung - DT - elapsed(ATTACKS[id].activeFrom))).toBeLessThan(DT * 1.01)
    expect(Math.abs(moved - DT - elapsed(ATTACKS[id].moveFrom))).toBeLessThan(DT * 1.01)
  })

  it('演技を速めても、予備動作の間に曲がれる角度は変わらない', () => {
    ready()
    sim.player.press('attack')
    run(0.4, { y: -1 })
    expect(sim.player.action).toBe('attack')
    const { light1 } = ATTACKS
    expect(Math.abs(sim.player.body.yaw)).toBeGreaterThan(PLAYER_COMBAT.attackTurnRate * (light1.activeFrom - ATTACK_DT * 1.5))
    expect(Math.abs(sim.player.body.yaw)).toBeLessThan(PLAYER_COMBAT.attackTurnRate * (light1.activeFrom + ATTACK_DT))
  })

  it('真後ろへ攻撃しても瞬時に反転しない', () => {
    ready()
    sim.player.press('attack')
    let largest = 0
    let previous = sim.player.body.yaw
    run(0.8, { y: -1 }, () => {
      largest = Math.max(largest, Math.abs(wrapAngle(sim.player.body.yaw - previous)))
      previous = sim.player.body.yaw
    })
    expect(largest).toBeLessThan(0.3)
  })

  it('武器を構えたまま走ろうとすると、納刀してから全力疾走する', () => {
    ready()
    run(1.4, { y: 1, sprint: true })
    expect(sim.player.armed).toBe(false)
    expect(sim.player.body.speed).toBeGreaterThan(6.5)
  })
})

describe('納刀中の跳躍攻撃', () => {
  /** 剣を納めたまま立たせ、狼は遠くへ離す */
  function stand (): void {
    place(sim.player.body, 0, 12, 0)
    sim.enemies.forEach((hound, i) => place(hound.body, 40, 40 + i * 4, 0))
  }
  const leaping = () => sim.player.action === 'attack' && sim.player.getPose(1).attack === 'leap'

  it.each(['attack', 'drawOrAttack'] as const)('方向を入れて %s を押すと、その方向へ跳び、着地までに剣を抜いている', (action) => {
    const cameraYaw = 0.6
    for (let i = 0; i < 8; i++) {
      sim.player.respawn()
      stand()
      const from = { ...sim.player.body.position }
      const angle = (i * Math.PI) / 4
      sim.player.press(action)
      let highest = 0
      run(0.1, { x: Math.sin(angle), y: Math.cos(angle), cameraYaw })
      expect(leaping()).toBe(true)
      // 踏み切った後は、方向キーを離しても変えても行き先は変わらない
      run(elapsed(ATTACKS.leap.activeTo) - 0.1, { x: 1, cameraYaw }, () => { highest = Math.max(highest, sim.player.leapHeight) })
      expect(highest).toBeGreaterThan(1)
      expect(sim.player.armed).toBe(true)
      run(0.4)
      const { position, yaw } = sim.player.body
      // カメラから見て右が正の角度。ワールドの角度では引く向きになる
      const heading = cameraYaw - angle
      expect(Math.cos(yaw - heading)).toBeGreaterThan(0.999)
      const x = position.x - from.x
      const z = position.z - from.z
      expect(Math.hypot(x, z)).toBeGreaterThan(3.8)
      expect(Math.cos(Math.atan2(x, z) - heading)).toBeGreaterThan(0.99)
      expect(sim.player.leapHeight).toBe(0)
    }
  })

  it('構えているときと、スタミナが足りないときは跳ばない', () => {
    ready()
    sim.player.press('attack')
    run(0.1, { y: 1 })
    expect(sim.player.getPose(1).attack).toBe('light1')
    sim.player.respawn()
    stand()
    sim.player.stamina = ATTACKS.leap.stamina - 1
    sim.player.press('attack')
    run(0.1, { y: 1 })
    expect(sim.player.action).toBe('draw')
  })

  it.each([1.5, 3, 5])('%s m 先の狼が入力から少しそれた方向にいても、跳ぶ向きと距離を合わせて1回だけ斬る', (distance) => {
    for (const offset of [-0.35, 0, 0.35]) {
      sim.reset()
      stand()
      const hound = houndAt(Math.cos(offset) * distance, Math.sin(offset) * distance)
      const { health } = hound
      sim.player.press('attack')
      run(0.1, { y: 1 })
      run(1)
      expect(health - hound.health).toBeGreaterThanOrEqual(ATTACKS.leap.damage)
      expect(health - hound.health).toBeLessThan(ATTACKS.leap.damage * 1.5)
    }
  })

  it('跳んでいる間は低い攻撃を飛び越え、着地した後は受ける', () => {
    stand()
    const attacker: StrikeSource = {
      origin: { x: 0, y: 0, z: 30 },
      consumeStrike: () => {},
      recoil: () => {},
      reel: () => {},
      strikes: () => {
        const { x, y, z } = sim.player.body.position
        const bite = { x, y: y + 0.75, z }
        return [{ from: bite, to: bite, radius: 0.27, damage: 16, force: 1 }]
      }
    }
    sim.player.press('attack')
    run(0.55, { y: 1 })
    resolveCombat(sim.player, [], () => {}, [attacker])
    expect(sim.player.health).toBe(PLAYER_COMBAT.maxHealth)
    run(0.4)
    resolveCombat(sim.player, [], () => {}, [attacker])
    expect(sim.player.health).toBe(PLAYER_COMBAT.maxHealth - 16)
  })

  it('剣に手をかける前に攻撃を受けたら、抜かずに終わる', () => {
    stand()
    sim.player.press('attack')
    run(0.1, { y: 1 })
    expect(sim.player.receiveHit(16, { x: 0, y: 0, z: 13 })).toBe('hurt')
    run(0.5)
    expect(sim.player.armed).toBe(false)
  })
})

describe('命中判定', () => {
  const countHits = () => events.filter((event) => event.type === 'hit').length

  it('刃が届く敵に1回だけ当たり、ダメージとひるみを与えて押し出す', () => {
    ready()
    const hound = houndAt(1.7)
    const before = hound.body.position.z
    sim.player.press('attack')
    run(0.7)
    expect(countHits()).toBe(1)
    expect(hound.health).toBeLessThan(HOUND.maxHealth)
    expect(hound.getPose(1).state).toBe('stagger')
    expect(hound.body.position.z).toBeGreaterThan(before + 0.1)
  })

  it('刃が届かない距離や背後の敵には当たらない', () => {
    ready()
    houndAt(4.2)
    sim.player.press('attack')
    run(0.7)
    houndAt(-1.4)
    sim.player.press('attack')
    run(0.7, { y: 1 })
    expect(countHits()).toBe(0)
  })

  /** 敵を足止めしたまま攻撃し、当たった部位と時刻を返す。当たらなければ null。angle は主人公の正面からの角度、heading は入力する方向 */
  function strikeAt (id: AttackId, distance: number, angle: number, heading: number | null): { part: string, step: number } | null {
    sim.reset()
    ready()
    sim.enemies.forEach((enemy, i) => place(enemy.body, 40, 40 + i * 4, 0))
    const hound = sim.enemies[0]!
    const { x, z } = sim.player.body.position
    const spot = { x: x + Math.sin(angle) * distance, y: 0, z: z + Math.cos(angle) * distance }
    spot.y = sim.terrain.heightAt(spot.x, spot.z) + 0.02
    let result: { part: string, step: number } | null = null
    let step = 0
    const receive = vi.spyOn(hound, 'receiveHit').mockImplementation(({ part }) => {
      result ??= { part, step }
      return 'hurt'
    })
    // 画面右はワールドの -X にあたる
    const input = heading === null ? {} : { x: -Math.sin(heading), y: Math.cos(heading) }
    sim.player.press(id === 'heavy' ? 'heavy' : 'attack')
    for (; step < ATTACKS[id].activeTo / ATTACK_DT + 3; step++) {
      hound.body.teleport(spot, angle + Math.PI)
      sim.step(DT, { ...IDLE, ...input }, true)
    }
    receive.mockRestore()
    return result
  }

  it.each(['light1', 'heavy'] as const)('%s は、入力した方向が近くの敵から少しそれていても、敵へ向いて当たる', (id) => {
    for (const distance of [1, 1.6, 2.2]) {
      for (const angle of [-0.5, -0.25, 0.25, 0.5]) {
        expect(strikeAt(id, distance, angle, 0), `${distance} m, ${angle} rad`).not.toBeNull()
        expect(Math.abs(wrapAngle(sim.player.body.yaw - angle))).toBeLessThan(0.1)
      }
    }
  })

  it('入力した方向から大きく外れた敵には向かず、入力した方向を斬る', () => {
    const heading = PLAYER_COMBAT.assist.inputAngle + 0.3
    for (const side of [-1, 1]) {
      strikeAt('light1', 1.6, 0, heading * side)
      expect(sim.player.body.yaw).toBeCloseTo(heading * side, 1)
    }
  })

  describe('刃がわずかに届かないとき', () => {
    const { grace, radius } = PLAYER_COMBAT.sword

    /** 1段目の刃の軌道から、ちょうど gap だけ離れた所に敵の体を置いて斬る */
    function graze (gap: number): void {
      ready()
      const sweeps: ReturnType<typeof sim.player.bladeSweep> = []
      sim.enemies.forEach((enemy, i) => place(enemy.body, 40, 40 + i * 4, 0))
      sim.player.press('attack')
      run(elapsed(ATTACKS.light1.activeTo) + DT * 2, {}, () => sweeps.push(...sim.player.bladeSweep()))
      const { x, z } = sim.player.body.position
      const { tip } = sweeps[Math.floor(sweeps.length / 2)]!
      const length = Math.hypot(tip.x - x, tip.z - z)
      const outward = (distance: number) => ({
        x: tip.x + (tip.x - x) / length * distance, y: tip.y, z: tip.z + (tip.z - z) / length * distance
      })
      const size = 0.2
      const gapAt = (distance: number) => {
        const point = outward(distance)
        return Math.min(...sweeps.map(({ base, tip }) => closestSegmentPoints(base, tip, point, point).distance)) - size - radius
      }
      let distance = 0
      while (gapAt(distance) < gap) distance += 0.002
      const point = outward(distance)

      sim.reset()
      ready()
      events.length = 0
      const hound = sim.enemies[0]!
      place(hound.body, sim.player.body.position.x, sim.player.body.position.z + 8, Math.PI)
      vi.spyOn(hound, 'hurtboxes').mockReturnValue([{ part: 'body', from: point, to: point, radius: size, multiplier: 1 }])
      sim.player.press('attack')
      run(0.7)
      const hit = events.find((event) => event.type === 'hit')
      if (hit?.type === 'hit') {
        expect(Math.hypot(hit.position.x - point.x, hit.position.y - point.y, hit.position.z - point.z)).toBeLessThan(size + radius + 0.01)
      }
    }

    it('猶予の内側なら1回だけ当たり、火花は体の表面に散る', () => {
      graze(grace * 0.7)
      expect(countHits()).toBe(1)
    })

    it('猶予の外側なら当たらない', () => {
      graze(grace * 1.3)
      expect(countHits()).toBe(0)
    })

    it('刃が触れる攻撃では、当たる部位も時刻も変わらない', () => {
      const sword = PLAYER_COMBAT.sword as { grace: number }
      const survey = () => [1, 1.4, 1.8, 2.2, 2.6].flatMap((distance) =>
        [-0.9, 0, 0.9].flatMap((heading) => (['light1', 'heavy'] as const).map((id) => strikeAt(id, distance, 0, heading))))
      const widened = survey()
      sword.grace = 0
      try {
        const touched = survey()
        expect(touched.filter(Boolean).length).toBeGreaterThan(10)
        touched.forEach((hit, i) => { if (hit) expect(widened[i]).toEqual(hit) })
      } finally {
        sword.grace = grace
      }
    })
  })

  it('命中すると短い間、両者の時間が止まる', () => {
    ready()
    houndAt(1.7)
    sim.player.press('heavy')
    let frozen = 0
    run(1, {}, () => {
      const pose = [sim.player.getPose(0), sim.player.getPose(1)]
      if (countHits() > 0 && pose[0]!.actionTime === pose[1]!.actionTime) frozen++
    })
    expect(frozen * DT).toBeCloseTo(ATTACKS.heavy.hitStop, 1)
  })

  it('倒すと撃破数が増え、遠くへ離れて時間が経つと再び現れる', () => {
    ready()
    const hound = houndAt(1.6)
    for (let i = 0; i < 6 && hound.alive; i++) {
      place(hound.body, sim.player.body.position.x, sim.player.body.position.z + 1.6, Math.PI)
      sim.player.press('heavy')
      run(1.6)
    }
    expect(hound.alive).toBe(false)
    expect(sim.kills).toBe(1)
    // 目の前では現れない
    run(HOUND.respawnTime + 0.5)
    expect(hound.alive).toBe(false)
    place(sim.player.body, 0, 105, 0)
    run(0.1)
    expect(hound.alive).toBe(true)
  })
})

describe('防御と回避', () => {
  const inFront = () => ({ x: sim.player.body.position.x, y: 0, z: sim.player.body.position.z + 1 })
  const behind = () => ({ x: sim.player.body.position.x, y: 0, z: sim.player.body.position.z - 1 })

  it('正面はガードでき、背後からは防げない', () => {
    ready()
    run(0.3, { guard: true })
    const stamina = sim.player.stamina
    expect(sim.player.receiveHit(16, inFront())).toBe('guarded')
    expect(sim.player.health).toBe(PLAYER_COMBAT.maxHealth)
    expect(sim.player.stamina).toBeLessThan(stamina)
    run(0.5, { guard: true })
    expect(sim.player.receiveHit(16, behind())).toBe('hurt')
    expect(sim.player.health).toBe(PLAYER_COMBAT.maxHealth - 16)
  })

  it('構えている間は向きを変えず、入力した8方向へ平行に動く', () => {
    ready()
    const { body } = sim.player
    const cameraYaw = 0.6
    for (let i = 0; i < 8; i++) {
      place(body, 0, 12, 0.3)
      run(0.3, { guard: true })
      const yaw = body.yaw
      const from = { ...body.position }
      const angle = (i * Math.PI) / 4
      const input = { x: Math.sin(angle), y: Math.cos(angle) }
      run(0.8, { ...input, guard: true, cameraYaw }, () => expect(body.yaw).toBe(yaw))
      // カメラから見た右は (-cos, sin)、奥は (sin, cos)
      const x = body.position.x - from.x
      const z = body.position.z - from.z
      const right = -x * Math.cos(cameraYaw) + z * Math.sin(cameraYaw)
      const ahead = x * Math.sin(cameraYaw) + z * Math.cos(cameraYaw)
      expect(Math.hypot(right, ahead)).toBeGreaterThan(0.9)
      expect(Math.cos(Math.atan2(right, ahead) - angle)).toBeGreaterThan(0.99)
      run(0.3, { guard: true })
      expect(body.speed).toBeLessThan(0.01)
    }
    run(0.6, { x: 1, cameraYaw })
    expect(Math.abs(body.yaw - 0.3)).toBeGreaterThan(0.5)
  })

  it('構えて横へ動きながら攻撃しても、横を向かずに正面を斬る', () => {
    ready()
    run(0.4, { x: 1, guard: true })
    const { yaw } = sim.player.body
    sim.player.press('attack')
    run(0.3, { x: 1, guard: true })
    expect(sim.player.action).toBe('attack')
    expect(sim.player.body.yaw).toBeCloseTo(yaw, 5)
  })

  describe('ガード中の注視', () => {
    const spot = (index: number, distance: number, degrees: number) => {
      const { x, z } = sim.player.body.position
      const angle = (degrees * Math.PI) / 180
      place(sim.enemies[index]!.body, x + Math.sin(angle) * distance, z + Math.cos(angle) * distance, 0)
    }
    /** 体の正面から見た、敵のいる向き (rad) */
    const offsetTo = (enemy: Enemy) => {
      const { position, yaw } = sim.player.body
      return wrapAngle(Math.atan2(enemy.body.position.x - position.x, enemy.body.position.z - position.z) - yaw)
    }

    it('構えると、正面から左右90度以内で最も近い敵へ向き直る', () => {
      ready()
      spot(0, 6, 80)
      spot(1, 9, -20)
      // 最も近くても、背後の敵は選ばない
      spot(2, 3, 120)
      expect(sim.focus).toBeNull()
      run(0.6, { guard: true })
      expect(sim.focus).toBe(sim.enemies[0])
      expect(Math.abs(offsetTo(sim.enemies[0]!))).toBeLessThan(0.05)
      run(DT)
      expect(sim.focus).toBeNull()
    })

    it('納刀中に構えたときも、抜き終えてから注視する', () => {
      place(sim.player.body, 0, 12, 0)
      spot(0, 6, 60)
      run(1, { guard: true })
      expect(sim.player.action).toBe('guard')
      expect(sim.focus).toBe(sim.enemies[0])
      expect(Math.abs(offsetTo(sim.enemies[0]!))).toBeLessThan(0.05)
    })

    it('範囲の外の敵と、壁の向こうの敵は注視せず、構えたときの向きを保つ', () => {
      ready()
      const { yaw } = sim.player.body
      const { distance } = PLAYER_COMBAT.guard.focus
      spot(0, distance + 1, 0)
      spot(1, 5, 130)
      run(0.4, { guard: true })
      expect(sim.focus).toBeNull()
      expect(sim.player.body.yaw).toBe(yaw)
      run(DT)
      const { x, y, z } = sim.player.body.position
      spot(0, 6, 40)
      const wall = { x: x + Math.sin(0.7) * 3, y: y + 1.5, z: z + Math.cos(0.7) * 3 }
      sim.physics.addBox(wall, { x: 2, y: 3, z: 2 })
      sim.physics.step()
      run(0.4, { guard: true })
      expect(sim.focus).toBeNull()
    })

    it('別の敵が近づいても相手を変えず、構え直すと選び直す', () => {
      ready()
      spot(0, 7, 30)
      run(0.5, { guard: true })
      expect(sim.focus).toBe(sim.enemies[0])
      spot(1, 2.5, -30)
      run(0.5, { guard: true })
      expect(sim.focus).toBe(sim.enemies[0])
      expect(Math.abs(offsetTo(sim.enemies[0]!))).toBeLessThan(0.05)
      // 攻撃を受け止めても、構えたまま攻撃や回避をしても、押し続けていれば変わらない
      expect(sim.player.receiveHit(16, sim.enemies[0]!.body.position)).toBe('guarded')
      run(0.5, { guard: true })
      sim.player.press('attack')
      run(1.2, { guard: true })
      sim.player.press('dodge')
      run(1.2, { guard: true })
      expect(sim.player.action).toBe('guard')
      expect(sim.focus).toBe(sim.enemies[0])
      expect(Math.abs(offsetTo(sim.enemies[0]!))).toBeLessThan(0.05)
      spot(1, 2.5, 0)
      run(DT)
      run(0.3, { guard: true })
      expect(sim.focus).toBe(sim.enemies[1])
    })

    it('回り込む敵を正面に捉え続けながら、入力した方向へ歩く', () => {
      ready()
      const orbit = (i: number) => spot(0, 4, i * 1.4)
      orbit(0)
      run(0.4, { guard: true })
      const from = { ...sim.player.body.position }
      let i = 0
      // カメラが敵と違う方を向いている間は、カメラから見た右 (-cos, sin) へまっすぐ進む
      const cameraYaw = -1.3
      run(1.5, { guard: true, x: 1, cameraYaw }, () => {
        orbit(++i)
        if (i > 20) expect(Math.abs(offsetTo(sim.enemies[0]!))).toBeLessThan(0.25)
      })
      expect(Math.abs(sim.player.body.yaw)).toBeGreaterThan(1.8)
      const x = sim.player.body.position.x - from.x
      const z = sim.player.body.position.z - from.z
      expect(-x * Math.cos(cameraYaw) + z * Math.sin(cameraYaw)).toBeGreaterThan(1.5)
      expect(Math.abs(x * Math.sin(cameraYaw) + z * Math.cos(cameraYaw))).toBeLessThan(0.1)
    })

    it.each([[1, 0.35], [-1, 0.35], [1, -0.35], [-1, -0.35]])('カメラが敵を少し横から映していても、横歩き (%s) で間合いが変わらない (カメラのずれ %s)', (x, gap) => {
      ready()
      spot(0, 3, 0)
      run(0.4, { guard: true })
      const foe = { ...sim.enemies[0]!.body.position }
      const distance = () => Math.hypot(foe.x - sim.player.body.position.x, foe.z - sim.player.body.position.z)
      const walk = (seconds: number, input: { x?: number, y?: number }) => {
        for (let i = 0; i < seconds / DT; i++) {
          sim.enemies[0]!.body.teleport(foe, 0)
          sim.step(DT, { ...IDLE, ...input, guard: true, cameraYaw: sim.player.body.yaw + gap }, true)
        }
      }
      const { yaw } = sim.player.body
      walk(4, { x })
      expect(Math.abs(wrapAngle(sim.player.body.yaw - yaw))).toBeGreaterThan(1.5)
      expect(Math.abs(distance() - 3)).toBeLessThan(0.3)
      const before = distance()
      walk(0.6, { y: 1 })
      expect(before - distance()).toBeGreaterThan(0.8)
    })

    it('構えたまま攻撃すると、注視している敵を斬る', () => {
      ready()
      spot(0, 4, 0)
      run(0.4, { guard: true })
      spot(0, 1.4, 50)
      spot(1, 1.3, -40)
      sim.player.press('attack')
      run(DT * 2, { guard: true })
      run(elapsed(ATTACKS.light1.activeFrom), { guard: true }, () => {
        spot(0, 1.4, 50)
        spot(1, 1.3, -40)
      })
      expect(Math.abs(offsetTo(sim.enemies[0]!))).toBeLessThan(0.1)
    })

    it('相手が倒れるか、やり直すと外れる。倒れた後は、構え直すまで次を選ばない', () => {
      ready()
      spot(0, 4, 0)
      spot(1, 6, 20)
      run(0.4, { guard: true })
      const [first, second] = sim.enemies as [Enemy, Enemy]
      expect(sim.focus).toBe(first)
      first.receiveHit({ part: 'body', damage: 9999, stagger: 0, heavy: false, direction: { x: 0, y: 0, z: 1 }, knockback: 0 })
      run(0.4, { guard: true })
      expect(sim.focus).toBeNull()
      run(DT)
      run(0.3, { guard: true })
      expect(sim.focus).toBe(second)
      sim.reset()
      expect(sim.focus).toBeNull()
    })
  })

  it('スタミナが足りないとガードを崩される', () => {
    ready()
    run(0.3, { guard: true })
    sim.player.stamina = 5
    expect(sim.player.receiveHit(16, inFront())).toBe('broken')
    expect(sim.player.action).toBe('guardBreak')
  })

  describe('ジャストガード', () => {
    const { window, rest, cancelFrom, duration } = PLAYER_COMBAT.deflect
    const press = (seconds: number) => run(seconds, { guard: true })

    it('当たる直前に構えると、スタミナが足りなくても、体力もスタミナも減らさずに弾く', () => {
      ready()
      press(DT)
      sim.player.stamina = 5
      expect(sim.player.receiveHit(40, inFront())).toBe('deflected')
      expect([sim.player.health, sim.player.stamina]).toEqual([PLAYER_COMBAT.maxHealth, 5])
      expect(sim.player.action).toBe('deflect')
      press(duration + DT)
      expect(sim.player.action).toBe('guard')
    })

    it('受付時間の間だけ弾き、過ぎるとふつうのガードになる', () => {
      for (const [held, result] of [[window - DT, 'deflected'], [window + DT * 2, 'guarded']] as const) {
        ready()
        run(rest)
        press(held)
        expect(sim.player.receiveHit(16, inFront()), `${held}`).toBe(result)
        sim.reset()
      }
    })

    it('背後からの攻撃は弾けない', () => {
      ready()
      press(DT)
      expect(sim.player.receiveHit(16, behind())).toBe('hurt')
    })

    it('連打しても弾けず、間を空けるとまた弾ける。弾いた後は、すぐに構え直しても弾ける', () => {
      ready()
      for (let i = 0; i < 4; i++) {
        press(0.1)
        run(0.1)
      }
      press(0.1)
      expect(sim.player.receiveHit(16, inFront())).toBe('guarded')
      run(rest + 0.4)
      for (let i = 0; i < 2; i++) {
        press(DT * 2)
        expect(sim.player.receiveHit(16, inFront())).toBe('deflected')
        run(duration)
      }
    })

    it('ガードを押し続けたまま攻撃を挟んでも、受付時間は開き直さない', () => {
      ready()
      press(0.4)
      sim.player.press('attack')
      run(2, { guard: true }, () => {
        if (sim.player.action === 'guard') expect(Reflect.get(sim.player, 'deflectWindow')).toBe(0)
      })
      expect(sim.player.action).toBe('guard')
      expect(sim.player.receiveHit(16, inFront())).toBe('guarded')
    })

    it('弾いた直後に斬り返せる', () => {
      ready()
      press(DT)
      sim.player.receiveHit(16, inFront())
      sim.player.press('attack')
      press(cancelFrom + DT * 2)
      expect(sim.player.action).toBe('attack')
    })
  })

  it('回避の無敵は短く、終わり際は攻撃を受ける', () => {
    ready()
    const start = { ...sim.player.body.position }
    sim.player.press('dodge')
    run(0.15, { x: 1 })
    expect(sim.player.receiveHit(16, inFront())).toBe('evaded')
    run(PLAYER_COMBAT.dodge.invulnerableTo - 0.1, { x: 1 })
    expect(sim.player.action).toBe('dodge')
    const { x, z } = sim.player.body.position
    // カメラが +Z を向くとき、画面右は -X
    expect(x - start.x).toBeLessThan(-2.5)
    expect(Math.abs(z - start.z)).toBeLessThan(0.3)
    expect(sim.player.receiveHit(16, inFront())).toBe('hurt')
  })

  it('スタミナが尽きると回避できず、休むと回復する', () => {
    ready()
    sim.player.stamina = 0
    sim.player.press('dodge')
    run(0.1)
    expect(sim.player.action).toBe('move')
    run(2.5)
    expect(sim.player.stamina).toBeGreaterThan(40)
  })

  it('攻撃の振り始めは回避で打ち消せず、振り終えると派生できる', () => {
    ready()
    sim.player.press('attack')
    run(0.1)
    sim.player.press('dodge')
    run(0.1)
    expect(sim.player.action).toBe('attack')
    run(elapsed(ATTACKS.light1.cancelFrom) - 0.2 + DT * 2)
    expect(sim.player.action).toBe('dodge')
  })

  it('ポーションは飲み切る前に被弾すると回復せず、数も減らない', () => {
    ready()
    sim.player.health = 40
    sim.player.press('potion')
    run(0.4)
    sim.player.receiveHit(10, inFront())
    run(1.5)
    expect([sim.player.health, sim.player.potions]).toEqual([30, 3])
    sim.player.press('potion')
    run(1.3)
    expect([sim.player.health, sim.player.potions]).toEqual([75, 2])
  })

  it('手帳から使うと、途中の攻撃が終わるのを待ってから飲む', () => {
    ready()
    sim.player.health = 40
    sim.player.press('heavy')
    run(0.1)
    expect(sim.player.action).toBe('attack')
    sim.player.press('potion', PLAYER_COMBAT.potion.patience)
    run(elapsed(ATTACKS.heavy.duration) + PLAYER_COMBAT.potion.duration + 0.1)
    expect([sim.player.health, sim.player.potions]).toEqual([85, 2])
  })
})

describe('武具を外した主人公', () => {
  const heard = (type: CombatEvent['type']) => events.filter((event) => event.type === type).length
  const inFront = () => ({ x: sim.player.body.position.x, y: 0, z: sim.player.body.position.z + 1 })

  it('剣がなければ抜けも斬れもせず、そのことを知らせる', () => {
    place(sim.player.body, 0, 12, 0)
    sim.adventure.inventory.unequip('ironSword')
    for (const action of ['attack', 'heavy', 'toggleWeapon', 'drawOrAttack'] as const) {
      sim.player.press(action)
      run(0.6, { y: 1 }, () => expect(sim.player.action).toBe('move'))
    }
    expect([sim.player.armed, heard('swordless'), heard('swing')]).toEqual([false, 4, 0])
  })

  it('剣がなくても盾があれば構えて受けられ、盾を手にしていても斬れない', () => {
    place(sim.player.body, 0, 12, 0)
    sim.adventure.inventory.unequip('ironSword')
    run(1.2, { guard: true })
    expect([sim.player.action, sim.player.armed, heard('draw')]).toEqual(['guard', true, 0])
    expect(sim.player.receiveHit(10, inFront())).toBe('guarded')
    sim.player.press('attack')
    run(1)
    expect([heard('swing'), sim.player.action]).toEqual([0, 'move'])
    sim.player.press('toggleWeapon')
    run(1)
    expect(sim.player.armed).toBe(false)
  })

  it('盾がなければ構えられず、斬ることはできる', () => {
    ready()
    sim.adventure.inventory.unequip('kiteShield')
    run(0.5, { guard: true }, () => expect(sim.player.action).toBe('move'))
    expect(sim.player.receiveHit(10, inFront())).toBe('hurt')
    run(1.5)
    sim.player.press('attack')
    run(0.1)
    expect(sim.player.action).toBe('attack')
  })

  it('使っている途中で外すと、その行動をやめる', () => {
    ready()
    sim.player.press('attack')
    run(0.1)
    sim.adventure.inventory.unequip('ironSword')
    run(DT * 2)
    expect([sim.player.action, sim.player.armed, heard('swing')]).toEqual(['move', true, 0])
    run(1, { guard: true })
    expect(sim.player.action).toBe('guard')
    sim.adventure.inventory.unequip('kiteShield')
    run(DT * 2, { guard: true })
    expect([sim.player.action, sim.player.armed]).toEqual(['move', false])
  })
})

describe('野犬', () => {
  it('巡回し、気付くと追跡、旋回、予備動作を経て噛みつく', () => {
    place(sim.player.body, 0, 12, 0)
    houndAt(11)
    const states: string[] = []
    let struckAt = -1
    let windupAt = -1
    for (let i = 0; i < 60 * 14 && sim.player.health === PLAYER_COMBAT.maxHealth; i++) {
      sim.step(DT, IDLE)
      const { state } = sim.enemies[0]!.getPose(1)
      if (states.at(-1) !== state) {
        states.push(state)
        if (state === 'attack') windupAt = i
      }
      struckAt = i
    }
    expect(states.join(' ')).toMatch(/alert chase circle.* attack/)
    expect(sim.player.health).toBeLessThan(PLAYER_COMBAT.maxHealth)
    // 見てから反応できるだけの予備動作がある
    expect((struckAt - windupAt) * DT).toBeGreaterThan(0.55)
  })

  it('壁や岩を通り抜けず、同時に飛びかかるのは1匹だけ', () => {
    const { walls } = { walls: sim.layout.blocks }
    const random = createRandom(8)
    place(sim.player.body, 0, -15, 0)
    sim.enemies.forEach((hound, i) => place(hound.body, -3 + i * 3, -5, Math.PI))
    let angle = 0
    let nearest = Infinity
    // 毎ステップの照合は最も悪い値だけを残し、最後にまとめて確かめる
    let attackers = 0
    let lowest = Infinity
    let intrusions = 0
    for (let i = 0; i < 60 * 40; i++) {
      if (i % 40 === 0) angle = random() * Math.PI * 2
      sim.player.health = PLAYER_COMBAT.maxHealth
      sim.step(DT, { ...IDLE, y: 1, cameraYaw: angle })
      attackers = Math.max(attackers, sim.enemies.filter((hound) => hound.attacking).length)
      for (const hound of sim.enemies) {
        const { x, y, z } = hound.body.position
        nearest = Math.min(nearest, Math.hypot(x - sim.player.body.position.x, z - sim.player.body.position.z))
        lowest = Math.min(lowest, y - sim.terrain.heightAt(x, z))
        for (const wall of walls) {
          if (wall.yaw || y > wall.height - 0.1) continue
          const inside = Math.abs(x - wall.x) < wall.width / 2 + 0.2 && Math.abs(z - wall.z) < wall.depth / 2 + 0.2
          if (inside) intrusions++
        }
      }
    }
    expect(attackers).toBeLessThanOrEqual(1)
    expect(lowest).toBeGreaterThan(-0.1)
    expect(intrusions).toBe(0)
    expect(nearest).toBeLessThan(2)
  })
})
