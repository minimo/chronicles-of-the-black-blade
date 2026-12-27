import { BoxGeometry, Float32BufferAttribute, Matrix4, Mesh, MeshStandardMaterial, Vector3 } from 'three'
import { describe, expect, it, vi } from 'vitest'
import { detailReady, type Level } from '../../game/rendering/detail'
import { disposeObject } from '../../game/rendering/disposeObject'
import { batchStructures } from '../../game/world/buildingMaterials'
import { DwellingView } from '../../game/world/DwellingView'
import { transform } from '../../game/world/instancing'
import type { PlacedObject, Room, WorldLayout } from '../../game/world/worldLayout'

function place (x: number): PlacedObject {
  return { model: 'hut', position: { x, y: 2, z: -5 }, yaw: x / 10, scale: 1.5, solid: null, reach: 2 }
}

function part (name: string) {
  const geometry = new BoxGeometry()
  const color = new Float32Array(geometry.getAttribute('position').count * 3).fill(1)
  geometry.setAttribute('color', new Float32BufferAttribute(color, 3))
  const material = new MeshStandardMaterial()
  material.name = name
  return { geometry, material }
}

describe('構造物の描画', () => {
  it('一括描画の同じ家を1棟ずつ遠景に替え、元の形に戻せる', async () => {
    await detailReady
    const timber = part('timber')
    timber.geometry = new BoxGeometry(1, 1, 1, 10, 10, 10)
    const levels = new Map<number, (level: Level) => void>()
    const batch = batchStructures([place(0), place(90)], { hut: [timber] }, { timber: timber.material },
      (placed, set) => levels.set(placed.position.x, set))[0]!
    const near = batch.getGeometryIdAt(0)
    levels.get(90)!(2)
    expect(batch.getGeometryIdAt(0)).toBe(near)
    expect(batch.getGeometryIdAt(1)).not.toBe(near)
    levels.get(90)!(0)
    expect(batch.getGeometryIdAt(1)).toBe(near)
    expect(batch.boundingSphere!.radius).toBeGreaterThan(45)
    disposeObject(batch)
  })

  it('同じ形の頂点は一組で、回転・拡大・位置と影の有無を保つ', () => {
    const wood = part('timber')
    const glow = part('glow')
    const houses = [place(10), place(90)]
    const batches = batchStructures(houses, { hut: [wood, glow] }, { timber: wood.material, glow: glow.material })
    expect(batches).toHaveLength(2)
    for (const batch of batches) {
      expect(batch.instanceCount).toBe(2)
      expect(batch.getGeometryIdAt(0)).toBe(batch.getGeometryIdAt(1))
      expect(batch.geometry.index!.count).toBe(wood.geometry.index!.count)
      expect(batch.castShadow).toBe(batch.material === wood.material)
      expect(batch.receiveShadow).toBe(true)
      expect(batch.perObjectFrustumCulled).toBe(true)
      houses.forEach(({ position, yaw, scale }, i) => {
        const result = batch.getMatrixAt(i, new Matrix4())
        const expected = transform(position, yaw, scale)
        const corner = new Vector3(0.5, 0.5, 0.5)
        expect(corner.clone().applyMatrix4(result).distanceTo(corner.applyMatrix4(expected))).toBeLessThan(1e-5)
      })
      const release = vi.spyOn(batch, 'dispose')
      disposeObject(batch)
      expect(release).toHaveBeenCalledOnce()
    }
  })

  it('無地の部品は頂点に色を移してまとめ、使い回す素材を染めない', () => {
    const herb = part('herb')
    const leaf = part('leaf')
    herb.material.color.setRGB(0.25, 0.5, 0.75)
    const plain = new MeshStandardMaterial()
    const batches = batchStructures([place(0)], { hut: [herb, leaf] }, { herb: herb.material, leaf: leaf.material, plain })
    expect(batches).toHaveLength(1)
    const batch = batches[0]!
    expect(batch.material).toBe(plain)
    expect(batch.geometry.getAttribute('color').getX(0)).toBe(0.25)
    expect(herb.geometry.getAttribute('color').getX(0)).toBe(1)
    disposeObject(batch)
  })

  it('家具を共有しても室内は個別に表示し、共有した形状は1回だけ解放する', () => {
    const wood = part('timber')
    const rooms: Room[] = [0, 300].map((x) => ({
      house: 'house_a', center: place(x).position, yaw: 0, width: 5, depth: 5, height: 3,
      furniture: place(x), hearth: null, lamps: [], beds: [], seats: [], echo: 0
    }))
    const view = new DwellingView({ rooms } as WorldLayout, [], { hut: [wood] }, { timber: wood.material }, { value: 0 })
    const [first, second] = view.object.children
    const left = first!.getObjectByProperty('isMesh', true) as Mesh
    const right = second!.getObjectByProperty('isMesh', true) as Mesh
    expect(left.geometry).toBe(right.geometry)
    expect(right.getWorldPosition(new Vector3()).x).toBe(300)
    expect(left.castShadow).toBe(false)
    view.update(1, rooms[1]!.center, rooms[1]!)
    expect(first!.visible).toBe(false)
    expect(second!.visible).toBe(true)
    const release = vi.spyOn(left.geometry, 'dispose')
    disposeObject(view.object)
    expect(release).toHaveBeenCalledOnce()
  })
})
