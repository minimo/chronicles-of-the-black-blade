import { AmbientLight, Box3, Color, DirectionalLight, Group, Mesh, OrthographicCamera, Scene, Vector3, Vector4 } from 'three'
import { DETAIL } from '../../data/rendering'
import { distantShape, makeLevels } from '../../game/rendering/detail'

const SIZE = 112
const ANGLES = [-0.35, 1.1, 3.4]

// 同じ照明、同じ投影で形だけを替える。風、霧、時間帯、隣の物からの影は除く
export function compareLod ({ world: { assets, materials }, renderer: { renderer } }) {
  const scene = new Scene()
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.01, 100)
  camera.position.z = 35
  const sun = new DirectionalLight(0xfff1d0, 3.1)
  sun.position.set(-2, 6, 3)
  scene.add(sun, new AmbientLight(0xffffff, 1.55))
  scene.background = new Color(0xff00ff)
  const gl = renderer.getContext()
  const pixels = new Uint8Array(SIZE * SIZE * 4)
  function sample (name) {
    renderer.render(scene, camera)
    gl.readPixels(0, 0, SIZE, SIZE, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
    const rgb = [0, 0, 0]
    let count = 0
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i] === 255 && pixels[i + 1] === 0 && pixels[i + 2] === 255) continue
      count++
      for (let c = 0; c < 3; c++) rgb[c] += pixels[i + c]
    }
    if (!count) throw new Error(`描画された画素がありません ${name}`)
    return { count, rgb: rgb.map(value => value / count) }
  }

  const viewport = renderer.getViewport(new Vector4())
  const scissor = renderer.getScissor(new Vector4())
  const clip = renderer.getScissorTest()
  const target = renderer.getRenderTarget()
  renderer.setRenderTarget(null)
  renderer.setViewport(0, 0, SIZE, SIZE)
  renderer.setScissor(0, 0, SIZE, SIZE)
  renderer.setScissorTest(true)
  const rows = {}
  try {
    for (const kind of ['structures', 'plants', 'rocks']) {
      const models = Object.entries(assets[kind])
      const row = rows[kind] = { 種類: models.length, 比較数: 0, 最大平均色差: 0, 対象: '', 最大面積差率: 0 }
      for (const [name, model] of models) {
        const object = new Group()
        const pivot = new Group()
        pivot.add(object)
        const parts = (Array.isArray(model) ? model : [model]).map(({ geometry, material }) => {
          const levels = kind === 'structures' ? makeLevels(geometry, true)
            : [geometry, distantShape(geometry, kind === 'rocks' ? DETAIL.rocks : DETAIL.foliage)]
          const mesh = new Mesh(geometry, kind === 'structures' ? materials[material.name] : material)
          object.add(mesh)
          return { levels, mesh }
        })
        const bounds = new Box3().setFromObject(object)
        object.position.copy(bounds.getCenter(new Vector3())).negate()
        pivot.scale.setScalar(1.95 / bounds.getSize(new Vector3()).length())
        scene.add(pivot)
        for (const angle of ANGLES) {
          pivot.rotation.set(0.26, angle, 0)
          let near
          for (let i = 0; i < parts[0].levels.length; i++) {
            for (const { levels, mesh } of parts) mesh.geometry = levels[i]
            const frame = sample(name)
            if (i === 0) {
              near = frame
              continue
            }
            row.比較数++
            const delta = Math.max(...near.rgb.map((v, c) => Math.abs(v - frame.rgb[c])))
            if (delta > row.最大平均色差) {
              row.最大平均色差 = delta
              row.対象 = name
            }
            row.最大面積差率 = Math.max(row.最大面積差率, Math.abs(frame.count / near.count - 1))
          }
        }
        scene.remove(pivot)
        for (const { levels } of parts) {
          for (const geometry of new Set(levels)) if (geometry !== levels[0]) geometry.dispose()
        }
      }
      row.最大平均色差 = +row.最大平均色差.toFixed(2)
      row.最大面積差率 = (row.最大面積差率 * 100).toFixed(1) + '%'
    }
    return rows
  } finally {
    renderer.setViewport(viewport)
    renderer.setScissor(scissor)
    renderer.setScissorTest(clip)
    renderer.setRenderTarget(target)
  }
}
