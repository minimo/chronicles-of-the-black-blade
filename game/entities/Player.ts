import { ATTACKS, PLAYER_COMBAT as COMBAT, type AttackId } from '../../data/combat'
import { MAGIC, SPELL_ORDER, SPELLS, type SpellId } from '../../data/magic'
import { INTERACTION } from '../../data/places'
import { CLIMB, PLAYER } from '../../data/player'
import { clamp, lerp, localToWorld, moveToward, smoothstep, wrapAngle } from '../core/math'
import { bladeSegment, DODGE_TRAVEL, sampleAdvance, sampleLeapHeight, type BladeContact, type BladeSegment } from '../systems/attackMotion'
import type { CombatEvent } from '../systems/combatEvents'
import type { Gesture } from '../systems/interactions'
import { Inventory } from '../systems/Inventory'
import { climberPosition, stationTime, topStation, type Ladder, type LadderPose } from '../systems/ladder'
import type { PhysicsWorld } from '../systems/PhysicsWorld'
import type { GameAction, Vec3 } from '../types'
import { CharacterBody } from './CharacterBody'

/** 敵のいる方向と距離 */
export interface Bearing {
  yaw: number
  distance: number
}

export interface PlayerIntent {
  /** 右が正、前が正。長さは 0 から 1 */
  x: number
  y: number
  sprint: boolean
  guard: boolean
  /** 移動方向の基準となるカメラの水平角 */
  cameraYaw: number
  /** 方向入力がないときに攻撃を向ける角度。近くに敵がいなければ null */
  assistYaw: number | null
  /** ガード中に注視している敵の方角。注視していなければ null */
  focusYaw?: number | null
  /** yaw の方向から左右 angle 以内、range 以内で最も近い敵。渡さなければ、方向を入れた攻撃と跳躍攻撃を敵に合わせない */
  findEnemy?: (yaw: number, range: number, angle: number) => Bearing | null
  /** 魔力の弾丸を撃つ方角。渡さなければ体の向き */
  aimYaw?: number
  /** 左手の位置から弾を撃ち出す */
  launchBolt?: (from: Vec3, yaw: number) => void
  /** 手の届く所にある物。なければ null */
  interaction?: Interaction | null
  /** 会話中か。スタミナ、魔力、魔術の待ち時間、障壁を、話し始めたときのまま保つ */
  talking?: boolean
}

export interface Interaction {
  yaw: number
  /** 手を伸ばす演技。null なら、その場ですぐに働く */
  gesture: Gesture | null
  /** 剣を手にしたままで使える */
  handy?: boolean
  act: () => void
}

export type PlayerAction =
  | 'move' | 'draw' | 'sheathe' | 'attack' | 'guard' | 'guardHit' | 'guardBreak' | 'deflect' | 'reel'
  | 'dodge' | 'drink' | 'cast' | 'interact' | 'climb' | 'hurt' | 'dead'

export interface PlayerPose {
  position: Vec3
  yaw: number
  speed: number
  yawRate: number
  verticalSpeed: number
  grounded: boolean
  action: PlayerAction
  actionTime: number
  attack: AttackId
  /** 唱えている魔術と、物に触れる演技 */
  spell: SpellId
  gesture: Gesture
  /** 剣と盾を手に持っているか */
  armed: boolean
  /** 敵が近くにいるか、敵に気付かれているか */
  inCombat: boolean
  /** 移動の入力があるか。止まろうとしている間は false */
  wantsMove: boolean
  /** 体の向きから見た、進む向き (rad)。左が正。ガード中の移動以外では 0 */
  moveAngle: number
  /** 手足を掛けている梯子。梯子の前へ歩み寄る間と、上り下りしていない間は null */
  climb?: LadderPose | null
}

/** 梯子の上り下りの途中 */
interface Climb extends LadderPose {
  previousStation: number
  /** 上りなら 1、下りなら -1。横木の間で入力が途切れても、次の横木まではこの向きへ動く */
  direction: number
  /** 梯子の前に立ち、手足を掛け始めたか */
  mounted: boolean
  /** 乗り始めたときから続いている、逆向きの入力。いったん離すまでは無視する */
  stale: number | null
}

export type HitResult = 'ignored' | 'evaded' | 'deflected' | 'guarded' | 'broken' | 'hurt' | 'dead'

const BUFFERED: readonly GameAction[] = ['attack', 'heavy', 'dodge', 'toggleWeapon', 'drawOrAttack', 'sheathe', 'sheatheOrPotion', 'potion', 'cast', 'interact']
/** 剣を身に着けていなければできない操作 */
const STRIKES: readonly GameAction[] = ['attack', 'heavy', 'drawOrAttack']
/** SPELL_ORDER と同じ並び */
const SPELL_ACTIONS: readonly GameAction[] = ['spell1', 'spell2', 'spell3']
const MAGIC_ACTIONS: readonly GameAction[] = ['cast', ...SPELL_ACTIONS, 'nextSpell', 'previousSpell']

/**
 * 主人公の行動と移動のロジック。描画には依存しない。
 * 角度は +Z を 0 とし、前方ベクトルは (sin yaw, cos yaw)。
 */
export class Player {
  readonly body: CharacterBody
  health: number = COMBAT.maxHealth
  stamina: number = COMBAT.maxStamina
  /** 魔術を使えるか。ふつうの人には使えず、使えるようになる手段はまだない */
  knowsMagic = false
  mana: number = MAGIC.maxMana
  /** 次に唱える魔術 */
  spell: SpellId = 'bolt'
  armed = false
  /** 敵が近くにいるか、敵に気付かれているか。立ち姿だけに使う */
  inCombat = false
  exhausted = false
  /** 1回の攻撃で同じ敵に二度当てないための記録 */
  readonly struck = new Set<object>()
  /** 今の攻撃の刃が敵をかすめた所。さらに近づくかもしれない間、当たりにするのを待つ */
  readonly grazes = new Map<object, BladeContact>()

  private currentAction: PlayerAction = 'move'
  private actionTime = 0
  private previousActionTime = 0
  private attackId: AttackId = 'light1'
  private buffer: { action: GameAction, age: number } | null = null
  private moveSpeed = 0
  private yawRate = 0
  private wantsMove = false
  /** ガード中の移動の速度 (m/s)。体の向きとは独立している */
  private guardX = 0
  private guardZ = 0
  private guardHeld = false
  /** ガードを離してからの時間 (秒) */
  private guardRest = Infinity
  /** ジャストガードになる残り時間 (秒) */
  private deflectWindow = 0
  private dodgeYaw = 0
  /** 跳躍攻撃の向きと、跳ぶ距離の割合 */
  private leapYaw = 0
  private leapTravel = 1
  private casting: SpellId = 'bolt'
  private readonly cooldowns: Record<SpellId, number> = { bolt: 0, barrier: 0, heal: 0 }
  private sinceManaUse = Infinity
  /** 障壁の残り時間 (秒) */
  private barrier = 0
  private gesture: Gesture = 'touch'
  private touchYaw = 0
  private touch: (() => void) | null = null
  private climbing: Climb | null = null
  private sinceStaminaUse = Infinity
  private invulnerable = 0

  constructor (
    physics: PhysicsWorld,
    private readonly spawn: Vec3,
    private readonly spawnYaw: number,
    private readonly emit: (event: CombatEvent) => void,
    readonly inventory = new Inventory()
  ) {
    const { radius, height } = PLAYER.capsule
    this.body = new CharacterBody(physics, spawn, spawnYaw, radius, height, COMBAT.impulseDamping)
  }

  get action (): PlayerAction {
    return this.currentAction
  }

  /** 構えているか、構えようとしているか。納めている途中は、まだ手にあっても含めない */
  get readied (): boolean {
    return this.currentAction === 'draw' || (this.armed && this.currentAction !== 'sheathe')
  }

  get potions (): number {
    return this.inventory.count('potion')
  }

  /** 剣を外していると斬れず、盾を外していると構えて受けられない */
  get hasSword (): boolean {
    return this.inventory.equipment.sword !== null
  }

  get hasShield (): boolean {
    return this.inventory.equipment.shield !== null
  }

  /** 剣による、与えるダメージの倍率 */
  get power (): number {
    return this.inventory.attackScale
  }

  /** 障壁の残り時間 (秒)。張っていなければ 0 */
  get barrierTime (): number {
    return this.barrier
  }

  /** 魔術をまた唱えられるまでの時間の割合。0 なら唱えられる */
  cooldownOf (spell: SpellId): number {
    return this.cooldowns[spell] / SPELLS[spell].cooldown
  }

  manaCostOf (spell: SpellId): number {
    return SPELLS[spell].cost
  }

  get alive (): boolean {
    return this.currentAction !== 'dead'
  }

  /**
   * 入力を先行入力として受け付ける。実行できる時点で消費する。魔術の切り替えだけは、行動の途中でもすぐに変える。
   * patience は、ふだんの先行入力より長く待つ時間 (秒)
   */
  press (action: GameAction, patience = 0): void {
    if (!this.alive) return
    if (!this.hasSword && (STRIKES.includes(action) || (action === 'toggleWeapon' && !this.armed))) {
      this.emit({ type: 'swordless', position: this.body.position })
      return
    }
    if (!this.knowsMagic && MAGIC_ACTIONS.includes(action)) return
    if (BUFFERED.includes(action)) this.buffer = { action, age: -patience }
    const { length } = SPELL_ORDER
    const current = SPELL_ORDER.indexOf(this.spell)
    const chosen = action === 'nextSpell' ? current + 1 : action === 'previousSpell' ? current - 1 : SPELL_ACTIONS.indexOf(action)
    if (chosen >= 0 || action === 'previousSpell') this.spell = SPELL_ORDER[(chosen + length) % length]!
  }

  /** 時間を進めずに姿勢を保つ (ヒットストップ用) */
  hold (): void {
    this.body.beginStep()
    this.previousActionTime = this.actionTime
    if (this.climbing) this.climbing.previousStation = this.climbing.station
  }

  /** 固定タイムステップごとに、物理演算の更新前に呼ぶ */
  update (dt: number, intent: PlayerIntent): void {
    if (!this.hasShield && intent.guard) intent = { ...intent, guard: false }
    this.dropMissingGear()
    this.body.beginStep()
    this.previousActionTime = this.actionTime
    this.actionTime += dt * (this.currentAction === 'attack' ? COMBAT.attackSpeed : 1)
    this.invulnerable = Math.max(0, this.invulnerable - dt)
    // 抜刀中に入力した攻撃と、納刀中に入力したポーションや調べる操作は、持ち替えが終わるまで保持する
    const switching = this.currentAction === 'draw' ||
      (this.currentAction === 'sheathe' && (this.buffer?.action === 'sheatheOrPotion' || this.buffer?.action === 'interact'))
    if (this.buffer && !switching) {
      this.buffer.age += dt
      if (this.buffer.age > COMBAT.inputBuffer) this.buffer = null
    }

    this.wantsMove = Math.hypot(intent.x, intent.y) > 0.1
    this.updateDeflect(dt, intent.guard)
    this.transition(intent)
    if (!intent.talking) {
      this.updateStamina(dt, intent)
      this.updateMagic(dt)
    }
    this.act(dt, intent)
  }

  /** 手帳で外した武具を使っている途中だったら、その行動をやめる */
  private dropMissingGear (): void {
    if (this.hasSword) return
    if (this.buffer && STRIKES.includes(this.buffer.action)) this.buffer = null
    if (this.currentAction === 'attack') this.finish()
    if (this.hasShield) return
    this.armed = false
    if (this.currentAction === 'draw' || this.currentAction === 'sheathe') this.finish()
  }

  /** 抜刀か納刀を始める。盾だけを手にするときは、刃の音を立てない */
  private switchGrip (action: 'draw' | 'sheathe'): void {
    this.begin(action)
    this.emit({ type: this.hasSword ? action : 'equip', position: this.body.position })
  }

  /** ジャストガードの受付時間は、構えが始まった時ではなく、ガードを押した瞬間から数える。押し続けていれば開き直さない */
  private updateDeflect (dt: number, held: boolean): void {
    const { window, rest } = COMBAT.deflect
    if (!held) {
      this.guardRest += dt
      this.deflectWindow = 0
    } else if (this.guardHeld) this.deflectWindow = Math.max(0, this.deflectWindow - dt)
    else {
      this.deflectWindow = this.guardRest >= rest ? window : 0
      this.guardRest = 0
    }
    this.guardHeld = held
  }

  // ---- 状態遷移 ----

  private begin (action: PlayerAction): void {
    this.currentAction = action
    this.actionTime = 0
    this.previousActionTime = 0
    this.yawRate = 0
    this.climbing = null
    if (action !== 'guard') return
    // 走りながら構えたら、その勢いから滑らかに減速する
    this.guardX = Math.sin(this.body.yaw) * this.moveSpeed
    this.guardZ = Math.cos(this.body.yaw) * this.moveSpeed
  }

  private finish (): void {
    this.begin('move')
  }

  private transition (intent: PlayerIntent): void {
    const time = this.actionTime
    switch (this.currentAction) {
      case 'move':
        this.tryAct(intent)
        break
      case 'draw':
        if (time >= COMBAT.draw.attachAt) this.armed = true
        if (time >= COMBAT.draw.cancelFrom && this.tryAct(intent)) break
        if (time >= COMBAT.draw.duration) this.finish()
        break
      case 'sheathe':
        if (time >= COMBAT.sheathe.attachAt) this.armed = false
        if (this.tryDodge(intent)) break
        if (time >= COMBAT.sheathe.duration) this.finish()
        break
      case 'attack':
        this.transitionAttack(intent, time)
        break
      case 'guard':
        if (this.tryDodge(intent) || this.tryAttack()) break
        if (!intent.guard) this.finish()
        break
      case 'guardHit':
      case 'deflect': {
        const { guard, deflect } = COMBAT
        const [cancelFrom, duration] = this.currentAction === 'deflect'
          ? [deflect.cancelFrom, deflect.duration]
          : [guard.hitCancelFrom, guard.hitDuration]
        if (time >= cancelFrom && (this.tryDodge(intent) || this.tryAttack())) break
        if (time >= duration) {
          this.begin(intent.guard ? 'guard' : 'move')
          // 続けて構えている間は、防御が途切れないようにする
          if (intent.guard) this.actionTime = COMBAT.guard.raiseTime
        }
        break
      }
      case 'dodge':
        if (time >= COMBAT.dodge.cancelFrom && this.tryAct(intent)) break
        if (time >= COMBAT.dodge.duration) this.finish()
        break
      case 'drink': {
        const { healAt, heal, duration } = COMBAT.potion
        if (this.previousActionTime < healAt && time >= healAt) {
          this.inventory.remove('potion')
          this.health = Math.min(COMBAT.maxHealth, this.health + heal)
          this.emit({ type: 'heal', position: this.body.position })
        }
        if (time < healAt && this.tryDodge(intent)) break
        if (time >= duration) this.finish()
        break
      }
      case 'cast': {
        const { castTime, cancelFrom, duration } = SPELLS[this.casting]
        if (this.previousActionTime < castTime && time >= castTime) this.release(intent)
        if (time < castTime && this.tryDodge(intent)) break
        if (time >= cancelFrom && this.tryAct(intent)) break
        if (time >= duration || (time >= cancelFrom && this.wantsMove)) this.finish()
        break
      }
      case 'interact': {
        const { touchAt, duration } = INTERACTION.gestures[this.gesture]
        if (time < touchAt && this.tryDodge(intent)) break
        if (time >= touchAt) {
          this.touch?.()
          this.touch = null
        }
        if (time >= duration || (time >= touchAt + INTERACTION.releaseAfter && this.wantsMove)) this.finish()
        break
      }
      case 'climb':
        this.tryLetGo()
        break
      case 'guardBreak':
        if (time >= COMBAT.guard.breakDuration) this.finish()
        break
      case 'reel':
        if (time >= COMBAT.reel.cancelFrom) {
          if (this.tryDodge(intent)) break
          if (intent.guard) {
            this.begin('guard')
            break
          }
        }
        if (time >= COMBAT.reel.duration) this.finish()
        break
      case 'hurt':
        if (time >= COMBAT.hurt.duration) this.finish()
        break
      case 'dead':
        break
    }
  }

  private transitionAttack (intent: PlayerIntent, time: number): void {
    const attack = ATTACKS[this.attackId]
    if (attack.drawAt !== undefined && time >= attack.drawAt) this.armed = true
    if (this.previousActionTime < attack.activeFrom && time >= attack.activeFrom) {
      this.emit({ type: 'swing', position: this.body.position, heavy: this.attackId === 'heavy' || this.attackId === 'leap' })
    }
    if (time >= attack.comboFrom) {
      if (this.wantsLightAttack && attack.next && this.startAttack(attack.next)) return
      if (this.buffer?.action === 'heavy' && this.attackId !== 'heavy' && this.startAttack('heavy')) return
    }
    if (time >= attack.cancelFrom) {
      if (this.tryDodge(intent)) return
      if (intent.guard) return this.begin('guard')
    }
    if (time >= attack.moveFrom && Math.hypot(intent.x, intent.y) > 0.1) return this.finish()
    if (time >= attack.duration) this.finish()
  }

  /** 自由に動ける状態から、先行入力と押しっぱなしの入力を行動へ移す */
  private tryAct (intent: PlayerIntent): boolean {
    if (this.tryDodge(intent)) return true
    const requested = this.buffer?.action
    const wantsPotion = requested === 'potion' || (requested === 'sheatheOrPotion' && !this.armed)
    if (wantsPotion && this.potions > 0 && this.health < COMBAT.maxHealth) {
      this.buffer = null
      this.begin('drink')
      return true
    }
    if (requested === 'cast' && this.tryCast()) return true
    if (requested === 'interact') return this.tryInteract(intent)
    if (!this.armed) {
      if (this.currentAction === 'draw') return false
      if (this.tryLeap(intent)) return true
      // 納める剣がないときの入力を残すと、直後に抜いた剣を納めてしまう
      if (requested === 'sheathe' || requested === 'sheatheOrPotion') this.buffer = null
      const toggle = requested === 'toggleWeapon' || requested === 'drawOrAttack'
      if (!toggle && requested !== 'attack' && requested !== 'heavy' && !intent.guard) return false
      if (toggle) this.buffer = null
      this.switchGrip('draw')
      return true
    }
    if (this.tryAttack()) return true
    if (intent.guard) {
      this.begin('guard')
      return true
    }
    const wantsSprint = intent.sprint && !this.exhausted && Math.hypot(intent.x, intent.y) > 0.1
    // 武器を構えたままは全力疾走できない。走ろうとしたら自動で納める
    const wantsSheathe = requested === 'toggleWeapon' || requested === 'sheathe' || requested === 'sheatheOrPotion'
    if (wantsSheathe || (wantsSprint && this.currentAction === 'move')) {
      if (wantsSheathe) this.buffer = null
      this.switchGrip('sheathe')
      return true
    }
    return false
  }

  private tryCast (): boolean {
    const { spell } = this
    if (this.cooldowns[spell] > 0 || (spell === 'heal' && this.health >= COMBAT.maxHealth)) return false
    this.buffer = null
    if (this.mana < this.manaCostOf(spell)) {
      this.emit({ type: 'fizzle', position: this.body.position })
      return false
    }
    this.casting = spell
    this.begin('cast')
    this.emit({ type: 'chant', spell, position: this.body.position })
    return true
  }

  /** 唱え終えた魔術を働かせる。途中でよろめかされたら、魔力は減らない */
  private release (intent: PlayerIntent): void {
    const { casting, body } = this
    this.mana -= Math.min(this.mana, this.manaCostOf(casting))
    this.sinceManaUse = 0
    this.cooldowns[casting] = SPELLS[casting].cooldown
    if (casting === 'bolt') intent.launchBolt?.(localToWorld(MAGIC.bolt.muzzle, body.position, body.yaw), body.yaw)
    if (casting === 'barrier') {
      this.barrier = MAGIC.barrier.duration
      this.emit({ type: 'barrier', position: body.position })
    }
    if (casting === 'heal') {
      this.heal(MAGIC.heal.amount)
      this.emit({ type: 'heal', position: body.position })
    }
  }

  heal (amount: number): void {
    if (this.alive) this.health = Math.min(COMBAT.maxHealth, this.health + amount)
  }

  /** 目の前の物に手を伸ばす。武器を手にしていれば、落とし物を拾うときのほかは、先に納める */
  private tryInteract ({ interaction }: PlayerIntent): boolean {
    if (interaction && this.armed && !interaction.handy) {
      this.switchGrip('sheathe')
      return true
    }
    this.buffer = null
    if (!interaction) return false
    if (!interaction.gesture) {
      const before = this.currentAction
      interaction.act()
      return this.currentAction !== before
    }
    this.gesture = interaction.gesture
    this.touchYaw = interaction.yaw
    this.touch = interaction.act
    this.begin('interact')
    return true
  }

  // ---- 梯子 ----

  /** 梯子の前へ歩み寄り、上るか下り始める。descending なら、上の床から下りる */
  startClimb (ladder: Ladder, descending: boolean): void {
    const station = descending ? topStation(ladder) : 0
    this.begin('climb')
    this.climbing = { ladder, station, previousStation: station, direction: descending ? -1 : 1, mounted: false, stale: null }
  }

  /** 回避の操作で手を離し、飛び降りる。乗り降りの途中では離さない */
  private tryLetGo (): void {
    const { climbing } = this
    if (!climbing || this.buffer?.action !== 'dodge') return
    this.buffer = null
    const { ladder, station, mounted } = climbing
    if (!mounted || station < 1 || station > topStation(ladder) - 1) return
    this.finish()
    this.leave(ladder)
  }

  /** 梯子に引っかからずに落ちるよう、手前へ離れる */
  private leave ({ yaw }: Ladder): void {
    this.body.addImpulse(-Math.sin(yaw) * CLIMB.letGo, -Math.cos(yaw) * CLIMB.letGo)
  }

  /** 前へ倒すと上り、後ろへ倒すと下りる。カメラの向きには左右されない */
  private climb (dt: number, climbing: Climb, intent: PlayerIntent): void {
    const { body } = this
    const { ladder } = climbing
    const { speed, turnRate, patience } = CLIMB.walk
    let wish = Math.abs(intent.y) > CLIMB.input ? Math.sign(intent.y) : 0
    body.turnToward(ladder.yaw, turnRate * dt)
    this.moveSpeed = 0

    if (!climbing.mounted) {
      const goal = climberPosition(ladder, climbing.station)
      const dx = goal.x - body.position.x
      const dz = goal.z - body.position.z
      const distance = Math.hypot(dx, dz)
      if (distance > 0.03 || Math.abs(wrapAngle(ladder.yaw - body.yaw)) > 0.05) {
        if (this.actionTime > patience) return this.finish()
        const ratio = Math.min(speed, distance / dt) / (distance || 1)
        return body.move(dt, dx * ratio, dz * ratio)
      }
      climbing.mounted = true
      climbing.stale = wish === -climbing.direction ? wish : null
    }

    if (wish !== climbing.stale) climbing.stale = null
    else wish = 0
    climbing.previousStation = climbing.station
    climbing.station = this.nextStation(dt, climbing, wish)
    const goal = climberPosition(ladder, climbing.station)
    goal.y += PLAYER.controller.offset
    body.glide(dt, goal)
    if (climbing.station === 0 || climbing.station === topStation(ladder)) this.finish()
  }

  /** 横木に手足を掛け終えた所でだけ止まる */
  private nextStation (dt: number, climbing: Climb, wish: number): number {
    const { ladder, station } = climbing
    const last = topStation(ladder)
    if (wish !== 0) climbing.direction = wish
    const { direction } = climbing
    const resting = Number.isInteger(station) && station > 0 && station < last
    if (resting && wish === 0) return station
    const next = direction > 0 ? Math.floor(station) + 1 : Math.ceil(station) - 1
    const remaining = Math.abs(next - station)
    const step = dt / stationTime(ladder, station, direction)
    if (step < remaining) return clamp(station + direction * step, 0, last)
    // 続けて上り下りするときは、横木の所でつかえないよう、余った時間も進める
    return clamp(wish !== 0 && next > 0 && next < last ? next + direction * (step - remaining) : next, 0, last)
  }

  private get wantsLightAttack (): boolean {
    return this.buffer?.action === 'attack' || this.buffer?.action === 'drawOrAttack'
  }

  private tryAttack (): boolean {
    if (!this.armed) return false
    if (this.buffer?.action === 'heavy') return this.startAttack('heavy')
    return this.wantsLightAttack && this.startAttack('light1')
  }

  private startAttack (id: AttackId): boolean {
    if (this.stamina < ATTACKS[id].stamina) return false
    this.buffer = null
    this.attackId = id
    this.struck.clear()
    this.grazes.clear()
    this.spendStamina(ATTACKS[id].stamina)
    this.begin('attack')
    return true
  }

  /** 納刀中に方向を入れて攻撃すると、その方向へ跳びかかる */
  private tryLeap (intent: PlayerIntent): boolean {
    const heading = this.inputYaw(intent)
    if (heading === null || !this.wantsLightAttack || !this.startAttack('leap')) return false
    this.leapYaw = heading
    this.aimLeap(intent)
    this.emit({ type: 'draw', position: this.body.position })
    return true
  }

  /** 跳ぶ方向の近くに敵がいれば、斬る瞬間に刃が届くように向きと距離を合わせる */
  private aimLeap (intent: PlayerIntent): void {
    const { takeoff, landing, assist, strikeDistance, minTravel } = COMBAT.leap
    const enemy = intent.findEnemy?.(this.leapYaw, assist.distance, assist.angle)
    this.leapTravel = 1
    if (!enemy) return
    this.leapYaw = enemy.yaw
    const { activeFrom, activeTo } = ATTACKS.leap
    const flight = sampleAdvance('leap', landing) - sampleAdvance('leap', takeoff)
    const remaining = sampleAdvance('leap', (activeFrom + activeTo) / 2) - sampleAdvance('leap', Math.min(this.actionTime, takeoff))
    this.leapTravel = clamp(1 - (remaining - (enemy.distance - strikeDistance)) / flight, minTravel, 1)
  }

  /** 跳躍攻撃の移動。向きは踏み切りで決まり、空中では変わらない */
  private leap (dt: number, intent: PlayerIntent): void {
    const { turnRate, takeoff, landing } = COMBAT.leap
    const { actionTime, previousActionTime } = this
    if (previousActionTime < takeoff && actionTime >= takeoff) this.aimLeap(intent)
    this.body.turnToward(this.leapYaw, turnRate * dt)
    const airborne = previousActionTime >= takeoff && actionTime <= landing
    const step = sampleAdvance('leap', actionTime) - sampleAdvance('leap', previousActionTime)
    this.advance(dt, this.leapYaw, step * (airborne ? this.leapTravel : 1))
  }

  private tryDodge (intent: PlayerIntent): boolean {
    if (this.buffer?.action !== 'dodge' || this.stamina < COMBAT.dodge.stamina) return false
    this.buffer = null
    this.dodgeYaw = this.inputYaw(intent) ?? this.body.yaw
    this.spendStamina(COMBAT.dodge.stamina)
    this.begin('dodge')
    this.emit({ type: 'dodge', position: this.body.position })
    return true
  }

  // ---- スタミナ ----

  private spendStamina (amount: number): void {
    this.stamina = Math.max(0, this.stamina - amount)
    this.sinceStaminaUse = 0
    if (this.stamina === 0) this.exhausted = true
  }

  private updateStamina (dt: number, intent: PlayerIntent): void {
    const config = COMBAT.stamina
    this.sinceStaminaUse += dt
    if (this.isSprinting(intent)) {
      this.spendStamina(config.sprintCost * dt)
      return
    }
    if (this.sinceStaminaUse > config.regenDelay && this.alive) {
      const ratio = this.currentAction === 'guard' ? config.guardRegenRatio : 1
      this.stamina = Math.min(COMBAT.maxStamina, this.stamina + config.regen * ratio * dt)
    }
    if (this.stamina >= config.sprintRecover) this.exhausted = false
  }

  private updateMagic (dt: number): void {
    this.sinceManaUse += dt
    if (this.sinceManaUse > MAGIC.regenDelay && this.alive) this.mana = Math.min(MAGIC.maxMana, this.mana + MAGIC.regen * dt)
    for (const spell of SPELL_ORDER) this.cooldowns[spell] = Math.max(0, this.cooldowns[spell] - dt)
    if (this.barrier <= 0) return
    this.barrier = Math.max(0, this.barrier - dt)
    if (this.barrier === 0) this.emit({ type: 'barrierEnd', position: this.body.position })
  }

  private isSprinting (intent: PlayerIntent): boolean {
    return this.currentAction === 'move' && !this.armed && !this.exhausted &&
      intent.sprint && Math.hypot(intent.x, intent.y) > 0.1
  }

  // ---- 移動 ----

  private act (dt: number, intent: PlayerIntent): void {
    const { body } = this
    const time = this.actionTime
    switch (this.currentAction) {
      case 'move':
      case 'draw':
      case 'sheathe':
      case 'drink':
        this.steer(dt, intent)
        body.move(dt, Math.sin(body.yaw) * this.moveSpeed, Math.cos(body.yaw) * this.moveSpeed)
        this.moveSpeed = Math.min(this.moveSpeed, body.speed + PLAYER.movement.blockedSpeedMargin)
        return

      case 'attack': {
        if (this.attackId === 'leap') return this.leap(dt, intent)
        const attack = ATTACKS[this.attackId]
        // 向きを変えられるのは予備動作の間だけ。振り始めたら軌道を固定する。
        // ガードを押したままなら、方向入力は横歩きのためのものなので、向きには使わない
        const target = intent.focusYaw ?? (intent.guard ? null : this.aimedYaw(intent)) ?? intent.assistYaw
        if (target !== null && time < attack.activeFrom) body.turnToward(target, COMBAT.attackTurnRate * COMBAT.attackSpeed * dt)
        const { attackId, previousActionTime } = this
        this.advance(dt, body.yaw, sampleAdvance(attackId, time) - sampleAdvance(attackId, previousActionTime))
        return
      }

      case 'dodge': {
        body.turnToward(this.dodgeYaw, COMBAT.dodge.turnRate * dt)
        const step = sampleAdvance('dodge', time) - sampleAdvance('dodge', this.previousActionTime)
        this.advance(dt, this.dodgeYaw, (step / DODGE_TRAVEL) * COMBAT.dodge.distance)
        // 起き上がりの勢いのまま走り出せるようにする
        if (this.wantsMove) this.moveSpeed = Math.min(body.speed, PLAYER.movement.runSpeed)
        return
      }

      case 'cast': {
        const { aimYaw } = intent
        const aiming = this.casting === 'bolt' && time < SPELLS.bolt.castTime && aimYaw !== undefined
        if (aiming) body.turnToward(aimYaw, MAGIC.bolt.faceRate * dt)
        this.advance(dt, body.yaw, 0)
        return
      }

      case 'interact':
        body.turnToward(this.touchYaw, INTERACTION.turnRate * dt)
        this.advance(dt, body.yaw, 0)
        return

      case 'climb':
        if (this.climbing) this.climb(dt, this.climbing, intent)
        return

      case 'guard':
        this.faceFocus(dt, intent)
        this.sidestep(dt, intent)
        return

      case 'guardHit':
      case 'deflect':
        this.faceFocus(dt, intent)
        this.advance(dt, body.yaw, 0)
        return

      case 'dead':
        // 後ずさってから倒れる
        this.advance(dt, body.yaw, sampleAdvance('dead', time) - sampleAdvance('dead', this.previousActionTime))
        return

      default:
        this.advance(dt, body.yaw, 0)
    }
  }

  private advance (dt: number, yaw: number, distance: number): void {
    this.body.move(dt, (Math.sin(yaw) * distance) / dt, (Math.cos(yaw) * distance) / dt)
    this.moveSpeed = 0
  }

  /** 方向入力のワールド角度。画面右は (-cos, sin) */
  private inputYaw (intent: PlayerIntent): number | null {
    if (Math.hypot(intent.x, intent.y) < 0.1) return null
    const sin = Math.sin(intent.cameraYaw)
    const cos = Math.cos(intent.cameraYaw)
    return Math.atan2(intent.y * sin - intent.x * cos, intent.y * cos + intent.x * sin)
  }

  /** 入力した方向。近くに敵がいれば、少しそれていてもその敵の方角にする */
  private aimedYaw (intent: PlayerIntent): number | null {
    const heading = this.inputYaw(intent)
    if (heading === null) return null
    const { distance, inputAngle } = COMBAT.assist
    return intent.findEnemy?.(heading, distance, inputAngle)?.yaw ?? heading
  }

  private maxMoveSpeed (intent: PlayerIntent): number {
    if (this.currentAction === 'draw') return COMBAT.draw.speed
    if (this.currentAction === 'sheathe') return COMBAT.sheathe.speed
    if (this.currentAction === 'drink') return COMBAT.potion.speed
    if (this.armed) return COMBAT.armedRunSpeed
    return this.isSprinting(intent) ? PLAYER.movement.sprintSpeed : PLAYER.movement.runSpeed
  }

  private steer (dt: number, intent: PlayerIntent): void {
    const config = PLAYER.movement
    const targetYaw = this.inputYaw(intent)
    if (targetYaw === null) {
      this.yawRate = 0
      this.moveSpeed = moveToward(this.moveSpeed, 0, config.deceleration * dt)
      return
    }

    const delta = wrapAngle(targetYaw - this.body.yaw)
    const turnRate = lerp(
      config.turnRateIdle, config.turnRateSprint, clamp(this.moveSpeed / config.sprintSpeed, 0, 1)
    )
    const turnSpeed = Math.min(turnRate, Math.abs(delta) * config.turnSharpness)
    this.yawRate = this.body.turnToward(targetYaw, turnSpeed * dt) / dt

    // 体の向きへ進み、向きがずれている間は減速する。横滑りせずに弧を描いて曲がる
    const alignment = Math.max(config.minAlignment, Math.cos(wrapAngle(targetYaw - this.body.yaw)))
    const target = this.maxMoveSpeed(intent) * Math.min(1, Math.hypot(intent.x, intent.y)) * alignment
    const rate = this.moveSpeed > target
      ? config.deceleration
      : this.moveSpeed >= config.runSpeed ? config.sprintAcceleration : config.acceleration
    this.moveSpeed = moveToward(this.moveSpeed, target, rate * dt)
  }

  /** 注視している敵へ向き直る。注視していなければ、構えたときの向きを保つ */
  private faceFocus (dt: number, { focusYaw }: PlayerIntent): void {
    if (focusYaw === undefined || focusYaw === null) return
    const { rate, sharpness } = COMBAT.guard.turn
    const gap = Math.abs(wrapAngle(focusYaw - this.body.yaw))
    this.body.turnToward(focusYaw, Math.min(rate, gap * sharpness) * dt)
  }

  /**
   * ガード中に進む方向。カメラは敵を少し横から映すため、そのまま基準にすると、横歩きで間合いが開いていく。
   * カメラが敵の方を向いていれば、敵の方向を前とみなす
   */
  private guardHeading (intent: PlayerIntent): number | null {
    const heading = this.inputYaw(intent)
    const { focusYaw, cameraYaw } = intent
    if (heading === null || focusYaw === undefined || focusYaw === null) return heading
    const { full, none } = COMBAT.guard.align
    const gap = wrapAngle(focusYaw - cameraYaw)
    return heading + gap * (1 - smoothstep(full, none, Math.abs(gap)))
  }

  /** ガード中の移動。体の向きとは関係なく、入力の方向へ平行に動く */
  private sidestep (dt: number, intent: PlayerIntent): void {
    const { body } = this
    const { forward, side, back, acceleration } = COMBAT.guard.walk
    const heading = this.guardHeading(intent)
    let targetX = 0
    let targetZ = 0
    if (heading !== null) {
      const ahead = Math.cos(heading - body.yaw)
      const across = Math.sin(heading - body.yaw)
      const speed = Math.min(1, Math.hypot(intent.x, intent.y)) / Math.hypot(ahead / (ahead > 0 ? forward : back), across / side)
      targetX = Math.sin(heading) * speed
      targetZ = Math.cos(heading) * speed
    }
    const gapX = targetX - this.guardX
    const gapZ = targetZ - this.guardZ
    const ratio = Math.min(1, (acceleration * dt) / (Math.hypot(gapX, gapZ) || 1))
    this.guardX += gapX * ratio
    this.guardZ += gapZ * ratio
    body.move(dt, this.guardX, this.guardZ)

    // 壁に止められた分の勢いは残さない
    const kept = Math.min(1, (body.speed + PLAYER.movement.blockedSpeedMargin) / (Math.hypot(this.guardX, this.guardZ) || 1))
    this.guardX *= kept
    this.guardZ *= kept
    // 構えを解いたら、前へ進んでいた分だけ走りに引き継ぐ
    this.moveSpeed = Math.max(0, this.guardX * Math.sin(body.yaw) + this.guardZ * Math.cos(body.yaw))
  }

  // ---- 戦闘の判定 ----

  /** この更新で刃が通った軌跡。判定が出ていなければ空 */
  bladeSweep (): BladeSegment[] {
    if (this.currentAction !== 'attack') return []
    const { activeFrom, activeTo } = ATTACKS[this.attackId]
    const from = Math.max(this.previousActionTime, activeFrom)
    const to = Math.min(this.actionTime, activeTo)
    if (from >= to) return []
    const steps = COMBAT.sword.sweepSteps
    const span = this.actionTime - this.previousActionTime
    return Array.from({ length: steps + 1 }, (_, i) => {
      const time = lerp(from, to, i / steps)
      const alpha = span > 0 ? (time - this.previousActionTime) / span : 1
      return bladeSegment(this.attackId, time, this.body.positionAt(alpha), this.body.yawAt(alpha))
    })
  }

  /** 刃の判定が、この更新で終わったか */
  get bladeSpent (): boolean {
    return this.actionTime >= ATTACKS[this.attackId].activeTo
  }

  get currentAttack (): (typeof ATTACKS)[AttackId] {
    return ATTACKS[this.attackId]
  }

  /** 跳躍攻撃で足が地面から離れている高さ (m)。体の当たり判定は地面に残るため、別に求める */
  get leapHeight (): number {
    return this.currentAction === 'attack' && this.attackId === 'leap' ? sampleLeapHeight(this.actionTime) : 0
  }

  get isInvulnerable (): boolean {
    const { invulnerableFrom, invulnerableTo } = COMBAT.dodge
    return this.currentAction === 'dodge' && this.actionTime >= invulnerableFrom && this.actionTime <= invulnerableTo
  }

  /** 敵の攻撃を受ける。source は攻撃してきた相手の位置、force は押される強さの倍率 */
  receiveHit (damage: number, source: Vec3, force = 1): HitResult {
    if (!this.alive || this.invulnerable > 0) return 'ignored'
    if (this.isInvulnerable) return 'evaded'

    const dx = source.x - this.body.position.x
    const dz = source.z - this.body.position.z
    const length = Math.hypot(dx, dz) || 1
    const recoil = (strength: number) => this.body.addImpulse((-dx / length) * strength * force, (-dz / length) * strength * force)

    const { currentAction } = this
    const facing = Math.abs(wrapAngle(Math.atan2(dx, dz) - this.body.yaw)) <= COMBAT.guard.halfAngle
    // 押した直後ほど「当たる直前」なので、盾が上がり切るのを待たずに弾く
    if (facing && this.deflectWindow > 0 && (currentAction === 'guard' || currentAction === 'deflect')) {
      // 弾けたら、次の攻撃にもすぐ構え直せる
      this.guardRest = Infinity
      recoil(COMBAT.deflect.knockback)
      this.begin('deflect')
      return 'deflected'
    }
    const guarding = currentAction === 'guardHit' || currentAction === 'deflect' ||
      (currentAction === 'guard' && this.actionTime >= COMBAT.guard.raiseTime)
    let taken = damage
    let broken = false
    if (guarding && facing) {
      const cost = damage * COMBAT.guard.staminaPerDamage
      broken = this.stamina < cost
      this.spendStamina(cost)
      if (!broken) {
        recoil(COMBAT.guard.knockback)
        this.begin('guardHit')
        return 'guarded'
      }
      taken = damage * COMBAT.guard.breakDamageRatio
    }

    if (this.barrier > 0) {
      taken *= 1 - MAGIC.barrier.reduction
      this.emit({ type: 'absorb', position: this.body.position })
    }
    this.health = Math.max(0, this.health - taken * this.inventory.damageScale)
    this.buffer = null
    // 梯子の上で背中を斬られても、梯子へ押し付けられずに落ちる
    if (this.climbing?.mounted) this.leave(this.climbing.ladder)
    else recoil(COMBAT.hurt.knockback)
    if (this.health <= 0) {
      this.begin('dead')
      return 'dead'
    }
    this.begin(broken ? 'guardBreak' : 'hurt')
    this.invulnerable = (broken ? COMBAT.guard.breakDuration : COMBAT.hurt.duration) + COMBAT.hurt.invulnerableAfter
    return broken ? 'broken' : 'hurt'
  }

  /** 高い所から落ちた。盾も鎧も役に立たない */
  perish (): void {
    if (!this.alive) return
    this.health = 0
    this.buffer = null
    this.begin('dead')
    this.emit({ type: 'death', position: this.body.position })
  }

  /** 攻撃を弾き返され、よろける */
  reel (direction: Vec3): void {
    const { knockback } = COMBAT.reel
    this.buffer = null
    this.body.addImpulse(direction.x * knockback, direction.z * knockback)
    this.begin('reel')
  }

  /** 前回と今回の更新結果を補間した、描画用の姿勢 */
  getPose (alpha: number): PlayerPose {
    const { climbing } = this
    return {
      position: this.body.positionAt(alpha),
      yaw: this.body.yawAt(alpha),
      speed: this.body.speed,
      moveAngle: this.currentAction === 'guard' ? wrapAngle(Math.atan2(this.guardX, this.guardZ) - this.body.yaw) : 0,
      yawRate: this.yawRate,
      verticalSpeed: this.body.verticalSpeed,
      grounded: this.body.grounded,
      action: this.currentAction,
      actionTime: lerp(this.previousActionTime, this.actionTime, alpha),
      attack: this.attackId,
      spell: this.casting,
      gesture: this.gesture,
      armed: this.armed,
      inCombat: this.inCombat,
      wantsMove: this.wantsMove,
      climb: climbing?.mounted ? { ladder: climbing.ladder, station: lerp(climbing.previousStation, climbing.station, alpha) } : null
    }
  }

  /** 体力、スタミナ、魔力をすべて取り戻す */
  recover (): void {
    this.health = COMBAT.maxHealth
    this.stamina = COMBAT.maxStamina
    this.mana = MAGIC.maxMana
    this.exhausted = false
  }

  respawn (): void {
    this.recover()
    this.placeAt(this.spawn, this.spawnYaw)
  }

  /** 途中の行動をやめ、武器を納めた状態で立たせる。体力などは変えない */
  placeAt (position: Vec3, yaw: number): void {
    this.body.teleport(position, yaw)
    this.armed = false
    this.buffer = null
    this.moveSpeed = 0
    this.invulnerable = 0
    this.barrier = 0
    this.touch = null
    this.guardRest = Infinity
    this.deflectWindow = 0
    for (const spell of SPELL_ORDER) this.cooldowns[spell] = 0
    this.struck.clear()
    this.grazes.clear()
    this.finish()
  }

  dispose (): void {
    this.body.dispose()
  }
}
