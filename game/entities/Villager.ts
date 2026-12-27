import type { County } from '../../data/county'
import { depthInside } from '../../data/homesteads'
import type { PersonId } from '../../data/people'
import { PLAYER } from '../../data/player'
import { VILLAGER, type Pastime, type Routine, type Stop, type Tool } from '../../data/routines'
import type { PathFinder, PathSearch, Spot2 } from '../ai/PathFinder'
import { lerp, moveToward, wrapAngle } from '../core/math'
import { isWithin } from '../systems/Clock'
import type { PhysicsWorld } from '../systems/PhysicsWorld'
import type { Vec3 } from '../types'
import type { Perch, Room } from '../world/worldLayout'
import { CharacterBody } from './CharacterBody'

export interface VillagerPose {
  position: Vec3
  yaw: number
  speed: number
  /** 立ち止まっている間の過ごし方。歩いている間は walk、話している間は talk */
  activity: Pastime | 'walk' | 'talk'
  /** 今の場所に着いてからの時間 (秒) */
  time: number
  tool: Tool | null
  /** 今いるか向かっている場所での過ごし方 */
  errand: Pastime
  /** 腰掛けているか横になっている間の、脇の床の位置。立っていれば null */
  bedside: Vec3 | null
  /** 顔を向ける相手の位置。なければ null */
  look: Vec3 | null
}

/** 1日の区切り。日のあるうちは仕事場を巡り、日が暮れると家の腰掛けへ、夜が更けると寝台へ移る */
export type Phase = 'day' | 'evening' | 'night'

/** 立ち寄る場所。perch があれば、着いた後でその腰掛けか寝台に乗る。x と z は、その脇の立てる所 */
export interface Station extends Stop {
  perch: Perch | null
}

/** 住む家の中の居場所 */
export interface Residence {
  seat: Station
  bed: Station
  bedWidth: number
}

export function phaseOf ({ hours: { rise, home, bed } }: Routine, hour: number): Phase {
  return isWithin(hour, rise, home) ? 'day' : isWithin(hour, home, bed) ? 'evening' : 'night'
}

/** 集落の住人。時刻に合わせて仕事場と家を行き来し、主人公が話しかけるとそちらを向く */
export class Villager {
  readonly body: CharacterBody
  phase: Phase = 'day'
  private state: 'stay' | 'plan' | 'walk' = 'stay'
  private readonly stops: readonly Station[]
  private index = 0
  private goal: Station
  /** 乗っている腰掛けか寝台 */
  private perch: Station | null = null
  private talking = false
  /** 今の場所にとどまる残り時間と、着いてからの時間 */
  private remaining = 0
  private time = 0
  private standingTick = 0
  private search: PathSearch | null = null
  private path: Spot2[] = []
  /** 先客を待っている時間 */
  private queued = 0
  /** 進み具合を確かめた位置と、それからの時間、続けて進めなかった回数 */
  private mark: Spot2 = { x: 0, z: 0 }
  private sinceMark = 0
  private failures = 0
  private speed = 0
  private look: Vec3 | null = null
  /** 食卓で話しているかと、切り替わるまでの時間 */
  private chatting = false
  private spell = 0

  /** crowd は住人の一覧で、自分を含む。arrived は仕事場に着いたことを知らせる */
  constructor (
    physics: PhysicsWorld, private readonly finder: PathFinder, readonly id: PersonId, readonly routine: Routine, readonly residence: Residence,
    private readonly random: () => number, private readonly crowd: readonly Villager[], private readonly arrived: (stop: Stop) => void
  ) {
    this.stops = routine.stops.map((stop) => ({ ...stop, perch: null }))
    this.goal = this.stops[0]!
    this.body = new CharacterBody(physics, this.groundAt(this.goal), this.goal.yaw, VILLAGER.radius, VILLAGER.height, VILLAGER.impulseDamping)
  }

  /** 歩いているか、歩き出そうとしているか */
  get moving (): boolean {
    return this.state !== 'stay'
  }

  /** 主人公と話しているか */
  get engaged (): boolean {
    return this.talking
  }

  get asleep (): boolean {
    return this.perch?.pastime === 'sleep'
  }

  /** 話している間は、その場で主人公のほうを向く。眠っている相手には使わない */
  setTalking (talking: boolean): void {
    if (this.talking === talking) return
    this.talking = talking
    if (!talking) this.remaining = Math.max(this.remaining, VILLAGER.lingering)
  }

  hold (): void {
    this.body.beginStep()
  }

  update (dt: number, hour: number, player: Vec3, distance?: number): void {
    this.hold()
    const { position } = this.body
    const dx = player.x - position.x
    const dz = player.z - position.z
    distance ??= Math.hypot(dx, dz)
    this.look = !this.asleep && (this.talking || distance < VILLAGER.lookDistance) ? player : null
    this.time += dt
    if (this.talking) {
      if (!this.perch) this.rest(dt, Math.atan2(dx, dz))
      return
    }
    this.keepHours(hour)
    if (this.state === 'stay') return this.stay(dt, distance)
    if (this.state === 'plan') return this.plan(dt)
    // 行く手に主人公がいれば、ぶつからずに待つ
    if (distance < VILLAGER.yieldDistance && Math.abs(wrapAngle(Math.atan2(dx, dz) - this.body.yaw)) < 1.1) {
      this.sinceMark = 0
      return this.rest(dt, this.body.yaw)
    }
    if (this.waitsTurn(dt)) return
    this.walk(dt)
  }

  /** 見えないほど遠くにいる間は歩かせず、時刻が移ったときだけ、いるはずの場所へ移す */
  follow (hour: number): void {
    this.hold()
    const phase = phaseOf(this.routine, hour)
    if (phase === this.phase || this.talking) return
    this.enter(phase)
    this.settle(this.goal)
  }

  /** 1日の区切りを過ぎたら、次の居場所へ向かう */
  private keepHours (hour: number): void {
    const phase = phaseOf(this.routine, hour)
    if (phase === this.phase) return
    this.enter(phase)
    this.depart()
  }

  private enter (phase: Phase): void {
    const { seat, bed } = this.residence
    this.phase = phase
    this.index = 0
    this.goal = phase === 'day' ? this.stops[0]! : phase === 'evening' ? seat : bed
  }

  private stay (dt: number, distance: number): void {
    if (this.perch) return this.converse(dt)
    // 歩行、方向転換、着地、到着と出発の瞬間は毎回判定する。
    // 立ち止まっている間だけ足場の再確認を分散し、仕事や時刻は毎ステップ進める
    const { middle, far, middleSteps, farSteps, stillSpeed } = VILLAGER.standing
    const interval = distance < middle ? 1 : distance < far ? middleSteps : farSteps
    const check = this.standingTick++ % interval === 0 || this.time <= dt || this.remaining <= dt ||
      this.speed > 0 || !this.body.grounded || this.body.speed > stillSpeed || Math.abs(wrapAngle(this.body.yaw - this.goal.yaw)) > 1e-6
    if (check) this.rest(dt, this.goal.yaw)
    this.remaining -= dt
    if (this.remaining > 0) return
    if (this.goal.perch) return this.mount(this.goal)
    this.nextStop()
  }

  private nextStop (): void {
    const { stops } = this
    this.index = (this.index + 1) % stops.length
    this.goal = stops[this.index]!
    this.depart()
  }

  /** 同じ食卓に仲間がいれば、ときどき話す */
  private converse (dt: number): void {
    if (this.perch?.pastime !== 'sit') return
    this.spell -= dt
    if (this.spell > 0) return
    const [min, max] = VILLAGER.supper.spell
    const { position } = this.body
    const company = this.crowd.some((other) => other !== this && other.perch?.pastime === 'sit' &&
      Math.hypot(other.body.position.x - position.x, other.body.position.z - position.z) < VILLAGER.supper.company)
    this.spell = lerp(min, max, this.random())
    this.chatting = company && !this.chatting
  }

  private depart (): void {
    this.stepDown()
    this.failures = 0
    this.queued = 0
    if (this.away < VILLAGER.arrive.distance) return this.arrive()
    this.seek()
  }

  private seek (): void {
    this.state = 'plan'
    this.search?.cancel()
    this.search = this.finder.search(this.body.position, this.goal)
  }

  private plan (dt: number): void {
    this.rest(dt, this.body.yaw)
    if (!this.search!.done) return
    const { path } = this.search!
    this.search = null
    // 道がなければ、まっすぐ向かってみる。それでも進めなければ stuck の扱いになる
    this.path = path ?? [{ x: this.goal.x, z: this.goal.z }]
    this.state = 'walk'
    this.remember()
  }

  private remember (): void {
    const { x, z } = this.body.position
    this.mark = { x, z }
    this.sinceMark = 0
  }

  private get away (): number {
    const { position } = this.body
    return Math.hypot(this.goal.x - position.x, this.goal.z - position.z)
  }

  /** 行き先に先客がいれば、少し離れて待つ。待ち過ぎたら次へ回る */
  private waitsTurn (dt: number): boolean {
    const { distance, near, patience } = VILLAGER.queue
    const taken = this.phase === 'day' && this.away < distance && this.crowd.some((other) => other !== this && !other.moving &&
      Math.hypot(other.body.position.x - this.goal.x, other.body.position.z - this.goal.z) < near)
    if (!taken) return false
    this.queued += dt
    this.remember()
    this.rest(dt, Math.atan2(this.goal.x - this.body.position.x, this.goal.z - this.body.position.z))
    if (this.queued > patience) this.nextStop()
    return true
  }

  private walk (dt: number): void {
    const { body, path } = this
    const { position } = body
    const [next] = path
    const last = path.length === 1
    const away = Math.hypot(next!.x - position.x, next!.z - position.z)
    if (away < (last ? VILLAGER.arrive.distance : VILLAGER.passDistance)) {
      if (last) return this.arrive()
      path.shift()
      return this.walk(dt)
    }
    if (this.isStuck(dt)) return
    const heading = this.sidestep(Math.atan2(next!.x - position.x, next!.z - position.z))
    body.turnToward(heading, VILLAGER.turnRate * dt)
    const alignment = Math.max(0.05, Math.cos(wrapAngle(heading - body.yaw)))
    // 着く手前で歩みを緩める
    this.advance(dt, VILLAGER.walkSpeed * alignment * (last ? Math.min(1, away / 0.8 + 0.25) : 1))
  }

  /** 向こうから来る住人を、互いに右へよける */
  private sidestep (heading: number): number {
    const { distance, angle } = VILLAGER.sidestep
    const { position } = this.body
    const oncoming = this.crowd.some((other) => {
      if (other === this || other.state !== 'walk') return false
      const dx = other.body.position.x - position.x
      const dz = other.body.position.z - position.z
      return Math.hypot(dx, dz) < distance && Math.abs(wrapAngle(Math.atan2(dx, dz) - heading)) < 1 && Math.cos(other.body.yaw - heading) < -0.3
    })
    return oncoming ? heading - angle : heading
  }

  /** 進めていなければ、道を探し直す。行き先の目前ならそこで着いたことにし、何度も続けば、行き先へ置く */
  private isStuck (dt: number): boolean {
    const { after, distance, tries } = VILLAGER.stuck
    this.sinceMark += dt
    if (this.sinceMark < after) return false
    const moved = Math.hypot(this.body.position.x - this.mark.x, this.body.position.z - this.mark.z)
    this.remember()
    if (moved > distance) {
      this.failures = 0
      return false
    }
    if (this.away < VILLAGER.arrive.blocked) this.arrive()
    else if (++this.failures > tries) this.settle(this.goal)
    else this.seek()
    return true
  }

  private arrive (): void {
    const { stay: [min, max], perch } = this.goal
    this.state = 'stay'
    this.time = 0
    // 腰掛ける前に、歩みを止める
    this.remaining = perch ? 0.4 : lerp(min, max, this.random())
    if (!perch) this.arrived(this.goal)
  }

  private mount (station: Station): void {
    const { position, yaw } = station.perch!
    this.perch = station
    this.time = 0
    this.speed = 0
    this.chatting = false
    this.spell = 0
    this.body.teleport(position, yaw)
  }

  /** 腰掛けや寝台を離れ、脇の床に立つ */
  private stepDown (): void {
    if (!this.perch) return
    this.body.teleport(this.groundAt(this.perch), this.body.yaw)
    this.perch = null
  }

  /** 歩かずに、その場所での過ごし方を始める */
  private settle (station: Station): void {
    this.perch = null
    this.speed = 0
    this.search?.cancel()
    this.search = null
    this.path = []
    this.failures = 0
    this.body.teleport(this.groundAt(station), station.yaw)
    this.arrive()
    if (station.perch) this.mount(station)
  }

  private groundAt ({ x, z }: Spot2): Vec3 {
    return { x, y: this.finder.floorAt(x, z) + PLAYER.controller.offset, z }
  }

  private rest (dt: number, yaw: number): void {
    // 歩みを止めてから向きを変える
    if (this.speed < 0.3) this.body.turnToward(yaw, VILLAGER.turnRate * dt)
    this.advance(dt, 0)
  }

  private advance (dt: number, wanted: number): void {
    const { body } = this
    this.speed = moveToward(this.speed, wanted, VILLAGER.acceleration * dt)
    body.move(dt, Math.sin(body.yaw) * this.speed, Math.cos(body.yaw) * this.speed)
  }

  getPose (alpha: number): VillagerPose {
    return {
      position: this.body.positionAt(alpha), yaw: this.body.yawAt(alpha), speed: this.body.speed, activity: this.activity, time: this.time,
      tool: this.goal.tool ?? null, errand: this.goal.pastime, bedside: this.perch && this.groundAt(this.perch), look: this.look
    }
  }

  private get activity (): VillagerPose['activity'] {
    const { goal, perch } = this
    if (perch?.pastime === 'sit') return this.talking || this.chatting ? 'chat' : 'sit'
    if (perch) return perch.pastime
    if (this.talking) return 'talk'
    if (this.moving) return 'walk'
    const facing = Math.abs(wrapAngle(goal.yaw - this.body.yaw)) < 0.3
    return facing && !goal.perch ? goal.pastime : 'idle'
  }

  reset (hour: number): void {
    this.talking = false
    this.standingTick = this.crowd.indexOf(this)
    this.look = null
    this.enter(phaseOf(this.routine, hour))
    this.settle(this.goal)
  }

  dispose (): void {
    this.body.dispose()
  }
}

/** 住む家の、寝台と腰掛けの脇の立ち位置を決める。壁の向こう側は選ばない */
function findResidence (id: PersonId, { home: { x, z, bed, seat } }: Routine, rooms: readonly Room[], finder: PathFinder): Residence {
  const room = rooms.find(({ center }) => Math.hypot(center.x - x, center.z - z) < VILLAGER.home.within)
  if (!room) throw new Error(`住む家が見つかりません: ${id}`)
  const { center, width, depth, yaw } = room
  const stationOf = (perch: Perch | undefined, pastime: 'sit' | 'sleep'): Station => {
    const beside = perch && finder.nearest(perch.position, VILLAGER.home.beside, (spot) =>
      Math.abs(spot.y - center.y) < 0.15 && depthInside({ x: center.x, z: center.z, width, depth, yaw }, spot.x, spot.z) > 0)
    if (!perch || beside == null) throw new Error(`住む家の居場所に立てません: ${id} ${pastime}`)
    const spot = finder.spotOf(beside)
    return { x: spot.x, z: spot.z, yaw: perch.yaw, pastime, stay: [0, 0], perch }
  }
  return { seat: stationOf(room.seats[seat], 'sit'), bed: stationOf(room.beds[bed], 'sleep'), bedWidth: room.beds[bed]!.width }
}

/** 住人をそろえる。物理の世界を一度進めた後に呼ぶ。立ち位置は reset で決める */
export function createVillagers (
  physics: PhysicsWorld, finder: PathFinder, residents: County['residents'], rooms: readonly Room[], random: () => number,
  arrived: (stop: Stop) => void
): Villager[] {
  const crowd: Villager[] = []
  for (const [id, routine] of Object.entries(residents) as [PersonId, Routine][]) {
    crowd.push(new Villager(physics, finder, id, routine, findResidence(id, routine, rooms, finder), random, crowd, arrived))
  }
  return crowd
}
