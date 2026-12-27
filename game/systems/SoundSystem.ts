import {
  AUDIO, CHANT_SOUNDS, GATHER_SOUND, HIDES, SOUNDS, VOICES, WORK_SOUNDS, type Ground, type Layer, type Note, type Walker
} from '../../data/audio'
import type { County } from '../../data/county'
import { SPELLS } from '../../data/magic'
import type { EnemyKind } from '../../data/world'
import { Ambience, type Surroundings } from '../audio/Ambience'
import { Music, type TrackName } from '../audio/Music'
import type { SoundBank } from '../audio/SoundBank'
import { SoundStage, type Volumes } from '../audio/SoundStage'
import { clamp } from '../core/math'
import type { Work } from '../entities/VillagerView'
import type { Vec3 } from '../types'
import type { CombatEvent } from './combatEvents'

/** 足が地面に着いた知らせ */
export interface Footfall {
  walker: Walker
  position: Vec3
  /** 踏み込みの強さ。0 が忍び足、1 が全力疾走 */
  force: number
}

/** 毎フレーム渡す、音に関わる周りの様子 */
export interface Soundscape extends Surroundings {
  listener: Vec3
  yaw: number
  /** 曲を選ぶ場面。null なら曲を鳴らさない */
  scene: 'title' | 'journey' | null
  /** こちらを狙っている敵の数と、その中に青銅喰いがいるか */
  foes: number
  boss: boolean
  /** 中にいる部屋の残響の強さ */
  roomEcho: number
  /** ポーズや手帳で、進行が止まっているか */
  paused: boolean
}

/** 地響きや咆哮は遠くまで届く */
const FAR_EVENTS: ReadonlySet<CombatEvent['type']> = new Set(['roar', 'stomp'])
/** 出口を空けておく時間 (秒)。最も長い声に合わせる */
const EVENT_SECONDS = 1.2

/** 出来事、足音、周りの様子を音にする。どの音を重ねるかは data/audio.ts に書く */
export class SoundSystem {
  private stage: SoundStage | null = null
  private ambience: Ambience | null = null
  private music: Music | null = null
  private volumes: Volumes = { volume: 0.7, music: 0.7, effects: 1 }
  private paused = false
  private battleTime = Infinity
  private out: AudioNode | null = null
  /** 最後に敵が倒れた時刻 */
  private lastDeath = -Infinity

  /** halls は、残響の付く石に囲まれた場所 */
  constructor (private readonly bank: SoundBank, private readonly root: string, private readonly halls: County['halls']) {}

  /** ブラウザの制限により、ユーザー操作の中で呼ぶ */
  unlock (): void {
    if (!this.stage) {
      const stage = this.stage = new SoundStage()
      this.ambience = new Ambience(stage, this.bank)
      this.music = new Music(stage, this.root)
      this.applyVolumes()
    }
    void this.stage.context.resume()
  }

  /** ブラウザの許可を待っていて、まだ鳴らせないか */
  get blocked (): boolean {
    return this.stage !== null && this.stage.context.state !== 'running'
  }

  setVolumes ({ volume, music, effects }: Volumes): void {
    this.volumes = { volume, music, effects }
    this.applyVolumes()
  }

  private applyVolumes (): void {
    this.stage?.setVolumes(this.volumes, this.paused ? AUDIO.paused : 1)
  }

  update (dt: number, scape: Soundscape): void {
    const { stage } = this
    if (!stage) return
    if (scape.paused !== this.paused) {
      this.paused = scape.paused
      this.applyVolumes()
    }
    stage.setListener(scape.listener, scape.yaw)
    const hall = Math.max(0, ...this.halls.map(({ x, z, radius, echo }) =>
      echo * clamp((radius - Math.hypot(scape.listener.x - x, scape.listener.z - z)) / AUDIO.echo.fade, 0, 1)))
    stage.setEcho(Math.max(hall, scape.roomEcho, AUDIO.echo.open * (1 - scape.indoors)))
    this.ambience?.update(dt, scape)

    const { calmAfter, battle } = AUDIO.music
    this.battleTime = scape.foes > 0 ? 0 : this.battleTime + dt
    const openness = scape.boss ? battle.open : battle.closed + battle.perFoe * Math.max(0, scape.foes - 1)
    this.music?.update(dt, this.chooseTrack(scape, Math.max(hall, scape.roomEcho), this.battleTime < calmAfter), openness)
  }

  private chooseTrack ({ scene }: Soundscape, hall: number, fighting: boolean): TrackName | null {
    if (scene === null) return null
    if (scene === 'title') return 'wander'
    if (fighting) return 'battle'
    return hall > 0 ? 'depths' : 'wander'
  }

  /** wear は身に着けている物の擦れる音。主人公だけが立てる */
  step ({ walker, position, force }: Footfall, ground: Ground, wear: 'leather' | 'mail'): void {
    const { stage } = this
    if (!stage) return
    const { steps, range, voices } = AUDIO
    const { cue, gain, effort, rate } = steps.walkers[walker]
    const out = stage.outletAt(position, walker === 'beast' ? range.beastStep : range.step, 0.35, voices.steps)
    if (!out) return
    const level = gain * (1 + effort * force)
    if (cue) {
      this.bank.play(stage.context, out, cue, { gain: level, rate })
      return
    }
    const surface = steps.grounds[ground]
    this.bank.play(stage.context, out, surface.cue, { gain: level * surface.gain, rate: rate * surface.rate })
    if (surface.under) this.bank.play(stage.context, out, surface.under.cue, { gain: level * surface.under.gain, rate })
    if (walker === 'hero') this.bank.play(stage.context, out, wear, { gain: level * steps.wear[wear] * (0.4 + force * 0.6), delay: 0.03 })
  }

  /** 住人の仕事の音 */
  work (work: Work, position: Vec3): void {
    if (this.open(position, AUDIO.range.near)) this.layer(work in WORK_SOUNDS ? WORK_SOUNDS[work as keyof typeof WORK_SOUNDS] : WORK_SOUNDS.other)
  }

  handle (event: CombatEvent): void {
    if (!this.open(event.position, FAR_EVENTS.has(event.type) ? AUDIO.range.far : AUDIO.range.near)) return
    switch (event.type) {
      case 'swing': return this.layer(event.heavy ? SOUNDS.swingHeavy : SOUNDS.swing)
      case 'stomp': return this.layer(event.heavy ? SOUNDS.stompHeavy : SOUNDS.stomp)
      case 'hit': return this.strike(event.kind, event.heavy)
      case 'growl':
      case 'lunge':
        return this.layer([VOICES[event.kind][event.type]])
      case 'foeDeath':
        this.lastDeath = this.stage!.context.currentTime
        return this.layer([VOICES[event.kind].foeDeath])
      case 'gather': return this.gather([GATHER_SOUND], event.seconds)
      case 'chant': return this.gather(CHANT_SOUNDS[event.spell], SPELLS[event.spell].castTime)
      case 'gain':
        if (event.gold > 0) this.layer(SOUNDS.gold)
        // 宝箱と礼は華やかに、拾った物と預かった物は手に取る音だけにする
        if (Object.keys(event.items).length > 0) this.layer(event.source === 'chest' || (typeof event.source === 'object' && 'quest' in event.source) ? SOUNDS.treasure : SOUNDS.loot)
        return
      case 'quest': return this.layer({ active: SOUNDS.questActive, ready: SOUNDS.questReady, done: SOUNDS.questDone }[event.stage])
      // 文字の知らせか、手に入れた音で足りる
      case 'bagFull':
      case 'swordless':
      case 'pickUp':
      case 'discover':
        return
      default: return this.layer(SOUNDS[event.type])
    }
  }

  /** これから鳴らす音の出口を、その位置に開く */
  private open (position: Vec3, range: number): AudioNode | null {
    this.out = this.stage?.outletAt(position, range, EVENT_SECONDS) ?? null
    return this.out
  }

  private layer (layers: readonly (Layer | Note)[]): void {
    if (this.stage && this.out) this.bank.layer(this.stage.context, this.out, layers)
  }

  /** 斬った音に、相手の体の音と声を重ねる */
  private strike (kind: EnemyKind, heavy: boolean): void {
    this.layer(heavy ? SOUNDS.hitHeavy : SOUNDS.hit)
    const hide = HIDES[kind]
    if (hide) this.layer([hide])
    const { hurt } = VOICES[kind]
    // 倒した一撃では、最期の声に重ねない
    const dying = this.stage!.context.currentTime - this.lastDeath < 0.05
    if (hurt && !dying && (heavy || Math.random() < AUDIO.cry)) this.layer([hurt])
  }

  /** 放つ瞬間に鳴り終わるよう、力が高まる音の長さを合わせる */
  private gather (layers: readonly Layer[], seconds: number): void {
    this.layer(layers.map((layer) => layer.cue === GATHER_SOUND.cue ? { ...layer, rate: this.bank.rateFor(layer.cue, seconds) } : layer))
  }

  dispose (): void {
    this.music?.dispose()
    this.stage?.dispose()
    this.stage = this.ambience = this.music = null
  }
}
