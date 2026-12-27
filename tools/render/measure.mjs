// 配信用コードに計測用の入口を残さず、同じゲームを Chromium で動かす
import { chromium } from '@playwright/test'
import { build } from 'vite'
import { resolve } from 'node:path'

const bundle = await build({
  configFile: false, publicDir: false, logLevel: 'error',
  build: { write: false, lib: { entry: 'tools/render/profile.js', name: 'profile', formats: ['iife'] } }
})
const browser = await chromium.launch({ channel: 'chromium', args: process.platform === 'darwin' ? ['--use-angle=metal'] : [] })
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', msg => {
    if (msg.type() === 'error') errors.push(msg.text())
  })
  await page.route('**/*', route => {
    const path = new URL(route.request().url()).pathname
    if (path === '/') return route.fulfill({ contentType: 'text/html', body: '<canvas style="width:1280px;height:720px"></canvas>' })
    if (path.startsWith('/assets/')) return route.fulfill({ path: resolve('public', '.' + path) })
    return route.abort()
  })
  await page.goto('http://localhost/')
  await page.addScriptTag({ content: (Array.isArray(bundle) ? bundle[0] : bundle).output[0].code })
  const noMulti = process.argv.includes('--no-multi')
  const setup = await page.evaluate(fallback => window.profile.start(fallback), noMulti)
  console.log(setup)
  const views = [
    ['村の門', -11.5, 107, 0], ['広場', -14, 141, Math.PI / 2], ['街道から村', -12, 65, 0],
    // 最初の3視点では太陽が背後にあり、光芒の処理が省かれる
    ['広場から西日', -14, 141, -2.07]
  ]
  if (process.argv.includes('--check-lod')) {
    console.table(await page.evaluate(() => window.profile.checkLod()))
  } else {
    for (const [name, x, z, yaw] of views) {
      const result = await page.evaluate(view => window.profile.measure(...view), [x, z, yaw, process.argv.includes('--breakdown')])
      console.log(name, result.cpu)
      console.table(result.rows)
    }
  }
  await page.evaluate(() => window.profile.stop())
  if (errors.length) throw new Error(errors.join('\n'))
} finally {
  await browser.close()
}
