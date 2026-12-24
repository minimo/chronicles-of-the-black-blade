import { defineConfig } from '@playwright/test'

const PORT = 4319

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  fullyParallel: true,
  // 1画面ごとに3Dの描画が動く。増やすと進行が遅れ、時間切れになる
  workers: 2,
  use: {
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 1280, height: 720 },
    // 簡易版の headless shell はマウス固定 (Pointer Lock) に対応していない
    channel: 'chromium',
    launchOptions: { args: process.platform === 'darwin' ? ['--use-angle=metal'] : [] }
  },
  // 静的配信できることも兼ねて、生成済みのファイルを配信して確認する
  webServer: {
    command: `npm run build && npm run preview -- --port ${PORT}`,
    url: `http://localhost:${PORT}`,
    timeout: 180_000
  }
})
