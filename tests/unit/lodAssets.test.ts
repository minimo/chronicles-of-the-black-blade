import { readdirSync, readFileSync } from 'node:fs'
import { Mesh, MeshStandardMaterial, Vector3, type BufferGeometry } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { expect, it } from 'vitest'
import { COUNTIES } from '../../data/counties'
import { PEOPLE } from '../../data/people'
import { DETAIL } from '../../data/rendering'
import { isFlesh } from '../../game/entities/VillagerSkin'
import { detailReady, distantShape, makeLevels } from '../../game/rendering/detail'
import { toFloatAttributes } from '../../game/world/instancing'

const root = new URL('../../public/assets/models/', import.meta.url)
const residents = new Set(Object.values(PEOPLE).map(person => `${person.model}.glb`))
// 吊り橋は1つしかなく、遠くでも元の形のまま描く (BridgeView)
const bridges = new Set([...COUNTIES.values()].flatMap(county => county.bridge?.stages.map(stage => stage.model) ?? []))
// Node には画像を開く DOM がない。頂点、面、材質名は配信用 GLB のまま読む
const loader = new GLTFLoader().register(parser => ({
  name: 'geometry-only',
  loadMaterial: async i => new MeshStandardMaterial({ name: parser.json.materials[i].name })
}))

function checkGeometry (name: string, geometry: BufferGeometry) {
  const count = geometry.getAttribute('position').count
  const indices = geometry.index
  if (!count || !indices?.count || indices.count % 3) throw new Error(name + ' 面が不足')
  for (const i of indices.array) if (i >= count) throw new Error(name + ' 頂点の範囲外')
  for (const [key, attr] of Object.entries(geometry.attributes)) {
    if (attr.count !== count) throw new Error(name + ' ' + key + ' 頂点数の不一致')
    for (let i = 0; i < count; i++) {
      for (let j = 0; j < attr.itemSize; j++) {
        if (!Number.isFinite(attr.getComponent(i, j))) throw new Error(name + ' ' + key + ' 不正な値')
      }
    }
  }
}

// 頂点を詰め直さず元の属性を参照する場合と、一括描画に渡す場合を面ごとに突き合わせる。
// 同じ座標でも裏表や模様の境目では法線、UV、色が違うため、座標だけでは照合できない
function checkPacked (name: string, source: BufferGeometry, packed: BufferGeometry) {
  const before = source.index!.array
  const after = packed.index!.array
  expect(after.length, name).toBe(before.length)
  for (const [key, attribute] of Object.entries(source.attributes)) {
    const dest = packed.getAttribute(key)
    expect(dest.normalized, name).toBe(attribute.normalized)
    expect(dest.itemSize, name).toBe(attribute.itemSize)
    for (let i = 0; i < after.length; i++) {
      for (let j = 0; j < attribute.itemSize; j++) {
        if (attribute.getComponent(before[i]!, j) !== dest.getComponent(after[i]!, j)) {
          throw new Error(name + ' ' + key + ' が変化 ' + i)
        }
      }
    }
  }
}

// 面の面積で重み付けし、壁の隅に焼き込んだ陰が面全体に広がる場合も検出する
function surface (geometry: BufferGeometry) {
  const pos = geometry.getAttribute('position')
  const color = geometry.getAttribute('color')
  const index = geometry.index!.array
  const a = new Vector3()
  const b = new Vector3()
  const c = new Vector3()
  let area = 0
  const tint = new Vector3()
  for (let i = 0; i < index.length; i += 3) {
    const x = index[i]!
    const y = index[i + 1]!
    const z = index[i + 2]!
    a.fromBufferAttribute(pos, x)
    b.fromBufferAttribute(pos, y).sub(a)
    c.fromBufferAttribute(pos, z).sub(a)
    const weight = b.cross(c).length()
    area += weight
    if (color) {
      tint.x += weight * (color.getX(x) + color.getX(y) + color.getX(z))
      tint.y += weight * (color.getY(x) + color.getY(y) + color.getY(z))
      tint.z += weight * (color.getZ(x) + color.getZ(y) + color.getZ(z))
    }
  }
  return { area, tint: tint.divideScalar(3 * area) }
}

it('配信用の全モデルで頂点と面が有効で、遠景でも元の模様と陰を保つ', async () => {
  await detailReady
  const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter(file => file.endsWith('.glb'))
  let packed = 0
  for (const file of files) {
    const bytes = readFileSync(new URL(file, root))
    const { scene } = await loader.parseAsync(Uint8Array.from(bytes).buffer, '')
    scene.updateMatrixWorld(true)
    let checked = 0
    scene.traverse(node => {
      if (!(node instanceof Mesh)) return
      const name = [file, node.parent?.name, node.name, node.material.name].join('/')
      checkGeometry(name, node.geometry)
      checked++
      if (bridges.has(node.parent?.name ?? '') || bridges.has(node.name)) return
      const structure = file === 'structures.glb'
      const natural = file === 'plants.glb' || file === 'rocks.glb'
      const person = (file.startsWith('heads/') || file.startsWith('outfits/') || residents.has(file)) && isFlesh(node)
      if (!structure && !natural && !person) return
      const base = person ? node.geometry : toFloatAttributes(node.geometry.clone()).applyMatrix4(node.matrixWorld)
      const levels = natural
        ? [base, distantShape(base, file === 'plants.glb' ? DETAIL.foliage : DETAIL.rocks)]
        : makeLevels(base)
      const compact = structure ? makeLevels(base, true) : null
      const original = surface(base)
      for (const [i, level] of levels.entries()) {
        if (level === base) {
          if (compact) expect(compact[i], name).toBe(base)
          continue
        }
        checkGeometry(name, level)
        for (const [key, attr] of Object.entries(base.attributes)) expect(level.getAttribute(key), name).toBe(attr)
        if (compact) {
          checkPacked(name, level, compact[i]!)
          packed++
        }
        const other = surface(level)
        // 部品全体の色ずれと、薄い面の大幅な消失を防ぐ
        const drift = other.tint.sub(original.tint).toArray().map(Math.abs)
        expect(Math.max(...drift), name).toBeLessThan(0.03)
        expect(Math.abs(other.area / original.area - 1), name).toBeLessThan(person ? 0.12 : natural ? 0.08 : 0.05)
      }
    })
    expect(checked, file).toBeGreaterThan(0)
  }
  expect(packed).toBeGreaterThan(0)
})
