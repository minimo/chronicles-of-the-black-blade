import { AUDIO, type CueName, type Layer, type Note } from '../../data/audio'
import table from '../../data/soundBank.json'
import { clamp } from '../core/math'

export type LoopName = keyof typeof table.loops

export interface PlayOptions {
  gain?: number
  /** 再生の速さ。高さも一緒に変わる */
  rate?: number
  delay?: number
  /** 高さを毎回変えずに鳴らす。旋律に使う */
  steady?: boolean
}

/** 高さを毎回わずかに変える幅。同じ音の繰り返しに聞こえるのを防ぐ */
const VARIATION = 0.07
/** 音源のサンプリング周波数。再生するときに、出力の周波数へ変換される */
const RATE = 44100

/** 1本にまとめた短い音と、繰り返す環境音。位置は tools/assets/build_sounds.py が書き出す */
export class SoundBank {
  private readonly last = new Map<CueName, number>()

  private constructor (private readonly bank: AudioBuffer, private readonly loops: Record<LoopName, AudioBuffer>) {}

  /** 音の再生が許可される前でも読めるよう、出力につながない文脈で展開する */
  static async load (root: string, track: <T>(task: Promise<T>) => Promise<T>): Promise<SoundBank> {
    const decoder = new OfflineAudioContext(1, 1, RATE)
    const read = (file: string) => track(fetch(`${root}sounds/${file}`).then(async (response) => {
      if (!response.ok) throw new Error(`音を読み込めませんでした: ${file}`)
      return decoder.decodeAudioData(await response.arrayBuffer())
    }))
    const names = Object.keys(table.loops) as LoopName[]
    const [bank, ...loops] = await Promise.all([read('bank.flac'), ...names.map((name) => read(`${name}.mp3`))])
    return new SoundBank(bank, Object.fromEntries(names.map((name, i) => [name, loops[i]!])) as Record<LoopName, AudioBuffer>)
  }

  /** 用意した音の中から、直前とは違うものを選んで鳴らす */
  play (context: AudioContext, out: AudioNode, name: CueName, { gain = 1, rate = 1, delay = 0, steady = false }: PlayOptions = {}): void {
    const variants = table.cues[name]
    const [start, duration] = variants[this.choose(name, variants.length)] as [number, number]
    const source = context.createBufferSource()
    source.buffer = this.bank
    source.playbackRate.value = rate * (steady ? 1 : 1 + (Math.random() * 2 - 1) * VARIATION)
    const volume = context.createGain()
    volume.gain.value = gain
    source.connect(volume).connect(out)
    source.start(context.currentTime + delay, start, duration)
  }

  /** 音を重ねて鳴らす */
  layer (context: AudioContext, out: AudioNode, layers: readonly (Layer | Note)[]): void {
    for (const layer of layers) {
      if ('note' in layer) this.play(context, out, 'string', { ...layer, rate: layer.note / AUDIO.string, steady: true })
      else this.play(context, out, layer.cue, layer)
    }
  }

  /** 音が seconds で鳴り終わる速さ。高さが崩れない範囲に収める */
  rateFor (name: CueName, seconds: number): number {
    return clamp(table.cues[name][0]![1]! / seconds, 0.6, 1.8)
  }

  /** 継ぎ目なく繰り返す音源を作る。始める位置は毎回変える */
  loop (context: AudioContext, out: AudioNode, name: LoopName, rate = 1): AudioBufferSourceNode {
    const { start, end } = table.loops[name]
    const source = context.createBufferSource()
    source.buffer = this.loops[name]
    source.loop = true
    source.loopStart = start
    source.loopEnd = end
    source.playbackRate.value = rate
    source.connect(out)
    source.start(0, start + Math.random() * (end - start))
    return source
  }

  private choose (name: CueName, count: number): number {
    const previous = this.last.get(name) ?? -1
    const index = count > 1 && previous >= 0
      ? (previous + 1 + Math.floor(Math.random() * (count - 1))) % count
      : Math.floor(Math.random() * count)
    this.last.set(name, index)
    return index
  }
}
