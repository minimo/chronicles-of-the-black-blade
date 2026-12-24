import type { GameAction } from '../types'
import type { InputSource } from './InputSource'

/** 複数の入力機器を1つにまとめる。切り替えの操作なしに、どの機器からでも動かせる */
export class CombinedInput implements InputSource {
  constructor (private readonly sources: readonly InputSource[]) {}

  /** 足し合わせると最大を超えるため、最も大きく入力している機器を使う */
  getMove (): { x: number, y: number } {
    return this.sources
      .map((source) => source.getMove())
      .reduce((best, move) => (Math.hypot(move.x, move.y) > Math.hypot(best.x, best.y) ? move : best))
  }

  isHeld (action: GameAction): boolean {
    return this.sources.some((source) => source.isHeld(action))
  }

  consumeLook (): { x: number, y: number } {
    const total = { x: 0, y: 0 }
    for (const source of this.sources) {
      const look = source.consumeLook()
      total.x += look.x
      total.y += look.y
    }
    return total
  }

  consumeZoom (): number {
    return this.sources.reduce((total, source) => total + source.consumeZoom(), 0)
  }

  onPressed (handler: (action: GameAction) => void): () => void {
    const removers = this.sources.map((source) => source.onPressed(handler))
    return () => removers.forEach((remove) => remove())
  }

  setEnabled (enabled: boolean): void {
    this.sources.forEach((source) => source.setEnabled(enabled))
  }

  dispose (): void {
    this.sources.forEach((source) => source.dispose())
  }
}
