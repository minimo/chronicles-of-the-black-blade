import { clamp } from '../core/math'
import type { Vec3 } from '../types'
import type { CombatEvent } from './combatEvents'

const HEARING_DISTANCE = 26

/** 戦闘の効果音を Web Audio API で合成する。外部の音声ファイルは使わない */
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
    const level = clamp(1 - distance / HEARING_DISTANCE, 0, 1) ** 1.5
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
        this.growl(level * 0.34, 0.6, 74 * vary)
        break
      case 'lunge':
        this.growl(level * 0.55, 0.22, 150 * vary)
        break
      case 'houndDeath':
        this.tone(level * 0.3, 0.42, 620 * vary, 210, 'triangle')
        break
      case 'death':
        this.tone(level * 0.7, 1.6, 92, 34, 'sine')
        break
    }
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
