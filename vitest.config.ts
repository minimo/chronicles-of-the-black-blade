import { defineConfig } from 'vitest/config'

export default defineConfig({
  // 何分もの進行を画面なしで計算するテストがある。計算機が混んでいても時間切れにならないようにする
  test: { include: ['tests/unit/**/*.test.ts'], testTimeout: 60_000, hookTimeout: 60_000 }
})
