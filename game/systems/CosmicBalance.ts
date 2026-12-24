import { BALANCE } from '../../data/balance'
import { clamp } from '../core/math'

export type Leaning = 'law' | 'even' | 'chaos'

/** この土地の、法と混沌の均衡。負が法、正が混沌 */
export class CosmicBalance {
  value = 0

  shift (amount: number): void {
    this.value = clamp(this.value + amount, -BALANCE.limit, BALANCE.limit)
  }

  get leaning (): Leaning {
    if (this.value <= -BALANCE.tilted) return 'law'
    return this.value >= BALANCE.tilted ? 'chaos' : 'even'
  }

  /** 均衡の条件を満たしているか。条件がなければ、いつでも満たす */
  allows ({ from = -Infinity, to = Infinity }: { from?: number, to?: number } = {}): boolean {
    return this.value >= from && this.value <= to
  }
}
