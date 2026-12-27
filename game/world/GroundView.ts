import {
  BufferGeometry, DataTexture, Float32BufferAttribute, Group, LinearFilter, LinearMipmapLinearFilter, Mesh, RGBAFormat, Vector3, type Texture
} from 'three'
import type { GameAssets } from '../rendering/AssetLibrary'
import type { GroundCover } from './GroundCover'
import { createGroundMaterial } from './surfaceMaterials'
import type { Terrain } from './Terrain'

/** 1区画の1辺に並べる升目の数 */
const CHUNK = 25

/** 歩ける地面。区画に分け、画面の外を描かずに済ませる */
export class GroundView {
  readonly object = new Group()
  private readonly maps: Texture[]

  constructor (private readonly terrain: Terrain, cover: GroundCover, assets: Pick<GameAssets, 'groundColor' | 'groundDetail'>) {
    this.maps = [cover.layers, cover.grass].map((data) => {
      const map = new DataTexture(data, cover.size, cover.size, RGBAFormat)
      map.minFilter = LinearMipmapLinearFilter
      map.magFilter = LinearFilter
      map.generateMipmaps = true
      map.needsUpdate = true
      return map
    })
    const material = createGroundMaterial(assets, { map: this.maps[0]!, grass: this.maps[1]!, size: terrain.size })
    for (let startX = 0; startX < terrain.segments; startX += CHUNK) {
      for (let startZ = 0; startZ < terrain.segments; startZ += CHUNK) {
        const mesh = new Mesh(this.createChunk(startX, startZ), material)
        mesh.castShadow = mesh.receiveShadow = true
        // 建物などで隠れた画素は、地面の5素材を混ぜる前に深度で除く
        mesh.renderOrder = 1
        // 地形はワールド座標で固定。球だと平たい区画の上下に余白が大きい
        mesh.geometry.computeBoundingBox()
        const bounds = mesh.geometry.boundingBox!
        mesh.intersectsFrustum = frustum => frustum.intersectsBox(bounds)
        this.object.add(mesh)
      }
    }
  }

  dispose (): void {
    this.maps.forEach((map) => map.dispose())
  }

  private createChunk (startX: number, startZ: number): BufferGeometry {
    const { terrain } = this
    const last = terrain.segments
    const endX = Math.min(startX + CHUNK, last)
    const endZ = Math.min(startZ + CHUNK, last)
    const positions: number[] = []
    const normals: number[] = []
    const indices: number[] = []
    const count = endZ - startZ + 1
    const normal = new Vector3()
    for (let ix = startX; ix <= endX; ix++) {
      for (let iz = startZ; iz <= endZ; iz++) {
        const height = (dx: number, dz: number) =>
          terrain.heightAtIndex(Math.min(Math.max(ix + dx, 0), last), Math.min(Math.max(iz + dz, 0), last))
        positions.push(terrain.coordinate(ix), terrain.heightAtIndex(ix, iz), terrain.coordinate(iz))
        // 区画の境目で陰りがずれないよう、隣の区画の高さも使って向きを決める
        normal.set(height(-1, 0) - height(1, 0), terrain.cell * 2, height(0, -1) - height(0, 1)).normalize()
        normals.push(normal.x, normal.y, normal.z)
        if (ix === endX || iz === endZ) continue
        const i00 = (ix - startX) * count + iz - startZ
        const i10 = i00 + count
        indices.push(i00, i00 + 1, i10, i10, i00 + 1, i10 + 1)
      }
    }
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
    geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3))
    geometry.setIndex(indices)
    return geometry
  }
}
