import { AUDIO, type Ground, type Walker } from '../../data/audio'
import type { AltarId } from '../../data/balance'
import { SPELLS, type SpellId } from '../../data/magic'
import type { EnemyKind } from '../../data/world'
import { Ambience, type Surroundings } from '../audio/Ambience'
import { Music, type TrackName } from '../audio/Music'
import type { CueName, PlayOptions, SoundBank } from '../audio/SoundBank'
import { SoundStage, type Volumes } from '../audio/SoundStage'
import { Synth } from '../audio/Synth'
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
  /** ポーズや手帳で、進行が止まっているか */
  paused: boolean
}

/** 地響きや咆哮は遠くまで届く */
const FAR_EVENTS: ReadonlySet<CombatEvent['type']> = new Set(['roar', 'stomp'])
/** 出口を空けておく時間 (秒)。最も長い声に合わせる */
const EVENT_SECONDS = 1.2

/** 出来事、足音、周りの様子を音にする。録音から作った音と、波形から合成した音を重ねる */
export class SoundSystem {
  private stage: SoundStage | null = null
  private synth: Synth | null = null
  private ambience: Ambience | null = null
  private music: Music | null = null
  private volumes: Volumes = { volume: 0.7, music: 0.7, effects: 1 }
  private paused = false
  private battleTime = Infinity
  private out: AudioNode | null = null

  constructor (private readonly bank: SoundBank, private readonly root: string) {}

  /** ブラウザの制限により、ユーザー操作の中で呼ぶ */
  unlock (): void {
    if (!this.stage) {
      const stage = this.stage = new SoundStage()
      this.synth = new Synth(stage.context)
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
    const hall = Math.max(0, ...AUDIO.halls.map(({ x, z, radius, echo }) =>
      echo * clamp((radius - Math.hypot(scape.listener.x - x, scape.listener.z - z)) / AUDIO.echo.fade, 0, 1)))
    stage.setEcho(hall)
    this.ambience?.update(dt, scape)

    const { calmAfter, battle } = AUDIO.music
    this.battleTime = scape.foes > 0 ? 0 : this.battleTime + dt
    const openness = scape.boss ? battle.open : battle.closed + battle.perFoe * Math.max(0, scape.foes - 1)
    this.music?.update(dt, this.chooseTrack(scape, hall, this.battleTime < calmAfter), openness)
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
    if (!this.open(position, AUDIO.range.near)) return
    const vary = 0.92 + Math.random() * 0.16
    if (work === 'work') {
      // 槌が鉄を打つ
      this.play('clash', { gain: 0.22, rate: 0.55 })
      this.synth!.pluck(0.07, 0.7, 1180 + Math.random() * 40)
      this.synth!.tone(0.2, 0.09, 190, 90, 'triangle')
    } else if (work === 'chop') {
      this.play('block', { gain: 0.34, rate: 1.25 * vary })
      this.synth!.tone(0.22, 0.1, 210 * vary, 95, 'triangle')
    } else if (work === 'till') {
      this.play('stepDirt', { gain: 0.42, rate: 0.7 * vary })
      this.play('stepGrass', { gain: 0.16, rate: 0.6 * vary, delay: 0.05 })
    } else if (work === 'draw') {
      // 濡れた縄が軸木を軋ませる
      this.play('leather', { gain: 0.24, rate: 0.5 * vary })
    } else this.play('stepGrass', { gain: 0.14, rate: 1.7 * vary, delay: 0.35 })
  }

  handle (event: CombatEvent): void {
    if (!this.open(event.position, FAR_EVENTS.has(event.type) ? AUDIO.range.far : AUDIO.range.near)) return
    const synth = this.synth!
    const vary = 0.94 + Math.random() * 0.12
    switch (event.type) {
      case 'swing':
        this.play('whoosh', { gain: event.heavy ? 0.75 : 0.5, rate: event.heavy ? 0.72 : 1 })
        this.play('blade', { gain: event.heavy ? 0.16 : 0.1, rate: event.heavy ? 0.85 : 1 })
        break
      case 'hit':
        this.play('flesh', { gain: event.heavy ? 1.15 : 0.85, rate: event.heavy ? 0.8 : 1 })
        this.play('clash', { gain: event.heavy ? 0.16 : 0.1, rate: 0.72 })
        if (event.heavy) synth.tone(0.7, 0.26, 130 * vary, 42, 'sine')
        break
      case 'guard':
        this.play('block', { gain: 0.95 })
        break
      case 'deflect':
        // 刃が盾を滑り、澄んだ響きが長く残る
        this.play('block', { gain: 0.8, rate: 1.15 })
        this.play('clash', { gain: 0.6, rate: 0.9 })
        for (const [i, partial] of [1240, 1985, 3130, 4420].entries()) {
          synth.tone(0.15 - i * 0.028, 0.95 - i * 0.15, partial * vary, partial * vary * 0.995, 'sine')
        }
        break
      case 'guardBreak':
        this.play('block', { gain: 1.1, rate: 0.7 })
        this.play('gear', { gain: 0.6, rate: 0.8, delay: 0.05 })
        synth.tone(0.6, 0.34, 170, 45, 'triangle')
        break
      case 'hurt':
        this.play('flesh', { gain: 1, rate: 0.88 })
        this.play('leather', { gain: 0.5, delay: 0.04 })
        synth.tone(0.6, 0.2, 120 * vary, 42, 'sine')
        break
      case 'dodge':
        this.play('whoosh', { gain: 0.3, rate: 0.62 })
        this.play('leather', { gain: 0.45, rate: 0.8 })
        this.play('stepDirt', { gain: 0.22, rate: 0.7, delay: 0.24 })
        break
      case 'draw':
        this.play('draw', { gain: 0.42 })
        break
      case 'sheathe':
        this.play('sheathe', { gain: 0.36, delay: 0.14 })
        break
      case 'heal':
        this.play('bottle', { gain: 0.4 })
        this.play('gulp', { gain: 0.4, delay: 0.18 })
        for (const [i, note] of [392, 523, 659].entries()) synth.tone(0.07, 0.5, note, note, 'sine', 0.2 + i * 0.07)
        break
      case 'growl':
      case 'lunge':
      case 'foeDeath':
        this.voice(event.type, event.kind)
        break
      case 'gather':
        // 放つ瞬間へ向けて高まる、張り詰めた高まり
        for (const [i, partial] of [311, 466, 740].entries()) {
          synth.swell(0.09, event.seconds + 0.12, partial * 0.72 * vary, partial * vary, i * 0.05)
        }
        break
      case 'orb':
        synth.tone(0.2, 0.5, 740 * vary, 311, 'sine')
        synth.hiss(0.25, 0.4, 900, 2400, 2.2)
        break
      case 'orbBurst':
        for (const partial of [523, 831, 1244]) synth.tone(0.12, 0.45, partial * vary, partial * vary * 0.9, 'sine')
        synth.hiss(0.35, 0.22, 3000, 700, 0.9)
        break
      case 'shock':
        synth.tone(0.6, 0.6, 180, 46, 'sine')
        for (const partial of [233, 370, 587]) synth.tone(0.14, 1.1, partial, partial * 0.97, 'sine')
        synth.hiss(0.5, 0.45, 500, 2600, 0.8)
        break
      case 'roar':
        this.play('beastRoar', { gain: 1.3 })
        // 体に埋まった青銅の破片が、声に共鳴する
        for (const partial of [147, 220, 349]) synth.tone(0.1, 2.2, partial, partial * 0.985, 'sine', 0.25)
        break
      case 'stomp':
        this.play('stepHuge', { gain: event.heavy ? 1.5 : 1, rate: event.heavy ? 0.75 : 0.95 })
        synth.tone(event.heavy ? 0.9 : 0.4, event.heavy ? 0.5 : 0.24, 78 * vary, 30, 'sine')
        break
      case 'death':
        this.play('flesh', { gain: 0.8, rate: 0.7 })
        this.play('gear', { gain: 0.5, rate: 0.85, delay: 0.5 })
        synth.tone(0.6, 1.8, 92, 34, 'sine')
        synth.pluck(0.12, 3, 131, 0.3)
        break
      case 'chant':
      case 'bolt':
      case 'boltBurst':
      case 'barrier':
      case 'absorb':
      case 'barrierEnd':
      case 'fizzle':
        this.magic(event.type, event.type === 'chant' ? event.spell : 'bolt', vary)
        break
      case 'soul':
        // 刃が高く震え、魂を啜る
        synth.swell(0.16, 0.8, 880 * vary, 294)
        synth.swell(0.12, 0.9, 932 * vary, 311, 0.05)
        synth.tone(0.4, 0.5, 98, 55, 'sine', 0.5)
        break
      case 'pray':
        this.prayer(event.altar)
        break
      case 'boonEnd':
        synth.pluck(0.12, 0.9, 440)
        synth.pluck(0.1, 1.2, 330, 0.18)
        break
      case 'rest':
        // 低い弦が、間を置いて二つ鳴る
        synth.pluck(0.24, 2.4, 523)
        synth.pluck(0.13, 2, 392, 0.5)
        break
      case 'openChest':
        // 錠が外れ、蓋が当たる
        this.play('latch', { gain: 0.6 })
        this.play('leather', { gain: 0.5, rate: 0.5, delay: 0.12 })
        synth.tone(0.35, 0.16, 110, 62, 'triangle', 0.55)
        break
      case 'openDoor':
        // 掛け金が外れ、革の蝶番がきしむ
        this.play('latch', { gain: 0.3, rate: 1.15 })
        this.play('leather', { gain: 0.42, rate: 0.42 * vary, delay: 0.08 })
        break
      case 'closeDoor':
        this.play('leather', { gain: 0.3, rate: 0.46 * vary })
        synth.tone(0.3, 0.14, 128 * vary, 70, 'triangle', 0.72)
        this.play('latch', { gain: 0.24, rate: 0.95, delay: 0.76 })
        break
      case 'read':
        this.play('paper', { gain: 0.3 })
        synth.pluck(0.1, 1.8, 233, 0.12)
        break
      case 'trade':
        this.play('coin', { gain: 0.5 })
        break
      case 'equip':
        this.play('gear', { gain: 0.5 })
        break
      case 'discard':
        // 袋から出し、地面へ落とす
        this.play('leather', { gain: 0.45, rate: 0.8 })
        this.play('gear', { gain: 0.3, rate: 0.7, delay: 0.16 })
        break
      case 'gain':
        if (event.gold > 0) this.play('coin', { gain: 0.4 })
        if (Object.keys(event.items).length > 0) [523, 784].forEach((note, i) => synth.pluck(0.13, 0.9, note, 0.16 + i * 0.1))
        break
      case 'quest': {
        const notes = { active: [294, 392], ready: [392, 523, 587], done: [392, 494, 587, 784] }[event.stage]
        notes.forEach((note, i) => synth.pluck(0.15, 1.5, note, 0.1 + i * 0.16))
        break
      }
    }
  }

  /** これから鳴らす音の出口を、その位置に開く */
  private open (position: Vec3, range: number): AudioNode | null {
    this.out = this.stage?.outletAt(position, range, EVENT_SECONDS) ?? null
    if (this.out) this.synth!.out = this.out
    return this.out
  }

  private play (name: CueName, options: PlayOptions): void {
    if (this.stage && this.out) this.bank.play(this.stage.context, this.out, name, options)
  }

  private magic (
    type: 'chant' | 'bolt' | 'boltBurst' | 'barrier' | 'absorb' | 'barrierEnd' | 'fizzle', spell: SpellId, vary: number
  ): void {
    const synth = this.synth!
    if (type === 'chant') {
      const base = { bolt: 294, barrier: 196, heal: 262 }[spell]
      for (const [i, ratio] of [1, 1.5, 2.01].entries()) synth.swell(0.08, SPELLS[spell].castTime + 0.1, base * ratio * 0.86, base * ratio, i * 0.03)
    } else if (type === 'bolt') {
      synth.tone(0.3, 0.3, 880 * vary, 294, 'triangle')
      synth.hiss(0.35, 0.3, 700, 3200, 1.6)
      this.play('whoosh', { gain: 0.4, rate: 1.3 })
    } else if (type === 'boltBurst') {
      for (const partial of [392, 622, 1046]) synth.tone(0.13, 0.4, partial * vary, partial * vary * 0.88, 'sine')
      synth.tone(0.4, 0.2, 170, 55, 'triangle')
      synth.hiss(0.4, 0.2, 2600, 500, 0.9)
    } else if (type === 'barrier') {
      for (const [i, partial] of [196, 294, 440, 660].entries()) synth.tone(0.13, 1.5, partial, partial * 1.004, 'sine', i * 0.04)
      synth.hiss(0.2, 0.7, 900, 3600, 1.8)
    } else if (type === 'absorb') synth.pluck(0.26, 0.8, 660 * vary)
    else if (type === 'barrierEnd') synth.tone(0.14, 0.7, 440, 196, 'sine')
    else {
      synth.tone(0.18, 0.28, 233, 110, 'triangle')
      synth.hiss(0.16, 0.22, 800, 300, 1.2)
    }
  }

  /** 法の祭壇は澄んだ和音、混沌の祭壇は濁ってうねる音で応える */
  private prayer (altar: AltarId): void {
    const synth = this.synth!
    if (altar === 'law') {
      for (const [i, note] of [294, 440, 587, 880].entries()) synth.pluck(0.17, 2.8, note, i * 0.14)
      return
    }
    for (const [i, note] of [73, 78, 110, 156].entries()) synth.swell(0.24, 1.9, note, note * 1.12, i * 0.09)
    this.play('wraithDie', { gain: 0.35, rate: 0.6 })
    synth.hiss(0.25, 1.7, 300, 1300, 1.4)
  }

  /** 敵の種類ごとの声 */
  private voice (type: 'growl' | 'lunge' | 'foeDeath', kind: EnemyKind): void {
    if (kind === 'marauder') {
      if (type === 'foeDeath') this.play('manDie', { gain: 0.6 })
      else this.play(type === 'lunge' ? 'manLunge' : 'manHurt', { gain: type === 'lunge' ? 0.42 : 0.3, rate: type === 'lunge' ? 1 : 0.85 })
    } else if (kind === 'wraith') this.play(type === 'foeDeath' ? 'wraithDie' : 'wraithCall', { gain: type === 'foeDeath' ? 0.6 : 0.42 })
    else if (kind === 'beast') this.play(type === 'foeDeath' ? 'beastDie' : 'beastGrowl', { gain: type === 'foeDeath' ? 1.2 : 0.8 })
    else if (type === 'foeDeath') this.play('houndDie', { gain: 0.5 })
    else this.play(type === 'lunge' ? 'houndLunge' : 'houndGrowl', { gain: type === 'lunge' ? 0.65 : 0.32 })
  }

  dispose (): void {
    this.music?.dispose()
    this.stage?.dispose()
    this.stage = this.synth = this.ambience = this.music = null
  }
}
