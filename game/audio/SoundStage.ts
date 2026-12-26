import { AUDIO } from '../../data/audio'
import { clamp, lerp } from '../core/math'
import type { Vec3 } from '../types'

export interface Volumes {
  /** すべて 0 から 1。volume は全体に掛かる */
  volume: number
  music: number
  effects: number
}

/** 音の出口。種類ごとの音量、聞く位置からの距離と左右、場所の残響を受け持つ */
export class SoundStage {
  readonly context = new AudioContext()
  readonly effects: GainNode
  readonly ambience: GainNode
  readonly music: GainNode
  private readonly master: GainNode
  private readonly echo: GainNode
  /** 鳴り終わる時刻。同時に鳴っている数を数えるために使う */
  private endings: number[] = []
  private listener: Vec3 = { x: 0, y: 0, z: 0 }
  private yaw = 0

  constructor () {
    const { context } = this
    const [effects, ambience, music, master, echo] = Array.from({ length: 5 }, () => context.createGain()) as
      [GainNode, GainNode, GainNode, GainNode, GainNode]
    this.effects = effects
    this.ambience = ambience
    this.music = music
    this.master = master
    this.echo = echo
    echo.gain.value = 0
    const room = context.createConvolver()
    room.buffer = this.createRoom()
    effects.connect(echo).connect(room).connect(master)
    for (const bus of [effects, ambience, music]) bus.connect(master)
    // 音が重なっても割れないように抑える。効き始めを少し遅らせ、打撃の鋭い頭は通す
    const limiter = context.createDynamicsCompressor()
    limiter.threshold.value = -14
    limiter.ratio.value = 5
    limiter.attack.value = 0.012
    limiter.release.value = 0.2
    master.connect(limiter).connect(context.destination)
  }

  /** quiet は、ポーズ中などに環境音と音楽を抑える割合 */
  setVolumes ({ volume, music, effects }: Volumes, quiet: number): void {
    this.approach(this.master.gain, volume)
    this.approach(this.music.gain, music * quiet)
    this.approach(this.effects.gain, effects)
    this.approach(this.ambience.gain, effects * quiet)
  }

  setListener (position: Vec3, yaw: number): void {
    this.listener = position
    this.yaw = yaw
  }

  /** 石に囲まれた場所ほど響かせる */
  setEcho (amount: number): void {
    this.approach(this.echo.gain, amount)
  }

  distanceTo ({ x, z }: Vec3): number {
    return Math.hypot(x - this.listener.x, z - this.listener.z)
  }

  /** 届く距離の中での聞こえ方。0 なら聞こえない */
  loudnessAt (position: Vec3, range: number): number {
    return clamp(1 - this.distanceTo(position) / range, 0, 1) ** 1.5
  }

  /** 画面の左右のどちらから聞こえるか。-1 が左、1 が右 */
  panAt (position: Vec3): number {
    const dx = position.x - this.listener.x
    const dz = position.z - this.listener.z
    const distance = Math.hypot(dx, dz)
    if (distance < 0.01) return 0
    const side = (-Math.cos(this.yaw) * dx + Math.sin(this.yaw) * dz) / distance
    return side * Math.min(1, distance / AUDIO.pan.near) * AUDIO.pan.width
  }

  /** その位置から聞こえる出口を作る。聞こえない距離か、鳴らしすぎなら null */
  outletAt (position: Vec3, range: number, seconds: number, limit: number = AUDIO.voices.limit): AudioNode | null {
    const loudness = this.loudnessAt(position, range)
    if (loudness <= 0.001 || this.count() >= limit) return null
    this.endings.push(this.context.currentTime + seconds)
    const { context } = this
    const gain = context.createGain()
    gain.gain.value = loudness
    const panner = context.createStereoPanner()
    panner.pan.value = this.panAt(position)
    const filter = context.createBiquadFilter()
    filter.type = 'lowpass'
    filter.Q.value = 0.3
    filter.frequency.value = this.audible(lerp(AUDIO.muffle.far, AUDIO.muffle.open, loudness))
    gain.connect(filter).connect(panner).connect(this.effects)
    return gain
  }

  /** 値を滑らかに近づける */
  approach (parameter: AudioParam, value: number, seconds: number = AUDIO.smoothing): void {
    parameter.setTargetAtTime(value, this.context.currentTime, seconds / 3)
  }

  /** 出力で扱える高さに収める。通話用のヘッドセットでは、上限が 12000 Hz ほどまで下がる */
  audible (frequency: number): number {
    return Math.min(frequency, this.context.sampleRate / 2 - 1)
  }

  dispose (): void {
    void this.context.close()
  }

  private count (): number {
    const now = this.context.currentTime
    this.endings = this.endings.filter((time) => time > now)
    return this.endings.length
  }

  /** 石の部屋の響き。初めに壁からの返りが来て、次第に消える */
  private createRoom (): AudioBuffer {
    const { context } = this
    const { seconds } = AUDIO.echo
    const length = Math.floor(context.sampleRate * seconds)
    const buffer = context.createBuffer(2, length, context.sampleRate)
    for (let channel = 0; channel < 2; channel++) {
      const data = buffer.getChannelData(channel)
      let smooth = 0
      for (let i = 0; i < length; i++) {
        const t = i / length
        // 高い音ほど先に消える
        smooth = lerp(Math.random() * 2 - 1, smooth, 0.25 + t * 0.6)
        data[i] = smooth * Math.exp(-t * 6) * Math.min(1, i / (context.sampleRate * 0.012))
      }
    }
    return buffer
  }
}
