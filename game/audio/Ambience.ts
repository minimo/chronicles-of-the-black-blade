import { AUDIO } from '../../data/audio'
import { ROOM } from '../../data/dwellings'
import { clamp, smoothstep, valueNoise } from '../core/math'
import type { Vec3 } from '../types'
import type { SoundBank } from './SoundBank'
import type { SoundStage } from './SoundStage'

/** 燃えている火。gain は火の大きさに合わせた音の大きさ */
export interface FireSound {
  position: Vec3
  gain: number
}

export interface Surroundings {
  /** 風の強さに使う、足元の高さ (m) と、林の中か (0 から 1) */
  height: number
  woods: number
  /** 屋内にいるか (0 から 1) */
  indoors: number
  fires: readonly FireSound[]
}

interface FireVoice {
  gain: GainNode
  panner: StereoPannerNode
  fire: FireSound | null
}

/** 風と火の、鳴り続ける音。風は時間と場所で強さを変え、火は近いものだけを鳴らす */
export class Ambience {
  private readonly wind: GainNode
  private readonly whistle: GainNode
  private readonly voices: FireVoice[]
  private time = Math.random() * 1000

  constructor (private readonly stage: SoundStage, bank: SoundBank) {
    const { context, ambience } = stage
    const silent = () => {
      const gain = context.createGain()
      gain.gain.value = 0
      return gain
    }
    this.wind = silent()
    this.whistle = silent()
    this.wind.connect(ambience)
    this.whistle.connect(ambience)
    bank.loop(context, this.wind, 'wind')
    bank.loop(context, this.whistle, 'whistle', 0.8)
    this.voices = Array.from({ length: AUDIO.fire.voices }, (_, i) => {
      const gain = silent()
      const panner = context.createStereoPanner()
      gain.connect(panner).connect(ambience)
      // 同じ音源でも、速さと始まりを変えれば別の火に聞こえる
      bank.loop(context, gain, 'fire', 0.93 + i * 0.07)
      return { gain, panner, fire: null }
    })
  }

  update (dt: number, { height, woods, indoors, fires }: Surroundings): void {
    this.time += dt
    const { stage } = this
    const { wind, whistle } = AUDIO
    const gust = valueNoise(this.time / wind.gustPeriod, 3) * 0.7 + valueNoise(this.time / (wind.gustPeriod * 0.23), 9) * 0.3
    const shelter = 1 - indoors * (1 - ROOM.wind)
    const strength = shelter * (wind.base + clamp(height * wind.height, 0, wind.maxHeight)) * (1 - woods * (1 - wind.woods)) * (1 - wind.gust + wind.gust * 2 * gust)
    stage.approach(this.wind.gain, strength)
    stage.approach(this.whistle.gain, shelter * whistle.gain * smoothstep(0.45, 0.8, gust) * clamp((height - whistle.from) * whistle.high * 8, 0.25, 1))
    this.updateFires(fires)
  }

  private updateFires (fires: readonly FireSound[]): void {
    const { stage, voices } = this
    const loudness = (fire: FireSound) => stage.loudnessAt(fire.position, AUDIO.fire.range) * fire.gain
    const near = fires.filter((fire) => loudness(fire) > 0.002).sort((a, b) => loudness(b) - loudness(a)).slice(0, voices.length)
    // 離れた火の声は、消えてから次の火に使い回す
    for (const voice of voices) {
      if (voice.fire && !near.includes(voice.fire) && voice.gain.gain.value < 0.004) voice.fire = null
    }
    for (const fire of near) {
      if (voices.some((voice) => voice.fire === fire)) continue
      const free = voices.find((voice) => !voice.fire)
      if (free) {
        free.fire = fire
        free.panner.pan.value = stage.panAt(fire.position)
      }
    }
    for (const { gain, panner, fire } of voices) {
      stage.approach(gain.gain, fire && near.includes(fire) ? loudness(fire) : 0)
      if (fire) stage.approach(panner.pan, stage.panAt(fire.position), 0.12)
    }
  }
}
