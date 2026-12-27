import { BALANCE } from '../../data/balance'
import { PLAYER_COMBAT } from '../../data/combat'
import { FIRST_COUNTY } from '../../data/counties'
import type { County } from '../../data/county'
import { DOOR } from '../../data/dwellings'
import { gatherHomesteads } from '../../data/homesteads'
import { ITEMS } from '../../data/items'
import { HERDING } from '../../data/livestock'
import { LOOT } from '../../data/loot'
import { MAGIC } from '../../data/magic'
import { PEOPLE } from '../../data/people'
import { INSCRIPTIONS, INTERACTION } from '../../data/places'
import { PLAYER } from '../../data/player'
import { REST, restingFires } from '../../data/rest'
import { VILLAGER, type Stop } from '../../data/routines'
import { SIMULATION } from '../../data/simulation'
import { WORLD, type EnemySpawn } from '../../data/world'
import { PathFinder } from '../ai/PathFinder'
import { Beast } from '../entities/Beast'
import { Door } from '../entities/Door'
import type { Enemy } from '../entities/Enemy'
import type { EnemyEnvironment } from '../entities/EnemyBase'
import { Hound } from '../entities/Hound'
import { createHerds, type Livestock } from '../entities/Livestock'
import { Marauder } from '../entities/Marauder'
import { Player, type Bearing, type PlayerIntent } from '../entities/Player'
import { createVillagers, type Villager } from '../entities/Villager'
import { Wraith } from '../entities/Wraith'
import { Adventure } from '../systems/Adventure'
import { Bolts } from '../systems/Bolts'
import { Clock } from '../systems/Clock'
import type { CombatEvent } from '../systems/combatEvents'
import { resolveCombat } from '../systems/CombatSystem'
import { Campfire, Conversation, Reading, Slumber, type Dialogue } from '../systems/conversation'
import { Drops, type Drop } from '../systems/Drops'
import { findSpot, reachOf, type Spot } from '../systems/interactions'
import type { Ladder } from '../systems/ladder'
import { PhysicsWorld } from '../systems/PhysicsWorld'
import { Projectiles } from '../systems/Projectiles'
import { SAVE_VERSION, type SaveData } from '../systems/saveData'
import type { GameAction, Vec3 } from '../types'
import { Terrain } from '../world/Terrain'
import { buildWorldColliders, createWorldLayout, type WorldLayout } from '../world/worldLayout'
import { createRandom, localToWorld, wrapAngle } from './math'

/** 進行の側から、画面や保存の仕組みへ頼むこと */
export interface SimulationHost {
  /** 会話や刻文の画面を開く */
  converse: (dialogue: Dialogue) => void
  /** 祠で休んだ所を記録する */
  save: () => void
}

export type StepIntent = Omit<PlayerIntent, 'assistYaw' | 'focusYaw' | 'findEnemy' | 'aimYaw' | 'launchBolt' | 'interaction' | 'talking'>

/** ゲームの進行。描画と入力機器に依存せず、単体で動かしてテストできる */
export class Simulation {
  readonly terrain: Terrain
  readonly layout: WorldLayout
  readonly player: Player
  readonly enemies: Enemy[]
  readonly projectiles: Projectiles
  readonly bolts: Bolts
  /** 倒した敵が地面に落とした物 */
  readonly drops: Drops
  readonly adventure: Adventure
  readonly clock = new Clock()
  readonly villagers: Villager[]
  readonly livestock: Livestock[]
  readonly doors: Door[]
  host: SimulationHost | null = null
  /** 手の届く所にある、触れられる物と、その方角 */
  reachable: { spot: Spot, yaw: number } | null = null
  kills = 0
  private readonly spots: Spot[]
  private readonly paths: PathFinder
  /** 直前の命中が剣によるものか。黒の剣の力は、剣で倒したときだけ働く */
  private bladeStruck = false
  private hitStop = 0
  private focused: Enemy | null = null
  /** 構えてから、注視する敵を選び終えたか。構えを解くまで選び直さない */
  private focusChosen = false

  /** spawns は敵の配置。渡さなければ郡の配置を使う */
  static async create (
    emit: (event: CombatEvent) => void = () => {}, spawns?: readonly EnemySpawn[], county: County = FIRST_COUNTY
  ): Promise<Simulation> {
    return new Simulation(await PhysicsWorld.create(SIMULATION.fixedStep), county, emit, spawns ?? county.enemies)
  }

  private constructor (
    readonly physics: PhysicsWorld, readonly county: County, private readonly emit: (event: CombatEvent) => void,
    private readonly spawns: readonly EnemySpawn[]
  ) {
    this.terrain = new Terrain(county)
    this.layout = createWorldLayout(this.terrain)
    buildWorldColliders(physics, this.terrain, this.layout)
    const { seed, spawn: { x, z, yaw } } = county
    const report = (event: CombatEvent) => {
      this.emit(event)
      if (event.type === 'foeDeath') this.reward(event.kind, event.position, event.home)
    }
    this.adventure = new Adventure(report, createRandom(seed + 6), () => this.player.body.position)
    this.player = new Player(physics, this.onGround(x, z), yaw, report, this.adventure.inventory)
    this.projectiles = new Projectiles(physics, report)
    this.bolts = new Bolts(physics, report)
    this.drops = new Drops(physics, (x, z) => this.terrain.heightAt(x, z), createRandom(seed + 9))
    this.livestock = createHerds(physics, county.herds, createRandom(seed + HERDING.seed), (x, z) => this.onGround(x, z))
    this.doors = this.layout.doorways.map((doorway) => new Door(physics, doorway, report))
    // 形状クエリは直前の step で登録されたコライダーを参照する。住人の立てる所を調べる前に一度進める
    physics.step()
    this.paths = new PathFinder(physics, (x, z) => this.terrain.heightAt(x, z), gatherHomesteads(county.homesteads).plots)
    this.villagers = createVillagers(physics, this.paths, county.residents, this.layout.rooms, createRandom(seed + 8), this.feed)
    this.villagers.forEach((villager) => villager.reset(this.clock.hour))
    this.spots = this.createSpots(report)
    const environment = { physics, random: createRandom(seed + 2), emit: report }
    this.enemies = spawns.map((spawn) => this.createEnemy(spawn, environment))
    this.banishStrangers()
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

  /** 触れられる物の一覧。配置は見た目や当たり判定と同じデータから作る */
  private createSpots (report: (event: CombatEvent) => void): Spot[] {
    const { adventure, county, layout } = this
    const always = () => true
    const chests = layout.chests.map(({ id, position }): Spot => {
      return {
        kind: 'chest', name: '宝箱', gesture: 'open', reach: reachOf('chest'),
        position: () => position, available: () => !adventure.openedChests.has(id),
        act: () => {
          if (adventure.open(id)) report({ type: 'openChest', position })
        }
      }
    })
    const tablets = layout.tablets.map(({ id, position }): Spot => {
      return {
        kind: 'tablet', name: INSCRIPTIONS[id].title, gesture: 'touch', reach: reachOf('tablet'),
        position: () => position, available: always,
        act: () => {
          report({ type: 'read', position })
          adventure.read(id)
          this.host?.converse(new Reading(id))
        }
      }
    })
    const shrines = county.shrines.map(({ name, x, z }): Spot => {
      const position = this.onGround(x, z)
      return {
        kind: 'shrine', name, gesture: 'touch', reach: reachOf('shrine'), position: () => position, available: always,
        act: () => {
          this.player.recover()
          report({ type: 'rest', position })
          this.host?.save()
        }
      }
    })
    const campfires = restingFires(county).map(({ x, z }): Spot => {
      const position = this.onGround(x, z)
      return {
        kind: 'campfire', name: REST.name, gesture: null, reach: reachOf('campfire'), position: () => position, available: always,
        act: () => this.host?.converse(new Campfire(this.clock.hour))
      }
    })
    const people = this.villagers.map((villager): Spot => ({
      kind: 'person', name: PEOPLE[villager.id].name, gesture: null, reach: reachOf('person'),
      position: () => villager.body.position, available: always,
      act: () => {
        if (villager.asleep) return this.host?.converse(new Slumber())
        villager.setTalking(true)
        this.host?.converse(new Conversation(villager.id, adventure, villager.phase !== 'day'))
      }
    }))
    return [...chests, ...tablets, ...shrines, ...campfires, ...people, ...layout.ladders.flatMap((ladder) => this.createLadderSpots(ladder))]
  }

  /** 梯子の下と、登り切った床の縁 */
  private createLadderSpots (ladder: Ladder): Spot[] {
    const { foot, yaw, ground, lean, landing } = ladder
    const below = localToWorld([0, ground, 0], foot, yaw)
    const above = localToWorld([0, landing.height, lean * landing.height], foot, yaw)
    /** 主人公が梯子の手前側にいるか。裏側からは登れない */
    const inFront = () => {
      const { x, z } = this.player.body.position
      return (x - foot.x) * Math.sin(yaw) + (z - foot.z) * Math.cos(yaw) < -this.player.body.radius
    }
    const spot = { name: INTERACTION.ladder, gesture: null }
    return [
      { ...spot, kind: 'climb', reach: reachOf('climb'), position: () => below, available: inFront, act: () => this.player.startClimb(ladder, false) },
      { ...spot, kind: 'descend', reach: reachOf('descend'), position: () => above, available: () => true, act: () => this.player.startClimb(ladder, true) }
    ]
  }

  /** 落とし物を拾う。持ち切れなければ、地面に残る */
  private createDropSpot (drop: Drop): Spot {
    const { piece, position } = drop
    return {
      kind: 'item', name: piece.id === 'gold' ? INTERACTION.gold : ITEMS[piece.id].name, gesture: null, reach: reachOf('item'),
      position: () => position, available: () => drop.landed, handy: true, refused: !this.adventure.hasRoomFor(piece),
      act: () => {
        if (!this.adventure.pickUp(piece)) return
        this.drops.remove(drop)
        this.emit({ type: 'pickUp', position, drop })
      }
    }
  }

  /** 会話の画面を閉じた。住人をふだんの暮らしへ戻す */
  endDialogue (): void {
    this.villagers.forEach((villager) => villager.setTalking(false))
  }

  /** 倒した敵が、主人公のいる側へ物を落とす。黒の剣で斬り伏せたなら、その魂を啜って体力に変え、相手に応じて均衡を傾ける */
  private reward (kind: Enemy['kind'], position: Vec3, home: Vec3): void {
    this.kills++
    const { position: { x, z } } = this.player.body
    this.drops.scatter(this.adventure.slay(kind, home), position, Math.atan2(x - position.x, z - position.z), LOOT[kind].scatter)
    if (!this.bladeStruck || this.adventure.inventory.equipment.sword !== 'blackSword') return
    this.player.heal(BALANCE.soulDrain.heal)
    this.adventure.balance.shift(BALANCE.soulDrain.shift[kind])
    this.emit({ type: 'soul', position })
  }

  private onGround (x: number, z: number): Vec3 {
    return { x, y: this.terrain.heightAt(x, z) + PLAYER.controller.offset, z }
  }

  /** ガード中に注視している敵 */
  get focus (): Enemy | null {
    return this.focused
  }

  press (action: GameAction): void {
    this.player.press(action === 'interactOrDodge' ? this.interactOrDodge() : action)
  }

  /**
   * 手の届く落とし物があっても、襲ってくる敵が近ければ、interactOrDodge を回避のままにするか。
   * 落とし物は戦いのさなかに足元へ増えるので、拾う操作を優先すると、群れと戦う間に避けられなくなる
   */
  get dodgeFirst (): boolean {
    return this.reachable?.spot.kind === 'item' && this.near(INTERACTION.wary).some(({ threatening }) => threatening)
  }

  /**
   * 手が空いていれば、敵に追われていても、目の前の物を回避より優先する。落とし物だけは、敵が近ければ回避を優先する。
   * 調べるために納刀している間と、手を伸ばしている間も含め、続けて押したときに回避で中断しないようにする
   */
  private interactOrDodge (): GameAction {
    const free = ['move', 'sheathe', 'interact'].includes(this.player.action)
    return this.reachable && free && !this.dodgeFirst ? 'interact' : 'dodge'
  }

  /**
   * hidden の間、敵は主人公に気付かず、時刻も進まない (題名、序文、会話、焚き火の暗転の画面用)。
   * talking の間は、さらに主人公と話している相手のほかを止め、話し終えたら続きから再開する
   */
  step (dt: number, intent: StepIntent, hidden = false, talking = false): void {
    this.updateFocus(intent.guard)
    if (!hidden) this.clock.advance(dt)
    if (this.hitStop > 0) {
      this.hitStop -= dt
      this.player.hold()
      this.holdOthers()
      return
    }

    const { distance, angle } = PLAYER_COMBAT.assist
    const assistYaw = this.findEnemy(this.player.body.yaw, distance, angle)?.yaw ?? null
    const focusYaw = this.focused && this.bearingTo(this.focused.body.position).yaw
    this.player.inCombat = this.detectCombat()
    this.updateReachable()
    const { reachable } = this
    this.player.update(dt, {
      ...intent, talking, assistYaw, focusYaw, findEnemy: this.findEnemy, launchBolt: this.launchBolt,
      aimYaw: focusYaw ?? this.findBoltTarget(intent.cameraYaw)?.yaw ?? intent.cameraYaw,
      interaction: reachable ? { yaw: reachable.yaw, gesture: reachable.spot.gesture, handy: reachable.spot.handy, act: reachable.spot.act } : null
    })
    const target = hidden || !this.player.alive ? null : this.player.body.position
    if (talking) this.updateTalk(dt)
    else {
      this.updateEnemies(dt, target)
      this.updateVillagers(dt)
      this.updateLivestock(dt)
      this.updateDoors(dt)
      this.drops.update(dt)
    }
    this.separate(talking)
    if (talking) this.physics.step()
    else this.fight(dt, target)

    this.mendBridge(false)
    const { position } = this.player.body
    if (this.terrain.isFatal(position.x, position.y, position.z)) this.player.perish()
    const { x, z, yaw } = this.county.spawn
    if (position.y < WORLD.killHeight) this.player.placeAt(this.onGround(x, z), yaw)
  }

  /** 終えた依頼の数だけ、吊り橋の修理を進める。目の前で姿が変わらないよう、離れている間か、画面が暗い間 (unseen) に入れ替える */
  private mendBridge (unseen: boolean): void {
    const { adventure, county: { bridge }, player: { body: { position } } } = this
    if (!bridge || (!unseen && Math.hypot(position.x - bridge.x, position.z - bridge.z) < WORLD.bridgeUnseen)) return
    adventure.bridgeStage = bridge.stages.filter(({ after }) => adventure.quests.finished >= after).length - 1
  }

  /** 主人公のほかを、その場で止める。補間の起点は合わせ、描画の揺れを防ぐ */
  private holdOthers (): void {
    this.enemies.forEach((enemy) => enemy.hold())
    this.projectiles.hold()
    this.bolts.hold()
    this.drops.hold()
    this.villagers.forEach((villager) => villager.hold())
    this.livestock.forEach((animal) => animal.hold())
    this.doors.forEach((door) => door.hold())
  }

  /** 会話の間は、話している相手と、倒れ込む途中の敵だけを動かす */
  private updateTalk (dt: number): void {
    this.holdOthers()
    for (const villager of this.villagers) if (villager.engaged) villager.update(dt, this.clock.hour, this.player.body.position)
    for (const enemy of this.near(SIMULATION.activeDistance)) {
      if (!enemy.alive && enemy.present) enemy.update(dt, { player: null, mayAttack: false, playerSwinging: false })
    }
  }

  /** 飛んでいる塊を動かし、互いの攻撃の命中を判定する */
  private fight (dt: number, target: Vec3 | null): void {
    this.projectiles.update(dt, target)
    this.bolts.update(dt)
    this.physics.step()
    this.bladeStruck = true
    // 会話から焚き火の暗転へ移ると塊がまた動き出すので、操作できない間は当てない
    this.hitStop = resolveCombat(this.player, this.near(SIMULATION.combatDistance), this.emit, target ? this.projectiles.active : [])
    this.bladeStruck = false
    if (this.bolts.active.length > 0) this.bolts.resolve(this.near(SIMULATION.activeDistance))
    this.projectiles.sweep()
    this.bolts.sweep()
  }

  /** 敵が近くにいるか、離れていても敵に気付かれていれば、戦闘中とみなす */
  private detectCombat (): boolean {
    return this.near(SIMULATION.activeDistance).some((enemy) =>
      enemy.alive && (enemy.threatening || this.distanceTo(enemy) < PLAYER_COMBAT.alertDistance))
  }

  private updateReachable (): void {
    const { player, drops, spots } = this
    const near = [...spots, ...drops.active.map((drop) => this.createDropSpot(drop))]
    this.reachable = player.alive ? findSpot(near, player.body.position, player.body.yaw) : null
  }

  private updateVillagers (dt: number): void {
    const { position } = this.player.body
    const { hour } = this.clock
    this.paths.update()
    for (const villager of this.villagers) {
      const { x, z } = villager.body.position
      const distance = Math.hypot(x - position.x, z - position.z)
      if (distance > VILLAGER.activeDistance) villager.follow(hour)
      else villager.update(dt, hour, position, distance)
    }
  }

  /** 住人が餌や水を置いたら、その群れを呼び寄せる */
  private readonly feed = ({ x, z, herd }: Stop): void => {
    for (const animal of this.livestock) if (animal.herd.id === herd) animal.call({ x, z })
  }

  private updateLivestock (dt: number): void {
    const { body: { position, speed }, action, alive } = this.player
    const passerby = { position, startling: alive && (speed > HERDING.startleSpeed || action === 'attack') }
    for (const animal of this.livestock) {
      const { x, z } = animal.body.position
      if (Math.hypot(x - position.x, z - position.z) > HERDING.activeDistance) animal.hold()
      else animal.update(dt, passerby)
    }
  }

  private updateDoors (dt: number): void {
    const { position } = this.player.body
    // 家の中で休む住人のために、戸を開けたままにはしない
    const visitors = [position, ...this.villagers.filter(({ moving }) => moving).map(({ body }) => body.position)]
    for (const door of this.doors) {
      const { x, z } = door.doorway.center
      if (Math.hypot(x - position.x, z - position.z) > DOOR.activeDistance) door.hold()
      else door.update(dt, visitors)
    }
  }

  private findBoltTarget (yaw: number): Bearing & { enemy: Enemy } | null {
    const { distance, angle } = MAGIC.bolt.aim
    return this.player.action === 'cast' ? this.findEnemy(yaw, distance, angle, this.inSight) : null
  }

  private readonly launchBolt = (from: Vec3, yaw: number): void => {
    const target = this.focused ?? this.findBoltTarget(yaw)?.enemy ?? null
    this.bolts.launch(from, yaw, target)
  }

  /** 構えた時点で最も近い敵を選び、構えを解くか、相手が倒れるまで変えない */
  private updateFocus (guard: boolean): void {
    if (!guard || !this.player.alive) {
      this.focused = null
      this.focusChosen = false
    } else if (!this.focusChosen && this.player.action === 'guard') {
      const { distance, angle } = PLAYER_COMBAT.guard.focus
      this.focused = this.findEnemy(this.player.body.yaw, distance, angle, this.inSight)?.enemy ?? null
      this.focusChosen = true
    }
    if (this.focused && !this.focused.alive) this.focused = null
  }

  /** 主人公との間を、壁や地形が遮っていないか */
  private readonly inSight = ({ body }: Enemy): boolean => {
    const { eyeHeight } = PLAYER_COMBAT.guard.focus
    const raise = ({ x, y, z }: Vec3) => ({ x, y: y + eyeHeight, z })
    return this.physics.hasLineOfSight(raise(this.player.body.position), raise(body.position))
  }

  private bearingTo ({ x, z }: { x: number, z: number }): Bearing {
    const { position } = this.player.body
    const dx = x - position.x
    const dz = z - position.z
    return { yaw: Math.atan2(dx, dz), distance: Math.hypot(dx, dz) }
  }

  private updateEnemies (dt: number, target: Vec3 | null): void {
    const { activeDistance, respawnDistance, strikeHeight } = SIMULATION
    const attackers = new Map<string, number>()
    const countOf = (kind: string) => attackers.get(kind) ?? 0
    for (const { kind, attacking } of this.enemies) if (attacking) attackers.set(kind, countOf(kind) + 1)
    const playerSwinging = this.player.action === 'attack'
    // 坂の上なら歩いて届くので、地面から離れた足場の上にいるときだけを、高い所とみなす
    const aloft = target !== null && target.y - this.terrain.heightAt(target.x, target.z) > strikeHeight
    this.enemies.forEach((enemy, i) => {
      const distance = this.distanceTo(enemy)
      const far = distance > respawnDistance
      const belongs = this.belongs(enemy, i)
      if (enemy.alive && !belongs && far && !enemy.threatening) enemy.banish()
      if (distance > activeDistance || !enemy.present) enemy.rest(dt)
      else {
        const wasAttacking = enemy.attacking
        // 高い所にいる主人公へは、塊を飛ばす亡霊と、同じ高さにいる敵だけが攻撃する
        const reaches = !aloft || enemy.kind === 'wraith' || target.y - enemy.body.position.y < strikeHeight
        enemy.update(dt, { player: target, mayAttack: reaches && countOf(enemy.kind) < enemy.simultaneous, playerSwinging })
        if (!wasAttacking && enemy.attacking) attackers.set(enemy.kind, countOf(enemy.kind) + 1)
      }
      if (enemy.readyToRespawn && belongs && far) enemy.respawn()
    })
  }

  /** 今の均衡で、その敵がこの土地に現れるか。青銅喰いは一度倒せば戻らない */
  private belongs (enemy: Enemy, index: number): boolean {
    if (enemy.kind === 'beast') return !this.adventure.beastSlain
    return this.adventure.balance.allows(this.spawns[index]!.balance)
  }

  /** 今の均衡では現れない敵を、始める前に去らせておく */
  private banishStrangers (): void {
    this.enemies.forEach((enemy, i) => { if (!this.belongs(enemy, i)) enemy.banish() })
  }

  private distanceTo ({ body }: Enemy): number {
    const { x, z } = this.player.body.position
    return Math.hypot(body.position.x - x, body.position.z - z)
  }

  private near (distance: number): Enemy[] {
    return this.enemies.filter((enemy) => this.distanceTo(enemy) < distance)
  }

  /**
   * キャラクター同士の重なりを、互いを押し出して解く。動かない相手とは、もう一方だけが下がる。
   * 会話で止まっている敵と家畜は押さない。押した分は次に動くまで溜まり、話し終えたときに飛んでしまう
   */
  private separate (talking: boolean): void {
    const bodies = this.near(SIMULATION.activeDistance).filter((enemy) => enemy.solid)
      .map((enemy) => ({ body: enemy.body, circles: enemy.footprint(), movable: enemy.movable && !talking }))
    // 回避中は敵の脇をすり抜け、跳んでいる間は飛び越えられるようにする
    const { player } = this
    const passing = player.action === 'dodge' || player.leapHeight > PLAYER_COMBAT.leap.clearance
    for (const { body } of this.villagers) {
      const { position: { x, z }, radius } = body
      bodies.push({ body, circles: [{ x, z, radius }], movable: false })
    }
    const { position: here } = player.body
    for (const animal of this.livestock) {
      if (Math.hypot(animal.body.position.x - here.x, animal.body.position.z - here.z) > HERDING.activeDistance) continue
      bodies.push({ body: animal.body, circles: animal.footprint(), movable: animal.movable && !talking })
    }
    if (player.alive) {
      const { position: { x, z }, radius } = player.body
      // 梯子につかまっている間は、押されても動かない
      const own = { body: player.body, circles: [{ x, z, radius }], movable: player.action !== 'climb' }
      // 大きな獣の体は、すり抜けも飛び越えもできない
      if (passing) bodies.filter(({ movable }) => !movable).forEach((other) => pushApart(own, other))
      else bodies.push(own)
    }
    for (let i = 0; i < bodies.length; i++) {
      for (let j = i + 1; j < bodies.length; j++) pushApart(bodies[i]!, bodies[j]!)
    }
  }

  /** yaw の方向から左右 angle 以内、range 以内で最も近い敵。accept を渡すと、条件に合う敵だけから選ぶ */
  private readonly findEnemy = (
    yaw: number, range: number, angle: number, accept?: (enemy: Enemy) => boolean
  ): Bearing & { enemy: Enemy } | null => {
    let result: Bearing & { enemy: Enemy } | null = null
    for (const enemy of this.enemies) {
      if (!enemy.alive) continue
      // 大きな相手は、最も近い体の部分を狙う
      for (const circle of enemy.footprint()) {
        const bearing = this.bearingTo(circle)
        if (bearing.distance >= (result?.distance ?? range) || Math.abs(wrapAngle(bearing.yaw - yaw)) > angle) continue
        if (accept?.(enemy) === false) break
        result = { ...bearing, enemy }
      }
    }
    return result
  }

  /** 焚き火のそばで、次に hour になるまで過ごす。人や敵を一度に動かすため、画面が暗い間に呼ぶ */
  restUntil (hour: number): void {
    const { player } = this
    const seconds = this.clock.skipTo(hour)
    player.recover()
    player.placeAt(player.body.position, player.body.yaw)
    // 生きている敵は傷を癒やして元の場所へ戻り、倒した敵は、過ぎた時間の分だけ戻る時が近づく
    this.enemies.forEach((enemy) => enemy.alive ? enemy.respawn() : enemy.rest(seconds))
    this.rearrange()
    this.mendBridge(true)
    this.emit({ type: 'rest', position: player.body.position })
  }

  /** 旅を初めからやり直す */
  reset (): void {
    this.clock.reset()
    this.adventure.reset()
    this.player.respawn()
    this.settle()
  }

  /** 保存した所から再開する。保存していない敵の状態は、初めに戻る。ほかの郡の記録は、その郡で作った進行で読む */
  load (data: SaveData): void {
    if (data.county !== this.county.id) throw new Error(`ほかの郡の記録です: ${data.county}`)
    this.clock.reset(data.hour)
    this.adventure.restore(data)
    this.player.recover()
    // 地形を作り直した後に古い記録を読んでも、地面に埋まらないようにする
    const { x, y, z } = data.position
    this.player.placeAt({ x, y: Math.max(y, this.terrain.heightAt(x, z)), z }, data.yaw)
    Object.assign(this.player, { health: data.health, stamina: data.stamina, mana: data.mana })
    this.settle()
  }

  save (name: string): SaveData {
    const { health, stamina, mana, body: { position, yaw } } = this.player
    return {
      version: SAVE_VERSION, name, hour: this.clock.hour, county: this.county.id, position: { ...position }, yaw, health, stamina, mana,
      ...this.adventure.record()
    }
  }

  private settle (): void {
    this.kills = 0
    this.enemies.forEach((enemy) => enemy.respawn())
    this.banishStrangers()
    // 落ちている物は記録に残さない
    this.drops.clear()
    this.rearrange()
    this.mendBridge(true)
  }

  /** 途中だった戦いを片付け、住人と家畜を、今の時刻の居場所へ移す */
  private rearrange (): void {
    this.hitStop = 0
    this.focused = null
    this.focusChosen = false
    this.reachable = null
    this.projectiles.clear()
    this.bolts.clear()
    this.villagers.forEach((villager) => villager.reset(this.clock.hour))
    this.livestock.forEach((animal) => animal.reset())
    this.doors.forEach((door) => door.reset())
  }

  dispose (): void {
    this.player.dispose()
    this.enemies.forEach((enemy) => enemy.dispose())
    this.villagers.forEach((villager) => villager.dispose())
    this.livestock.forEach((animal) => animal.dispose())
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
  // 見張り台の上と下のように、高さの離れた相手とは重ならない
  if (a.body.position.y > b.body.position.y + b.body.height || b.body.position.y > a.body.position.y + a.body.height) return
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
