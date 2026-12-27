import { BoxGeometry, Color, Frustum, InstancedMesh, Matrix4, Texture, Vector3, type BufferGeometry } from 'three'
import { expect, it } from 'vitest'
import type { GameAssets } from '../../game/rendering/AssetLibrary'
import { ForestView } from '../../game/world/ForestView'

it('木の幹、葉と遠景画像は同じ場所で同じ個体色を使う', () => {
  const trees: Record<string, BufferGeometry> = {}
  for (const name of ['fir_a', 'fir_b', 'fir_c']) {
    trees[name + '_wood'] = new BoxGeometry()
    trees[name + '_leaves'] = new BoxGeometry()
  }
  const bark = { color: new Texture(), normal: new Texture() }
  const assets = { trees, bark, branch: bark, farTree: new Texture() } as GameAssets
  const placements = [2, 0, 1, 0].map((variant, x) => ({ variant, x, y: 0, z: -48, yaw: 0, scale: 1 }))
  const forest = new ForestView(123, placements, [], assets, { value: 0 })
  const frustum = new Frustum().setFromProjectionMatrix(new Matrix4().makeOrthographic(-10, 10, 10, -10, 1, 60))
  forest.update({ eye: new Vector3(), frustum, shadow: { frustum, towardSun: new Vector3(0, 1, 0) } })

  const colors = placements.map((): number[] => [])
  forest.object.traverse(mesh => {
    if (!(mesh instanceof InstancedMesh) || mesh.castShadow) return
    const matrix = new Matrix4()
    const color = new Color()
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, matrix)
      mesh.getColorAt(i, color)
      colors[matrix.elements[12]]!.push(color.r)
    }
  })
  for (const row of colors) {
    expect(row).toHaveLength(3)
    expect(new Set(row).size).toBe(1)
  }
  expect(new Set(colors.flat()).size).toBe(placements.length)
})
