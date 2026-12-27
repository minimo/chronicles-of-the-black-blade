import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { BALANCE } from '../../data/balance'
import { PLAYER_COMBAT } from '../../data/combat'
import { GRAUEN } from '../../data/counties/grauen'
import { SHRINES } from '../../data/counties/grauen/places'
import { HOUND } from '../../data/hound'
import { STARTING_GEAR } from '../../data/items'
import { MAGIC, SPELLS } from '../../data/magic'
import { CHESTS, INTERACTION } from '../../data/places'
import { restingFires } from '../../data/rest'
import { SIMULATION } from '../../data/simulation'
import type { EnemySpawn } from '../../data/world'
import { Simulation, type StepIntent } from '../../game/core/Simulation'
import { describeJournal, describePlay } from '../../game/core/snapshots'
import type { Enemy } from '../../game/entities/Enemy'
import type { Livestock } from '../../game/entities/Livestock'
import type { CombatEvent } from '../../game/systems/combatEvents'
import { Campfire, Conversation, Slumber, type Dialogue } from '../../game/systems/conversation'
import { parseSave } from '../../game/systems/saveData'
import type { GameAction } from '../../game/types'
import { loadMotions } from './loadMotions'

const DT = SIMULATION.fixedStep
const IDLE: StepIntent = { x: 0, y: 0, sprint: false, guard: false, cameraYaw: 0 }
const RESTING_FIRES = restingFires(GRAUEN)
let sim: Simulation
let events: CombatEvent[]
let dialogues: Dialogue[]
let saves: number

async function start (spawns: readonly EnemySpawn[]): Promise<void> {
  events = []
  dialogues = []
  saves = 0
  sim = await Simulation.create((event) => events.push(event), spawns)
  sim.host = { converse: (dialogue) => dialogues.push(dialogue), save: () => saves++ }
}

beforeEach(() => start([{ kind: 'hound', x: 0, z: 22, yaw: Math.PI }]))
afterEach(() => sim.dispose())

function run (seconds: number, intent: Partial<StepIntent> = {}, hidden = true, talking = false): void {
  for (let i = 0; i < Math.round(seconds / DT); i++) sim.step(DT, { ...IDLE, ...intent }, hidden, talking)
}

function place (x: number, z: number, yaw: number, who: { body: Enemy['body'] } = sim.player): void {
  who.body.teleport({ x, y: sim.terrain.heightAt(x, z) + 0.03, z }, yaw)
  sim.physics.step()
}

/** 敵をその場所に置き、主人公に気付くまで進める */
function provoke (x: number, z: number, yaw: number): void {
  const foe = sim.enemies[0]!
  place(x, z, yaw, foe)
  for (let i = 0; i < 120 && !foe.threatening; i++) run(DT, {}, false)
  expect(foe.threatening).toBe(true)
}

const count = (type: CombatEvent['type']) => events.filter((event) => event.type === type).length

it('ふつうの旅人は魔術を使えず、画面と手帳に魔力も魔術も出ない', () => {
  const { player } = sim
  place(0, 12, 0)
  player.health = 30
  for (const action of ['spell3', 'cast', 'nextSpell', 'cast', 'previousSpell', 'cast'] as const) {
    sim.press(action)
    run(0.5)
    expect([player.action, player.spell]).toEqual(['move', 'bolt'])
  }
  expect([count('chant'), count('fizzle'), count('bolt'), player.health]).toEqual([0, 0, 0, 30])
  expect(describePlay(sim).magic).toBeNull()
  expect(describeJournal(sim, '旅人', 'status').mana).toBeNull()
})

/** 今の旅では使えない。使えるようになったときの働きを確かめておく */
describe('魔術', () => {
  beforeEach(() => { sim.player.knowsMagic = true })

  it('唱え終える時刻が、演技の長さに収まっている', () => {
    const motions = loadMotions('hero')
    for (const [spell, clip] of [['bolt', 'castBolt'], ['barrier', 'castBarrier'], ['heal', 'castHeal']] as const) {
      const { castTime, cancelFrom, duration } = SPELLS[spell]
      expect(motions.clip(clip).duration).toBeCloseTo(duration, 1)
      expect(castTime).toBeLessThan(cancelFrom)
      expect(cancelFrom).toBeLessThan(duration)
    }
    for (const [clip, { duration, touchAt }] of Object.entries(INTERACTION.gestures)) {
      expect(motions.clip(clip).duration).toBeCloseTo(duration, 1)
      expect(touchAt).toBeLessThan(duration)
    }
  })

  it('数字で直に、前後の切り替えで順に魔術を選べ、唱えている途中でも効果は変わらない', () => {
    const { player } = sim
    const after = (action: GameAction) => { sim.press(action); return player.spell }
    expect(describePlay(sim).magic).toMatchObject({ mana: MAGIC.maxMana, spell: 'bolt' })
    expect([after('spell3'), after('spell2'), after('spell1')]).toEqual(['heal', 'barrier', 'bolt'])
    expect([after('nextSpell'), after('nextSpell'), after('nextSpell')]).toEqual(['barrier', 'heal', 'bolt'])
    expect([after('previousSpell'), after('previousSpell')]).toEqual(['heal', 'barrier'])
    expect(after('attack')).toBe('barrier')
    run(2)
    sim.press('cast')
    run(0.2)
    expect([player.action, after('spell1')]).toEqual(['cast', 'bolt'])
    run(1)
    expect([count('barrier'), count('bolt')]).toEqual([1, 0])
  })

  it('弾丸は、狙った向きへ体を回しながら唱え、離れた敵に当たる', () => {
    place(0, 12, 2)
    const hound = sim.enemies[0]!
    const { health } = hound
    sim.player.press('cast')
    run(SPELLS.bolt.castTime - 0.05)
    expect(count('bolt')).toBe(0)
    run(1.2)
    expect(count('bolt')).toBe(1)
    // 当たった部位の倍率と、気付かれていない間の回復の分だけ幅がある
    expect(health - hound.health).toBeGreaterThan(MAGIC.bolt.damage * 0.8)
    expect(sim.player.mana).toBeLessThan(MAGIC.maxMana)
    expect(sim.bolts.active).toHaveLength(0)
  })

  it('続けては唱えられず、魔力が足りなければ途切れる', () => {
    place(0, 12, 0)
    sim.player.press('cast')
    run(1)
    sim.player.press('cast')
    run(0.2)
    expect(count('chant')).toBe(1)
    run(1.5)
    sim.player.mana = SPELLS.bolt.cost - 3
    sim.player.press('cast')
    run(0.1)
    expect([count('chant'), count('fizzle')]).toEqual([1, 1])
    run(4)
    expect(sim.player.mana).toBeGreaterThan(SPELLS.bolt.cost)
  })

  it('壁の向こうの敵は狙わず、壁で弾ける', () => {
    // 遺跡の広間の南の壁を挟む
    place(-4, -5, Math.PI)
    place(-4, -13, 0, sim.enemies[0]!)
    const { health } = sim.enemies[0]!
    sim.player.press('cast')
    run(1.4, { cameraYaw: Math.PI })
    expect(count('boltBurst')).toBe(1)
    expect(sim.enemies[0]!.health).toBe(health)
  })

  it('障壁は受ける傷を半分にし、時間が過ぎると消える', () => {
    const { player } = sim
    place(0, 12, 0)
    player.spell = 'barrier'
    player.press('cast')
    run(1.4)
    expect(player.barrierTime).toBeGreaterThan(0)
    player.receiveHit(40, { x: 0, y: 0, z: 14 })
    expect(player.health).toBeCloseTo(PLAYER_COMBAT.maxHealth - 40 * (1 - MAGIC.barrier.reduction), 5)
    run(MAGIC.barrier.duration)
    expect([player.barrierTime, count('barrierEnd')]).toEqual([0, 1])
  })

  it('癒やしは体力を戻し、唱える途中でよろめくと、魔力を失わずに途切れる', () => {
    const { player } = sim
    place(0, 12, 0)
    player.health = 30
    player.spell = 'heal'
    player.press('cast')
    run(0.5)
    player.receiveHit(5, { x: 0, y: 0, z: 14 })
    expect(player.mana).toBe(MAGIC.maxMana)
    run(1.6)
    expect(player.health).toBe(25)
    player.press('cast')
    run(1.8)
    expect(player.health).toBeCloseTo(25 + MAGIC.heal.amount, 5)
    // 元気なときは唱えない
    player.health = PLAYER_COMBAT.maxHealth
    run(SPELLS.heal.cooldown)
    const { mana } = player
    player.press('cast')
    run(0.3)
    expect(player.action).toBe('move')
    expect(player.mana).toBeGreaterThanOrEqual(mana)
  })
})

describe('装備と黒の剣', () => {
  /** 野犬の目の前で斬る */
  const slash = () => {
    const hound = sim.enemies[0]!
    place(0, 12, 0)
    if (!sim.player.armed) {
      sim.player.press('toggleWeapon')
      run(0.7)
    }
    place(0, 13.2, Math.PI, hound)
    const { health } = hound
    sim.player.press('attack')
    run(0.8)
    return health - hound.health
  }

  it('強い剣ほど深い傷を与え、防具で受ける傷が減る', () => {
    const { inventory } = sim.adventure
    const iron = slash()
    inventory.add('steelSword')
    inventory.equip('steelSword')
    sim.enemies[0]!.respawn()
    expect(slash() / iron).toBeCloseTo(1.3, 1)
    inventory.add('plateArmor')
    inventory.equip('plateArmor')
    sim.player.health = 100
    sim.player.receiveHit(30, { x: 0, y: 0, z: 20 })
    expect(100 - sim.player.health).toBeLessThan(26)
  })

  it('黒の剣で倒すと体力が戻り、鉄の剣では戻らない。野犬では均衡は動かない', () => {
    const hound = sim.enemies[0]!
    for (const sword of ['ironSword', 'blackSword'] as const) {
      sim.adventure.inventory.add(sword)
      sim.adventure.inventory.equip(sword)
      hound.respawn()
      sim.player.health = 50
      place(0, 12, 0)
      if (!sim.player.armed) {
        sim.player.press('toggleWeapon')
        run(0.7)
      }
      place(0, 13.2, Math.PI, hound)
      Object.assign(hound, { health: 1 })
      sim.player.press('attack')
      run(0.8)
      expect(hound.alive).toBe(false)
      const black = sword === 'blackSword'
      expect(sim.player.health).toBe(black ? 50 + BALANCE.soulDrain.heal : 50)
      expect(sim.adventure.balance.value).toBe(0)
      expect(count('soul')).toBe(black ? 1 : 0)
    }
    expect(sim.drops.active.filter(({ piece }) => piece.id === 'houndPelt').length).toBeGreaterThan(0)
  })

  it('均衡は、黒の剣で混沌の勢力を斬ったときだけ法へ傾く。人を斬っても、鉄の剣で斬っても動かない', async () => {
    const tilt: number[] = []
    for (const [kind, sword] of [['marauder', 'blackSword'], ['wraith', 'ironSword'], ['wraith', 'blackSword']] as const) {
      sim.dispose()
      await start([{ kind, x: 0, z: 22, yaw: Math.PI }])
      const foe = sim.enemies[0]!
      sim.adventure.inventory.add('blackSword')
      sim.adventure.inventory.equip(sword)
      place(0, 12, 0)
      sim.player.press('toggleWeapon')
      run(0.7)
      // 背中へ斬り付け、盾で防がれないようにする
      place(0, 13.2, 0, foe)
      Object.assign(foe, { health: 1 })
      sim.player.press('attack')
      run(0.8)
      expect(foe.alive, `${kind} ${sword}`).toBe(false)
      tilt.push(sim.adventure.balance.value)
    }
    expect(tilt).toEqual([0, 0, BALANCE.soulDrain.shift.wraith])
    expect(tilt[2]).toBeLessThan(0)
  })
})

describe('触れられる物', () => {
  it('武器を納めてから宝箱を開け、二度は開けられない', () => {
    const { x, z, yaw } = CHESTS.fort
    place(x + Math.sin(yaw) * 1.1, z + Math.cos(yaw) * 1.1, yaw + Math.PI)
    sim.player.press('toggleWeapon')
    run(0.8)
    expect(sim.reachable?.spot.kind).toBe('chest')
    sim.player.press('interact')
    run(0.3)
    expect(sim.player.action).toBe('sheathe')
    run(2.2)
    expect([sim.player.armed, sim.adventure.openedChests.has('fort'), count('openChest')]).toEqual([false, true, 1])
    expect(sim.reachable?.spot.kind).not.toBe('chest')
  })

  it('祠で祈ると傷が癒えて記録される。敵に追われていても祈れる', () => {
    const { x, z, yaw } = SHRINES[1]!
    place(x + Math.sin(yaw) * 1.6, z + Math.cos(yaw) * 1.6, yaw + Math.PI)
    sim.player.health = 20
    provoke(x + Math.sin(yaw) * 7, z + Math.cos(yaw) * 7, yaw + Math.PI)
    expect(sim.reachable?.spot.kind).toBe('shrine')
    sim.player.press('interact')
    run(INTERACTION.gestures.touch.touchAt + 0.05, {}, false)
    expect([sim.player.health, saves]).toEqual([PLAYER_COMBAT.maxHealth, 1])
  })

  it('集落の焚き火のそばでは、朝か夜まで過ごせる。略奪者の野営地の焚き火では過ごせない', () => {
    const beside = ({ x, z }: { x: number, z: number }) => {
      place(x, z - 1.6, 0)
      run(0.1)
      return sim.reachable?.spot.kind
    }
    for (const fire of RESTING_FIRES) {
      expect(beside(fire)).toBe('campfire')
      sim.player.press('interact')
      run(0.1)
    }
    expect(dialogues.map((dialogue) => dialogue instanceof Campfire)).toEqual([true, true])
    for (const fire of GRAUEN.campfires.filter((fire) => !RESTING_FIRES.includes(fire))) expect(beside(fire)).toBeUndefined()
  })

  it('朝や夜まで過ごすと、傷が癒え、住人はその時刻の居場所に、敵は元の場所にいる', async () => {
    sim.dispose()
    await start([{ kind: 'hound', x: 0, z: 22 }, { kind: 'hound', x: 6, z: 22 }])
    const [{ x, z }] = RESTING_FIRES as [typeof RESTING_FIRES[number]]
    const [wounded, slain] = sim.enemies as [Enemy, Enemy]
    slain.receiveHit({ part: 'body', damage: 9999, stagger: 0, heavy: false, direction: { x: 0, y: 0, z: 1 }, knockback: 0 })
    place(0, 40, 0, wounded)
    Object.assign(wounded, { health: 5 })
    place(x, z - 1.6, 0)
    Object.assign(sim.player, { health: 20, mana: 5, stamina: 10 })
    const activities = () => new Set(sim.villagers.map((villager) => villager.getPose(1).activity))

    sim.clock.reset(1)
    sim.restUntil(7)
    run(DT)
    expect(sim.clock.hour).toBe(7)
    expect([sim.player.health, sim.player.mana, sim.player.stamina]).toEqual([PLAYER_COMBAT.maxHealth, MAGIC.maxMana, PLAYER_COMBAT.maxStamina])
    expect(count('rest')).toBe(1)
    expect(sim.villagers.every(({ phase }) => phase === 'day')).toBe(true)
    expect([wounded.health, slain.alive]).toEqual([HOUND.maxHealth, true])
    expect(Math.hypot(wounded.body.position.x, wounded.body.position.z - 22)).toBeLessThan(1)
    // 主人公は、過ごす前と同じ所にいる
    expect(Math.hypot(sim.player.body.position.x - x, sim.player.body.position.z - z + 1.6)).toBeLessThan(0.05)

    sim.restUntil(20)
    run(DT)
    expect([...activities()].filter((activity) => activity !== 'sit' && activity !== 'chat')).toEqual([])
  })

  it('村の住人に話しかけると会話が開き、話している間は動かずにこちらを向く', () => {
    const keeper = sim.villagers.find(({ id }) => id === 'keeper')!
    const { x, z } = keeper.body.position
    place(x + 1.6, z, -Math.PI / 2)
    run(0.1)
    expect(sim.reachable?.spot.name).toBe('セナ')
    sim.player.press('interact')
    run(1.5)
    expect(dialogues).toHaveLength(1)
    const pose = keeper.getPose(1)
    expect(pose.activity).toBe('talk')
    expect(pose.speed).toBeCloseTo(0, 3)
    expect(Math.sin(pose.yaw)).toBeGreaterThan(0.95)
    sim.endDialogue()
    run(0.2)
    expect(keeper.getPose(1).activity).not.toBe('talk')
  })

  it('眠っている住人に話しかけると、寝ている様子だけが出て、起き上がらない。起きていれば夜でも話せる', () => {
    const merchant = sim.villagers.find(({ id }) => id === 'merchant')!
    const approach = (hour: number, { x, z }: { x: number, z: number }) => {
      sim.clock.reset(hour)
      sim.villagers.forEach((villager) => villager.reset(hour))
      const { position } = merchant.body
      const y = sim.physics.floorHeight(x, z, position.y + 1.2)! + 0.03
      sim.player.body.teleport({ x, y, z }, Math.atan2(position.x - x, position.z - z))
      sim.physics.step()
      run(0.1)
      expect(sim.reachable?.spot.name).toBe('オルベ')
      sim.player.press('interact')
      run(1.5)
    }
    approach(1, merchant.residence.bed)
    expect(dialogues).toHaveLength(1)
    expect(dialogues[0]).toBeInstanceOf(Slumber)
    expect(dialogues[0]!.view).toMatchObject({ speaker: '', text: '寝ているようだ' })
    expect(dialogues[0]!.choose(0)).toBe(false)
    expect([merchant.getPose(1).activity, sim.player.action]).toEqual(['sleep', 'move'])
    sim.endDialogue()

    approach(20, merchant.residence.seat)
    expect(dialogues[1]).toBeInstanceOf(Conversation)
    expect(merchant.getPose(1).activity).toBe('chat')
    sim.endDialogue()
  })

  it('コントローラーの回避ボタンは、住人の前では話しかけ、離れていれば回避になる', () => {
    const { x, z } = sim.villagers.find(({ id }) => id === 'keeper')!.body.position
    place(x + 1.6, z, -Math.PI / 2)
    sim.player.press('toggleWeapon')
    run(0.8)
    expect([sim.player.armed, sim.reachable?.spot.name]).toEqual([true, 'セナ'])
    // 納刀している間に続けて押しても、回避に変わらない
    for (let i = 0; i < 3; i++) {
      sim.press('interactOrDodge')
      run(0.1)
      expect(sim.player.action).toBe('sheathe')
    }
    run(1.5)
    expect([sim.player.armed, dialogues.length]).toEqual([false, 1])
    sim.endDialogue()

    place(0, 12, 0)
    run(0.1)
    expect(sim.reachable).toBeNull()
    sim.press('interactOrDodge')
    run(0.1)
    expect([sim.player.action, dialogues.length]).toEqual(['dodge', 1])
  })

  it('コントローラーの回避ボタンは、敵に追われていても宝箱の前では開け、構えている間は回避になる', () => {
    const { x, z, yaw } = CHESTS.camp
    const front = () => place(x + Math.sin(yaw) * 1.1, z + Math.cos(yaw) * 1.1, yaw + Math.PI)
    front()
    provoke(x + Math.sin(yaw) * 7, z + Math.cos(yaw) * 7, yaw + Math.PI)
    expect(sim.reachable?.spot.kind).toBe('chest')
    // 手を伸ばしている間に続けて押しても、回避で中断しない
    for (let i = 0; i < 2; i++) {
      sim.press('interactOrDodge')
      run(0.2, {}, false)
      expect(sim.player.action).toBe('interact')
    }
    run(0.2, {}, false)
    expect(sim.adventure.openedChests.has('camp')).toBe(true)

    sim.enemies[0]!.banish()
    sim.adventure.openedChests.clear()
    run(1.5)
    front()
    sim.player.press('toggleWeapon')
    run(0.8)
    run(0.5, { guard: true })
    expect([sim.player.action, sim.reachable?.spot.kind]).toEqual(['guard', 'chest'])
    sim.press('interactOrDodge')
    run(DT, { guard: true })
    expect(sim.player.action).toBe('dodge')
  })

  it('敵に追われていても住人と話せ、話している間は敵と飛んでいる塊が止まり、話し終えると続きから動く', () => {
    const { x, z } = sim.villagers.find(({ id }) => id === 'keeper')!.body.position
    const foe = sim.enemies[0]!
    place(x + 1.6, z, -Math.PI / 2)
    provoke(x + 6, z, -Math.PI / 2)
    // 動かない住人に敵が重なっているときに話しかける
    place(x, z + 0.3, -Math.PI / 2, foe)
    Object.assign(foe, { health: 5 })
    const { position } = sim.player.body
    sim.projectiles.launch({ x: position.x + 4, y: position.y + 1.2, z: position.z }, position)
    sim.press('interactOrDodge')
    run(DT, {}, false)
    expect(dialogues[0]).toBeInstanceOf(Conversation)
    const scene = () => {
      const { state, stateTime, position } = foe.getPose(1)
      return { state, stateTime, position, foe: foe.health, orb: { ...sim.projectiles.active[0]!.position }, player: sim.player.health }
    }
    const before = scene()
    expect(before.player).toBe(PLAYER_COMBAT.maxHealth)
    run(20, {}, true, true)
    expect(scene()).toEqual(before)
    expect(foe.threatening).toBe(true)

    sim.endDialogue()
    // 止まっていた間の押し合いが溜まって、敵が飛んでいかない
    run(2 * DT, {}, false)
    const after = foe.body.position
    expect(Math.hypot(after.x - before.position.x, after.z - before.position.z)).toBeLessThan(1)
    run(1, {}, false)
    expect(sim.player.health).toBeLessThan(PLAYER_COMBAT.maxHealth)
  })

  it('話している間は、相手のほかの住人、家畜、戸が止まり、主人公の回復も進まない', () => {
    const { player } = sim
    const keeper = sim.villagers.find(({ id }) => id === 'keeper')!
    const { x, z } = keeper.body.position
    place(x + 1.6, z, -Math.PI / 2)
    run(DT, {}, false)
    sim.press('interactOrDodge')
    run(DT, {}, false)
    expect(dialogues[0]).toBeInstanceOf(Conversation)
    // 羊どうしが重なったまま、会話に入ったことにする
    const [sheep, mate] = sim.livestock.filter(({ kind }) => kind === 'sheep') as [Livestock, Livestock]
    place(mate.body.position.x + 0.1, mate.body.position.z, mate.body.yaw, sheep)
    Object.assign(player, { stamina: 10, mana: 5, barrier: 4 })
    const away = keeper.body.yaw
    const others = () => ({
      people: sim.villagers.filter((villager) => villager !== keeper).map((villager) => villager.getPose(1)),
      herd: sim.livestock.map((animal) => animal.getPose(1)),
      doors: sim.doors.map((door) => door.angleAt(1))
    })
    const hero = () => [player.stamina, player.mana, player.barrierTime]
    const [before, strength] = [others(), hero()]
    run(10, {}, true, true)
    expect(others()).toEqual(before)
    expect(hero()).toEqual(strength)
    expect(keeper.getPose(1).activity).toBe('talk')
    expect(keeper.body.yaw).not.toBe(away)

    // 話し終えれば、どちらもまた動く。止まっていた間の押し合いが溜まって、家畜が飛んでいかない
    const from = { ...sheep.body.position }
    sim.endDialogue()
    run(2 * DT, {}, false)
    expect(Math.hypot(sheep.body.position.x - from.x, sheep.body.position.z - from.z)).toBeLessThan(1)
    run(3, {}, false)
    const after = others()
    expect(after.people).not.toEqual(before.people)
    expect(after.herd).not.toEqual(before.herd)
    expect(player.stamina).toBeGreaterThan(10)
    expect(player.mana).toBeGreaterThan(5)
  })

  it('話している間に、倒した敵は倒れ込むところまで動く', () => {
    const { x, z } = sim.villagers.find(({ id }) => id === 'keeper')!.body.position
    place(x + 1.6, z, -Math.PI / 2)
    provoke(x + 6, z, -Math.PI / 2)
    sim.enemies[0]!.receiveHit({ part: 'body', damage: 9999, stagger: 0, heavy: false, direction: { x: 1, y: 0, z: 0 }, knockback: 0 })
    run(1, {}, true, true)
    expect(sim.enemies[0]!.getPose(1)).toMatchObject({ state: 'dead' })
    expect(sim.enemies[0]!.getPose(1).stateTime).toBeGreaterThan(0.9)
  })
})

describe('均衡で変わる敵と、保存からの再開', () => {
  beforeEach(async () => {
    sim.dispose()
    await start(GRAUEN.enemies)
  })

  const present = (kind: string) => sim.enemies.filter((enemy) => enemy.kind === kind && enemy.present).length

  it('混沌へ傾くと亡霊が増える。目の前では現れも消えもしない', () => {
    const before = present('wraith')
    sim.adventure.balance.value = 90
    run(0.1)
    expect(present('wraith')).toBeGreaterThan(before + 2)
    // 近くにいる間は現れず、離れてから現れる
    place(-160, 90, 0)
    run(0.1)
    const index = sim.enemies.findIndex((enemy, i) => enemy.kind === 'wraith' && GRAUEN.enemies[i]!.balance?.from === 22)
    const { x, z } = GRAUEN.enemies[index]!
    place(x + 12, z, 0)
    sim.adventure.balance.value = 0
    run(0.1)
    expect(sim.enemies[index]!.present).toBe(true)
    place(-160, 90, 0)
    run(0.1)
    expect(sim.enemies[index]!.present).toBe(false)
  })

  it('地形より低い所の記録を読んでも、地面に埋まらずに立つ', () => {
    const [x, z] = [-20, 60]
    const ground = sim.terrain.heightAt(x, z)
    sim.load({ ...sim.save('灰の人'), position: { x, y: ground - 3, z } })
    run(1)
    expect(sim.player.body.position.y).toBeGreaterThan(ground - 0.1)
    expect(sim.player.body.position.y).toBeLessThan(ground + 0.2)
  })

  it('保存した所と状態から再開し、倒した青銅喰いは戻らない', () => {
    place(40, 88, 1.2)
    sim.player.health = 64
    sim.adventure.slay('beast')
    sim.adventure.open('camp')
    sim.adventure.accept('marauders')
    const saved = parseSave(JSON.parse(JSON.stringify(sim.save('灰の人'))))!
    place(-100, 88, 0)
    sim.adventure.slay('marauder')
    sim.player.health = 0.1
    sim.player.receiveHit(20, { x: 0, y: 0, z: 0 })
    expect(sim.player.alive).toBe(false)
    sim.load(saved)
    run(0.1)
    const { position } = sim.player.body
    expect(Math.hypot(position.x - 40, position.z - 88)).toBeLessThan(0.1)
    expect([sim.player.alive, Math.round(sim.player.health)]).toEqual([true, 64])
    expect(sim.adventure.quests.records.get('marauders')).toEqual({ stage: 'active', count: 0 })
    expect(sim.adventure.openedChests.has('camp')).toBe(true)
    expect(present('beast')).toBe(0)
    sim.reset()
    expect([present('beast'), sim.adventure.openedChests.size, sim.adventure.inventory.gold]).toEqual([1, 0, STARTING_GEAR.gold])
  })
})
