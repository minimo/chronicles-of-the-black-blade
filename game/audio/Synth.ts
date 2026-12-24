/**
 * 弦、魔術、低い唸りなど、録音では用意しにくい音を波形から作る。
 * out に出口を入れてから鳴らす。音の大きさは、その出口が距離に合わせて調整する。
 */
export class Synth {
  out: AudioNode
  private readonly noise: AudioBuffer

  constructor (private readonly context: AudioContext) {
    this.out = context.destination
    this.noise = context.createBuffer(1, context.sampleRate, context.sampleRate)
    const data = this.noise.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
  }

  tone (level: number, duration: number, from: number, to: number, type: OscillatorType, delay = 0): void {
    const { gain, start, stop } = this.envelope(level, duration, delay)
    this.oscillate(gain, start, stop, from, to, type)
  }

  /** 終わりへ向けて大きくなる音 */
  swell (level: number, duration: number, from: number, to: number, delay = 0): void {
    const { context } = this
    const start = context.currentTime + delay
    const stop = start + duration
    const gain = context.createGain()
    gain.gain.setValueAtTime(0.0001, start)
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, level), start + duration * 0.85)
    gain.gain.exponentialRampToValueAtTime(0.0001, stop)
    gain.connect(this.out)
    this.oscillate(gain, start, stop, from, to, 'sine')
  }

  /** 帯域を動かしたノイズ。風切り音や擦れる音に使う */
  hiss (level: number, duration: number, from: number, to: number, q: number, delay = 0): void {
    const { gain, start, stop } = this.envelope(level, duration, delay)
    const source = this.context.createBufferSource()
    source.buffer = this.noise
    const filter = this.context.createBiquadFilter()
    filter.type = 'bandpass'
    filter.Q.value = q
    filter.frequency.setValueAtTime(from, start)
    filter.frequency.exponentialRampToValueAtTime(to, stop)
    source.connect(filter).connect(gain)
    source.start(start, Math.random() * 0.5)
    source.stop(stop)
  }

  /** 弾いた低い弦。金属の鳴り物に聞こえないよう、倍音は整数倍だけにし、高いものほど早く消す */
  pluck (level: number, duration: number, note: number, delay = 0): void {
    for (const [ratio, share] of [[1, 1], [2, 0.5], [3, 0.24], [4, 0.1]] as const) {
      this.tone(level * share, duration / ratio, note * ratio, note * ratio * 0.998, 'sine', delay)
    }
  }

  private oscillate (out: AudioNode, start: number, stop: number, from: number, to: number, type: OscillatorType): void {
    const oscillator = this.context.createOscillator()
    oscillator.type = type
    oscillator.frequency.setValueAtTime(from, start)
    oscillator.frequency.exponentialRampToValueAtTime(to, stop)
    oscillator.connect(out)
    oscillator.start(start)
    oscillator.stop(stop)
  }

  private envelope (level: number, duration: number, delay: number): { gain: GainNode, start: number, stop: number } {
    const { context } = this
    const start = context.currentTime + delay
    const stop = start + duration
    const gain = context.createGain()
    gain.gain.setValueAtTime(0.0001, start)
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, level), start + Math.min(0.012, duration * 0.2))
    gain.gain.exponentialRampToValueAtTime(0.0001, stop)
    gain.connect(this.out)
    return { gain, start, stop }
  }
}
