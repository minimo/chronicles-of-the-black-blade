import { GameEngine } from '../../game/core/GameEngine'
import { DEFAULT_SETTINGS } from '../../game/core/SettingsStore'
import { SIMULATION } from '../../data/simulation'
import { compareLod } from './compareLod'

let engine
export async function start (fallback) {
  const canvas = document.querySelector('canvas')
  if (fallback) {
    const gl = canvas.getContext('webgl2')
    const get = gl.getExtension.bind(gl)
    gl.getExtension = name => name === 'WEBGL_multi_draw' ? null : get(name)
  }
  engine = await GameEngine.create(canvas, DEFAULT_SETTINGS, { baseUrl: '/', onProgress () {} })
  cancelAnimationFrame(engine.frameRequest)
  const { renderer, multiDraw } = engine.renderer
  renderer.info.autoReset = false
  return { width: canvas.width, height: canvas.height, multiDraw }
}

export function stop () {
  engine.dispose()
}

export function checkLod () {
  return compareLod(engine)
}

// 通常の描画と影を分けて数える。時間計測時にはこのフックを外しておく
function breakdown (draw) {
  const { renderer: { renderer, sun }, world } = engine
  const groups = new Map()
  for (const [name, view] of Object.entries({
    地面: world.ground, 建物: world.structures, 室内: world.dwellings, 森: world.forest, 畑: world.fields,
    下草: world.plants, シダと低木と立体の草: world.plants.undergrowth,
    主人公: engine.playerView, 住人: engine.villagerViews, 家畜: engine.livestockViews, 敵: engine.enemyViews
  })) view.object.traverse(node => groups.set(node, name))
  for (const pool of world.rocks) pool.object.traverse(node => groups.set(node, '岩'))
  const rows = {}
  const render = renderer.renderBufferDirect
  renderer.renderBufferDirect = function (...args) {
    const [camera, , , , object] = args
    const group = groups.get(object) ?? 'その他'
    const row = rows[group] ??= { 画面: 0, 影: 0 }
    const before = renderer.info.render.triangles
    render.apply(this, args)
    row[camera === sun.shadow.camera ? '影' : '画面'] += renderer.info.render.triangles - before
  }
  try { draw() } finally { renderer.renderBufferDirect = render }
  return rows
}

// 同じ進行の中で測る。物理は Rapier の step のみで、住人の移動中の衝突照会は住人側に含む
function cpuCosts () {
  const sim = engine.simulation
  const times = {}
  const restore = []
  let moves = 0
  for (const { body } of sim.villagers) {
    const original = body.move
    body.move = function (...args) {
      moves++
      return original.apply(this, args)
    }
    restore.push(() => { body.move = original })
  }
  for (const [name, target, key] of [['Rapier', sim.physics, 'step'], ['住人', sim, 'updateVillagers'], ['敵', sim, 'updateEnemies'], ['家畜', sim, 'updateLivestock']]) {
    const original = target[key]
    times[name] = 0
    target[key] = function (...args) {
      const start = performance.now()
      original.apply(this, args)
      times[name] += performance.now() - start
    }
    restore.push(() => { target[key] = original })
  }
  const steps = 240
  const start = performance.now()
  try {
    for (let i = 0; i < steps; i++) engine.step(SIMULATION.fixedStep)
    times.全体 = performance.now() - start
  } finally {
    restore.forEach(fn => fn())
  }
  return { ...Object.fromEntries(Object.entries(times).map(([name, ms]) => [name, +(ms / steps).toFixed(3)])), 住人の移動判定回数: moves }
}

export function measure (x, z, yaw, inspect = false) {
  const { simulation: sim, world, renderer: { renderer, post, scene, camera } } = engine
  sim.reset()
  sim.player.placeAt(sim.onGround(x, z), yaw)
  engine.settle(yaw)
  engine.setState('playing')
  for (let i = 0; i < 40; i++) {
    engine.step(SIMULATION.fixedStep)
    engine.present(SIMULATION.fixedStep)
  }
  const gl = renderer.getContext()
  const pixel = new Uint8Array(4)
  const flush = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
  const draw = () => post.render(scene, camera, engine.worldTime)
  if (inspect) return { rows: breakdown(draw), cpu: cpuCosts() }
  const hide = (...items) => items.map(item => [item.object, 'visible', false])
  // 切り替え履歴を保存したまま、同じ位置、姿勢、装備で距離による削減分を測る
  const detail = [...world.structures.detail.values(), ...engine.villagerViews.detail]
  function setDetail (full) {
    for (const item of detail) for (const set of item.set) set(full ? 0 : item.level)
  }
  const cases = {
    全体: [],
    家と住人のLODなし: [],
    建物なし: hide(world.structures, world.dwellings),
    人物と獣なし: hide(engine.playerView, engine.villagerViews, engine.enemyViews, engine.livestockViews),
    森なし: hide(world.forest),
    下草なし: hide(world.plants),
    地面なし: hide(world.ground),
    影更新なし: [[renderer.shadowMap, 'autoUpdate', false]],
    AOなし: [[post.quality, 'ambientOcclusion', false]],
    光芒なし: [[post.quality, 'lightShafts', false]],
    ブルーム更新なし: [[post, 'renderBloom', () => {}]]
  }
  const rows = {}
  const samples = new Map()
  const names = Object.keys(cases)
  // CPU と GPU の両方が終わるまで待つ。1回の読み戻しの負担を複数フレームに分散する
  for (let round = 0; round < 3; round++) {
    for (const name of round % 2 ? [...names].reverse() : names) {
      const overrides = cases[name]
      const previous = overrides.map(([object, key]) => object[key])
      draw()
      if (name === '家と住人のLODなし') setDetail(true)
      overrides.forEach(([object, key, value]) => { object[key] = value })
      try {
        draw()
        flush()
        renderer.info.reset()
        const frames = 6
        const start = performance.now()
        for (let i = 0; i < frames; i++) draw()
        flush()
        const ms = (performance.now() - start) / frames
        const { calls, triangles } = renderer.info.render
        samples.set(name, [...samples.get(name) ?? [], ms])
        rows[name] = { calls: calls / frames, triangles: triangles / frames }
      } finally {
        if (name === '家と住人のLODなし') setDetail(false)
        overrides.forEach(([object, key], i) => { object[key] = previous[i] })
      }
    }
  }
  for (const name of names) rows[name].ms = +samples.get(name).sort((a, b) => a - b)[1].toFixed(2)
  return { rows, cpu: cpuCosts() }
}
