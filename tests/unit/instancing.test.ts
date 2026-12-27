import { BoxGeometry, Color, Frustum, InstancedMesh, Matrix4, MeshBasicMaterial, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { RENDERING } from '../../data/rendering'
import { InstancePool, type PoolView } from '../../game/world/instancing'

const item = (x: number, z: number) => ({ matrix: new Matrix4().makeTranslation(x, 0, z), color: new Color(1, 1, 1) })
const frustum = (width: number, depth: number) =>
  new Frustum().setFromProjectionMatrix(new Matrix4().makeOrthographic(-width, width, 2, -2, 1, depth))

function view (): PoolView {
  return {
    eye: new Vector3(), frustum: frustum(2, 40),
    shadow: { frustum: frustum(12, 15), towardSun: new Vector3(1, 0.1, 0).normalize() }
  }
}

function positions (pool: InstancePool, shadow: boolean) {
  const positions: number[][] = []
  for (const mesh of pool.object.children) {
    if (!(mesh instanceof InstancedMesh) || !mesh.visible || mesh.castShadow !== shadow) continue
    expect(mesh.layers.isEnabled(RENDERING.shadow.layer)).toBe(shadow)
    expect(mesh.layers.isEnabled(0)).toBe(!shadow)
    for (let i = 0; i < mesh.count; i++) {
      const matrix = new Matrix4()
      mesh.getMatrixAt(i, matrix)
      positions.push([matrix.elements[12], matrix.elements[14]])
    }
  }
  return positions
}

describe('草木や岩の一括描画', () => {
  it('色の違う岩が近景と遠景を行き来しても、材質と岩ごとの色が入れ替わらない', () => {
    const camera = view()
    const material = new MeshBasicMaterial()
    const items = [-5, -12, -20].map((z, i) => ({ ...item(0, z), color: new Color(0.25 * i, 0.5, 1 - 0.25 * i) }))
    const pool = new InstancePool(new BoxGeometry(), material, items, {
      distant: { geometry: new BoxGeometry(), radii: 12 }
    })
    for (const z of [0, -6, -15, -25, 0]) {
      camera.eye.z = z
      pool.update(camera)
      const seen: number[] = []
      for (const mesh of pool.object.children) {
        if (!(mesh instanceof InstancedMesh) || mesh.castShadow) continue
        expect(mesh.material).toBe(material)
        for (let i = 0; i < mesh.count; i++) {
          const matrix = new Matrix4()
          const color = new Color()
          mesh.getMatrixAt(i, matrix)
          mesh.getColorAt(i, color)
          const id = items.findIndex(item => item.matrix.equals(matrix))
          expect(color).toEqual(items[id]!.color)
          seen.push(id)
        }
      }
      expect(seen.sort()).toEqual([0, 1, 2])
    }
  })

  it('低い太陽の側から届く影を残し、光源の範囲外や反対側の影を省く', () => {
    const camera = view()
    const pool = new InstancePool(new BoxGeometry(), new MeshBasicMaterial(), [
      item(0, -5), item(0, -24), item(8, -8), item(-8, -8), item(20, -8)
    ])
    pool.update(camera)
    expect(positions(pool, false)).toEqual([[0, -5], [0, -24]])
    expect(positions(pool, true)).toEqual([[0, -5], [8, -8]])
    camera.shadow.towardSun.x *= -1
    pool.update(camera)
    expect(positions(pool, true)).toEqual([[0, -5], [-8, -8]])
    camera.shadow.towardSun.set(0, 1, 0)
    pool.update(camera)
    expect(positions(pool, true)).toEqual([[0, -5]])
  })

  it('近景と遠景の切り替えに幅を持たせ、配置に変化がなければ転送しない', () => {
    const camera = view()
    const near = new BoxGeometry()
    const distant = new BoxGeometry()
    const pool = new InstancePool(near, new MeshBasicMaterial(), [item(0, -5), item(0, -10), item(8, -8)], {
      shadow: false, distant: { geometry: distant, from: 10 }
    })
    const mesh = (shape: BoxGeometry) => pool.object.children.find(child => child instanceof InstancedMesh && child.geometry === shape) as InstancedMesh
    pool.update(camera)
    expect(mesh(near).count).toBe(1)
    expect(mesh(distant).count).toBe(1)
    expect(positions(pool, true)).toEqual([])
    const version = mesh(near).instanceMatrix.version
    camera.eye.z = -0.1
    pool.update(camera)
    expect(mesh(near).instanceMatrix.version).toBe(version)
    expect(mesh(distant).count).toBe(1)
    camera.eye.z = -2
    pool.update(camera)
    expect(mesh(near).instanceMatrix.version).toBeGreaterThan(version)
    expect(mesh(distant).visible).toBe(false)
    expect(positions(pool, false)).toEqual([[0, -5], [0, -10]])
    pool.update(camera, 0)
    expect(positions(pool, false)).toEqual([])
    pool.update(camera, 1)
    expect(positions(pool, false)).toEqual([[0, -5], [0, -10]])
  })
})
