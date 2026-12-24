import { AUDIO } from '../../data/audio'
import table from '../../data/soundBank.json'
import type { SoundStage } from './SoundStage'

export type TrackName = keyof typeof table.music

/** 切り替えのあと、止めてよいとみなす音量 */
const SILENT = 0.002

/** 1曲。長いため展開せずに流し、終わりの重なりで2つ目の再生へ引き継いで、切れ目なく繰り返す */
class Track {
  readonly output: GainNode
  private readonly decks: { element: HTMLAudioElement, gain: GainNode }[]
  private active = 0
  private playing = false
  private readonly seconds: number
  private readonly overlap: number

  constructor (private readonly stage: SoundStage, root: string, name: TrackName, out: AudioNode) {
    const { context } = stage
    this.seconds = table.music[name].seconds
    this.overlap = table.music[name].overlap
    this.output = context.createGain()
    this.output.gain.value = 0
    this.output.connect(out)
    this.decks = [0, 1].map(() => {
      const element = new Audio(`${root}sounds/${name}.mp3`)
      element.preload = 'none'
      const gain = context.createGain()
      gain.gain.value = 0
      context.createMediaElementSource(element).connect(gain).connect(this.output)
      return { element, gain }
    })
  }

  fadeTo (value: number, seconds: number): void {
    if (value > 0 && !this.playing) {
      this.playing = true
      this.start(this.active)
      this.decks[this.active]!.gain.gain.value = 1
    }
    this.stage.approach(this.output.gain, value, seconds)
  }

  update (): void {
    if (!this.playing) return
    const { element, gain } = this.decks[this.active]!
    if (element.currentTime >= this.seconds) {
      // 終わりには頭と同じ内容が続いているため、同じ所から始めて入れ替える
      const next = 1 - this.active
      this.start(next)
      this.stage.approach(this.decks[next]!.gain.gain, 1, this.overlap / 3)
      this.stage.approach(gain.gain, 0, this.overlap / 3)
      this.active = next
    }
  }

  /** 音が消えてから止める。曲の頭に戻し、次は最初から聞かせる */
  stopIfSilent (): void {
    if (!this.playing || this.output.gain.value > SILENT) return
    this.playing = false
    for (const { element, gain } of this.decks) {
      element.pause()
      element.currentTime = 0
      gain.gain.cancelScheduledValues(0)
      gain.gain.value = 0
    }
  }

  dispose (): void {
    for (const { element } of this.decks) {
      element.pause()
      element.removeAttribute('src')
    }
  }

  private start (deck: number): void {
    const { element } = this.decks[deck]!
    element.currentTime = 0
    // 画面を閉じる途中などで再生が取り消されることがある。曲が鳴らないだけで、遊びには影響しない
    element.play().catch(() => {})
  }
}

/** 場面に合わせて曲を替える。旅の曲は時々休ませ、風の音だけの時間を作る */
export class Music {
  private readonly tracks: Record<TrackName, Track>
  private readonly filter: BiquadFilterNode
  private current: TrackName | null = null
  private wandering = 0

  constructor (private readonly stage: SoundStage, root: string) {
    this.filter = stage.context.createBiquadFilter()
    this.filter.type = 'lowpass'
    this.filter.Q.value = 0.5
    this.filter.frequency.value = AUDIO.music.battle.closed
    this.filter.connect(stage.music)
    this.tracks = {
      wander: new Track(stage, root, 'wander', stage.music),
      depths: new Track(stage, root, 'depths', stage.music),
      battle: new Track(stage, root, 'battle', this.filter)
    }
  }

  /** openness は、戦いの曲をどこまで開いて聞かせるか (Hz) */
  update (dt: number, scene: TrackName | null, openness: number): void {
    const { gain, enter, leave, wander } = AUDIO.music
    this.wandering = scene === 'wander' ? (this.wandering + dt) % (wander.play + wander.rest) : 0
    const track = scene === 'wander' && this.wandering > wander.play ? null : scene
    if (track !== this.current) {
      if (this.current) this.tracks[this.current].fadeTo(0, leave)
      if (track) this.tracks[track].fadeTo(gain[track], enter[track])
      this.current = track
    }
    this.stage.approach(this.filter.frequency, this.stage.audible(openness), 1.5)
    for (const [name, item] of Object.entries(this.tracks) as [TrackName, Track][]) {
      item.update()
      if (name !== track) item.stopIfSilent()
    }
  }

  dispose (): void {
    Object.values(this.tracks).forEach((track) => track.dispose())
  }
}
