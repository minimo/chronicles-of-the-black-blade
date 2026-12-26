import { defineConfig } from 'vitest/config'
import type { Reporter, TestModule } from 'vitest/node'
import type { DuelRow } from './tests/duel/measure'

const percent = (ratio: number) => `${Math.round(ratio * 100)}%`

function toLine ({ name, trials, won, seconds, health, potions, wounds, deflected }: DuelRow): string {
  const cells = [
    name, trials, percent(won), seconds === null ? '-' : `${Math.round(seconds)}秒`, Math.round(health),
    potions.toFixed(1), wounds.toFixed(1), deflected === null ? '-' : percent(deflected)
  ]
  return `| ${cells.join(' | ')} |`
}

/** 計測の結果を、docs/PROGRESS.md に貼れる表で出す */
const table: Reporter = {
  onTestRunEnd (modules: readonly TestModule[]) {
    const rows = [...modules].sort((a, b) => a.moduleId < b.moduleId ? -1 : 1)
      .flatMap((module) => [...module.children.allTests()]).flatMap((test) => test.meta().duel ?? [])
    console.log(['', '| 相手 / 操作 | 戦い | 勝ち | 時間 | 残り体力 | 薬 | 傷 | 弾けた割合 |', `|${' --- |'.repeat(8)}`, ...rows.map(toLine), ''].join('\n'))
  }
}

/** 難しさの計測。合否を決める試験ではないので、npm test には含めない */
export default defineConfig({
  test: { include: ['tests/duel/**/*.measure.ts'], testTimeout: 300_000, hookTimeout: 60_000, maxWorkers: 6, reporters: ['default', table] }
})
