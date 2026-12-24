import type { AltarId } from '../../data/balance'
import { SPELLS, type SpellId } from '../../data/magic'
import type { EnemyKind } from '../../data/world'
import { clamp } from '../core/math'
import type { Vec3 } from '../types'
import type { CombatEvent } from './combatEvents'

const HEARING_DISTANCE = 26
/** 咆哮と地響きは遠くまで届く */
const FAR_HEARING_DISTANCE = 90

/** 戦闘、魔術、探索の効果音を Web Audio API で合成する。外部の音声ファイルは使わない */
export class SoundSystem {
  private context: AudioContext | null = null
  private master: GainNode | null = null
  private noise: AudioBuffer | null = null
  private listener: Vec3 = { x: 0, y: 0, z: 0 }
  private volume = 0.7

  /** ブラウザの制限により、ユーザー操作の中で呼ぶ */
  unlock (): void {
    if (!this.context) {
      const context = new AudioContext()
      const compressor = context.createDynamicsCompressor()
      this.master = context.createGain()
      this.master.connect(compressor).connect(context.destination)
      this.noise = context.createBuffer(1, context.sampleRate, context.sampleRate)
      const data = this.noise.getChannelData(0)
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
      this.context = context
      this.setVolume(this.volume)
    }
    void this.context.resume()
  }

  setVolume (volume: number): void {
    this.volume = volume
    if (this.context && this.master) this.master.gain.setTargetAtTime(volume, this.context.currentTime, 0.02)
  }

  setListener (position: Vec3): void {
    this.listener = position
  }

  handle (event: CombatEvent): void {
    const distance = Math.hypot(event.position.x - this.listener.x, event.position.z - this.listener.z)
    const isLoud = event.type === 'roar' || event.type === 'stomp'
    const level = clamp(1 - distance / (isLoud ? FAR_HEARING_DISTANCE : HEARING_DISTANCE), 0, 1) ** 1.5
    if (!this.context || level === 0) return
    const vary = 0.92 + Math.random() * 0.16
    switch (event.type) {
      case 'swing':
        this.hiss(level * (event.heavy ? 0.5 : 0.32), event.heavy ? 0.32 : 0.2, 700 * vary, event.heavy ? 1700 : 2600, 1.4)
        break
      case 'hit':
        this.tone(level * (event.heavy ? 0.9 : 0.6), event.heavy ? 0.24 : 0.15, 150 * vary, 48, 'triangle')
        this.hiss(level * 0.6, 0.09, 2600 * vary, 500, 0.8)
        this.hiss(level * 0.35, event.heavy ? 0.22 : 0.13, 500, 180, 1)
        break
      case 'guard':
        this.tone(level * 0.55, 0.13, 210 * vary, 90, 'triangle')
        for (const partial of [820, 1370, 2210]) this.tone(level * 0.11, 0.3, partial * vary, partial * vary * 0.98, 'sine')
        this.hiss(level * 0.4, 0.07, 1800, 700, 0.8)
        break
      case 'deflect':
        // 刃が盾を滑り、澄んだ響きが長く残る
        this.tone(level * 0.6, 0.1, 320 * vary, 130, 'triangle')
        this.hiss(level * 0.5, 0.12, 3600, 6200, 1.2)
        for (const [i, partial] of [1240, 1985, 3130, 4420].entries()) {
          this.tone(level * (0.2 - i * 0.035), 0.95 - i * 0.15, partial * vary, partial * vary * 0.995, 'sine')
        }
        break
      case 'guardBreak':
        this.tone(level * 0.8, 0.34, 170, 45, 'triangle')
        this.hiss(level * 0.7, 0.3, 2200, 300, 0.7)
        break
      case 'hurt':
        this.tone(level * 0.8, 0.2, 120 * vary, 42, 'sine')
        this.hiss(level * 0.45, 0.12, 900, 250, 0.8)
        break
      case 'dodge':
        this.hiss(level * 0.22, 0.34, 420, 260, 0.7)
        break
      case 'draw':
        this.hiss(level * 0.2, 0.22, 2600, 5200, 5)
        this.tone(level * 0.05, 0.35, 2700, 2650, 'sine')
        break
      case 'sheathe':
        this.hiss(level * 0.17, 0.2, 4200, 1800, 5, 0.18)
        this.tone(level * 0.18, 0.06, 260, 140, 'triangle', 0.36)
        break
      case 'heal':
        for (const [i, note] of [392, 523, 659].entries()) this.tone(level * 0.1, 0.4, note, note, 'sine', i * 0.07)
        break
      case 'growl':
      case 'lunge':
      case 'foeDeath':
        this.voice(event.type, event.kind, level, vary)
        break
      case 'gather':
        // 放つ瞬間へ向けて高まる、鐘の倍音
        for (const [i, partial] of [311, 466, 740].entries()) {
          this.swell(level * 0.09, event.seconds + 0.12, partial * 0.72 * vary, partial * vary, i * 0.05)
        }
        break
      case 'orb':
        this.tone(level * 0.2, 0.5, 740 * vary, 311, 'sine')
        this.hiss(level * 0.25, 0.4, 900, 2400, 2.2)
        break
      case 'orbBurst':
        for (const partial of [523, 831, 1244]) this.tone(level * 0.12, 0.45, partial * vary, partial * vary * 0.9, 'sine')
        this.hiss(level * 0.35, 0.22, 3000, 700, 0.9)
        break
      case 'shock':
        this.tone(level * 0.6, 0.6, 180, 46, 'sine')
        for (const partial of [233, 370, 587]) this.tone(level * 0.14, 1.1, partial, partial * 0.97, 'sine')
        this.hiss(level * 0.5, 0.45, 500, 2600, 0.8)
        break
      case 'roar':
        this.growl(level * 1.1, 1.35, 62 * vary)
        this.growl(level * 0.7, 1.2, 97 * vary)
        this.hiss(level * 0.5, 1.25, 420, 210, 0.6)
        // 体に埋まった鐘の破片が、声に共鳴する
        for (const partial of [147, 220, 349]) this.tone(level * 0.12, 1.9, partial, partial * 0.985, 'sine', 0.12)
        break
      case 'stomp':
        this.tone(level * (event.heavy ? 1 : 0.6), event.heavy ? 0.5 : 0.24, 78 * vary, 30, 'sine')
        this.hiss(level * (event.heavy ? 0.5 : 0.25), event.heavy ? 0.4 : 0.18, 260, 110, 0.7)
        break
      case 'death':
        this.tone(level * 0.7, 1.6, 92, 34, 'sine')
        break
      case 'chant':
      case 'bolt':
      case 'boltBurst':
      case 'barrier':
      case 'absorb':
      case 'barrierEnd':
      case 'fizzle':
        this.magic(event.type, event.type === 'chant' ? event.spell : 'bolt', level, vary)
        break
      case 'soul':
        // 刃が泣き、響きを飲み込む
        this.swell(level * 0.16, 0.8, 880 * vary, 294)
        this.swell(level * 0.12, 0.9, 932 * vary, 311, 0.05)
        this.tone(level * 0.4, 0.5, 98, 55, 'sine', 0.5)
        break
      case 'pray':
        this.prayer(event.altar, level)
        break
      case 'boonEnd':
        this.bell(level * 0.12, 0.9, 440)
        this.bell(level * 0.1, 1.2, 330, 0.18)
        break
      case 'rest':
        // 祠の、欠けた小さな鐘
        this.bell(level * 0.24, 2.4, 523)
        this.bell(level * 0.13, 2, 392, 0.5)
        break
      case 'openChest':
        // 錠が外れ、蝶番がきしむ
        this.tone(level * 0.3, 0.06, 420, 180, 'square', 0.02)
        this.growl(level * 0.28, 0.6, 96 * vary)
        this.hiss(level * 0.2, 0.5, 700, 1500, 3, 0.05)
        this.tone(level * 0.4, 0.16, 110, 62, 'triangle', 0.55)
        break
      case 'read':
        this.hiss(level * 0.14, 0.5, 1500, 700, 1.2)
        this.bell(level * 0.1, 1.8, 233, 0.12)
        break
      case 'trade':
        this.coins(level * 0.8, 4)
        break
      case 'equip':
        this.hiss(level * 0.25, 0.16, 900, 420, 1)
        this.tone(level * 0.12, 0.2, 1180 * vary, 1120, 'sine', 0.08)
        this.hiss(level * 0.16, 0.12, 2400, 1100, 1.4, 0.14)
        break
      case 'gain':
        if (event.gold > 0) this.coins(level * 0.55, 3)
        if (Object.keys(event.items).length > 0) [523, 784].forEach((note, i) => this.bell(level * 0.13, 0.9, note, 0.16 + i * 0.1))
        break
      case 'quest': {
        const notes = { active: [294, 392], ready: [392, 523, 587], done: [392, 494, 587, 784] }[event.stage]
        notes.forEach((note, i) => this.bell(level * 0.15, 1.5, note, 0.1 + i * 0.16))
        break
      }
    }
  }

  private magic (
    type: 'chant' | 'bolt' | 'boltBurst' | 'barrier' | 'absorb' | 'barrierEnd' | 'fizzle', spell: SpellId, level: number, vary: number
  ): void {
    if (type === 'chant') {
      const base = { bolt: 294, barrier: 196, heal: 262 }[spell]
      for (const [i, ratio] of [1, 1.5, 2.01].entries()) this.swell(level * 0.08, SPELLS[spell].castTime + 0.1, base * ratio * 0.86, base * ratio, i * 0.03)
    } else if (type === 'bolt') {
      this.tone(level * 0.3, 0.3, 880 * vary, 294, 'triangle')
      this.hiss(level * 0.35, 0.3, 700, 3200, 1.6)
    } else if (type === 'boltBurst') {
      for (const partial of [392, 622, 1046]) this.tone(level * 0.13, 0.4, partial * vary, partial * vary * 0.88, 'sine')
      this.tone(level * 0.4, 0.2, 170, 55, 'triangle')
      this.hiss(level * 0.4, 0.2, 2600, 500, 0.9)
    } else if (type === 'barrier') {
      for (const [i, partial] of [196, 294, 440, 660].entries()) this.tone(level * 0.13, 1.5, partial, partial * 1.004, 'sine', i * 0.04)
      this.hiss(level * 0.2, 0.7, 900, 3600, 1.8)
    } else if (type === 'absorb') this.bell(level * 0.26, 0.8, 660 * vary)
    else if (type === 'barrierEnd') this.tone(level * 0.14, 0.7, 440, 196, 'sine')
    else {
      this.tone(level * 0.18, 0.28, 233, 110, 'triangle')
      this.hiss(level * 0.16, 0.22, 800, 300, 1.2)
    }
  }

  /** 法の祭壇は澄んだ和音、混沌の祭壇は濁ってうねる音で応える */
  private prayer (altar: AltarId, level: number): void {
    if (altar === 'law') {
      for (const [i, note] of [294, 440, 587, 880].entries()) this.bell(level * 0.17, 2.8, note, i * 0.14)
      return
    }
    for (const [i, note] of [73, 78, 110, 156].entries()) this.swell(level * 0.24, 1.9, note, note * 1.12, i * 0.09)
    this.growl(level * 0.3, 1.8, 55)
    this.hiss(level * 0.25, 1.7, 300, 1300, 1.4)
  }

  /** 小さな鐘。整数倍でない倍音を重ねる */
  private bell (level: number, duration: number, note: number, delay = 0): void {
    for (const [ratio, share] of [[1, 1], [2.02, 0.45], [2.76, 0.32], [5.4, 0.12]] as const) {
      this.tone(level * share, duration / Math.sqrt(ratio), note * ratio, note * ratio * 0.997, 'sine', delay)
    }
  }

  private coins (level: number, count: number): void {
    for (let i = 0; i < count; i++) {
      const pitch = 2300 + Math.random() * 1500
      this.tone(level * 0.12, 0.14, pitch, pitch * 0.98, 'sine', i * 0.055 + Math.random() * 0.02)
      this.tone(level * 0.06, 0.09, pitch * 1.52, pitch * 1.5, 'sine', i * 0.055)
    }
  }

  /** 敵の種類ごとの声 */
  private voice (type: 'growl' | 'lunge' | 'foeDeath', kind: EnemyKind, level: number, vary: number): void {
    if (kind === 'marauder') {
      // 言葉にならない、短い掛け声と呻き
      const isDeath = type === 'foeDeath'
      this.growl(level * 0.5, isDeath ? 0.7 : 0.3, (isDeath ? 118 : 165) * vary)
      this.hiss(level * 0.12, 0.25, 900, 500, 1.4)
    } else if (kind === 'wraith') {
      const [from, to] = type === 'foeDeath' ? [622, 156] : [277, 415]
      this.swell(level * 0.16, type === 'foeDeath' ? 1.5 : 1.2, from * vary, to * vary)
      this.swell(level * 0.1, 1.3, from * 1.19 * vary, to * 1.19 * vary, 0.08)
      this.hiss(level * 0.14, 1.1, 1200, 400, 1.6)
    } else if (kind === 'beast') {
      this.growl(level * 0.8, type === 'foeDeath' ? 2 : 0.9, (type === 'foeDeath' ? 58 : 48) * vary)
    } else if (type === 'growl') this.growl(level * 0.34, 0.6, 74 * vary)
    else if (type === 'lunge') this.growl(level * 0.55, 0.22, 150 * vary)
    else this.tone(level * 0.3, 0.42, 620 * vary, 210, 'triangle')
  }

  /** 終わりへ向けて大きくなる音 */
  private swell (level: number, duration: number, from: number, to: number, delay = 0): void {
    const context = this.context!
    const start = context.currentTime + delay
    const stop = start + duration
    const gain = context.createGain()
    gain.gain.setValueAtTime(0.0001, start)
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, level), start + duration * 0.85)
    gain.gain.exponentialRampToValueAtTime(0.0001, stop)
    gain.connect(this.master!)
    const oscillator = context.createOscillator()
    oscillator.frequency.setValueAtTime(from, start)
    oscillator.frequency.exponentialRampToValueAtTime(to, stop)
    oscillator.connect(gain)
    oscillator.start(start)
    oscillator.stop(stop)
  }

  private envelope (level: number, duration: number, delay: number): { gain: GainNode, start: number, stop: number } {
    const context = this.context!
    const start = context.currentTime + delay
    const stop = start + duration
    const gain = context.createGain()
    gain.gain.setValueAtTime(0.0001, start)
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, level), start + Math.min(0.012, duration * 0.2))
    gain.gain.exponentialRampToValueAtTime(0.0001, stop)
    gain.connect(this.master!)
    return { gain, start, stop }
  }

  private tone (level: number, duration: number, from: number, to: number, type: OscillatorType, delay = 0): void {
    const { gain, start, stop } = this.envelope(level, duration, delay)
    const oscillator = this.context!.createOscillator()
    oscillator.type = type
    oscillator.frequency.setValueAtTime(from, start)
    oscillator.frequency.exponentialRampToValueAtTime(to, stop)
    oscillator.connect(gain)
    oscillator.start(start)
    oscillator.stop(stop)
  }

  /** 帯域を動かしたノイズ。風切り音や擦れる音に使う */
  private hiss (level: number, duration: number, from: number, to: number, q: number, delay = 0): void {
    const { gain, start, stop } = this.envelope(level, duration, delay)
    const source = this.context!.createBufferSource()
    source.buffer = this.noise
    const filter = this.context!.createBiquadFilter()
    filter.type = 'bandpass'
    filter.Q.value = q
    filter.frequency.setValueAtTime(from, start)
    filter.frequency.exponentialRampToValueAtTime(to, stop)
    source.connect(filter).connect(gain)
    source.start(start, Math.random() * 0.5)
    source.stop(stop)
  }

  private growl (level: number, duration: number, pitch: number): void {
    const context = this.context!
    const { gain, start, stop } = this.envelope(level, duration, 0)
    const voice = context.createOscillator()
    voice.type = 'sawtooth'
    voice.frequency.setValueAtTime(pitch, start)
    voice.frequency.linearRampToValueAtTime(pitch * 0.82, stop)
    // 喉の震えを音量の細かい揺れで表す
    const rattle = context.createOscillator()
    rattle.frequency.value = 27
    const depth = context.createGain()
    depth.gain.value = 0.5
    const tremolo = context.createGain()
    tremolo.gain.value = 0.5
    rattle.connect(depth).connect(tremolo.gain)
    const filter = context.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = pitch * 7
    voice.connect(filter).connect(tremolo).connect(gain)
    for (const node of [voice, rattle]) {
      node.start(start)
      node.stop(stop)
    }
  }

  dispose (): void {
    void this.context?.close()
    this.context = null
  }
}
