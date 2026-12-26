import { expect, it } from 'vitest'
import { Duelist, type Matchup, type Outcome } from './duelist'

/** 表の1行。平均はすべての戦いから、時間は勝った戦いから求める */
export interface DuelRow {
  name: string
  trials: number
  /** 勝った割合 (0 から 1) */
  won: number
  /** 倒すまでの時間の中央値 (秒)。一度も勝てなければ null */
  seconds: number | null
  /** 残り体力の平均。負けは 0 と数える */
  health: number
  potions: number
  wounds: number
  /** 弾こうとした攻撃のうち、弾けた割合。狙わない操作役では null */
  deflected: number | null
}

declare module 'vitest' {
  interface TaskMeta {
    duel?: DuelRow
  }
}

function summarize (name: string, outcomes: readonly Outcome[]): DuelRow {
  const total = (pick: (outcome: Outcome) => number) => outcomes.reduce((sum, outcome) => sum + pick(outcome), 0)
  const times = outcomes.filter(({ won }) => won).map(({ seconds }) => seconds).sort((a, b) => a - b)
  const parries = total((outcome) => outcome.parries)
  return {
    name, trials: outcomes.length,
    won: times.length / outcomes.length,
    seconds: times[Math.floor(times.length / 2)] ?? null,
    health: total(({ won, health }) => won ? health : 0) / outcomes.length,
    potions: total((outcome) => outcome.potions) / outcomes.length,
    wounds: total((outcome) => outcome.wounds) / outcomes.length,
    deflected: parries > 0 ? total((outcome) => outcome.deflections) / parries : null
  }
}

/** 同じ条件で trials 回戦わせ、表の1行にする。良し悪しは決めず、値だけを残す */
export function measure (name: string, trials: number, matchup: Matchup): void {
  it(name, async ({ task }) => {
    const duelist = await Duelist.create(matchup)
    try {
      task.meta.duel = summarize(name, Array.from({ length: trials }, () => duelist.fight()))
      expect(task.meta.duel.trials).toBe(trials)
    } finally {
      duelist.dispose()
    }
  })
}
