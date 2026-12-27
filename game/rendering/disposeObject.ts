import { BatchedMesh, InstancedMesh, Light, Mesh, Texture, type BufferGeometry, type Material, type Object3D } from 'three'

/** 配下のジオメトリ、マテリアル、テクスチャ、影のバッファを解放する */
export function disposeObject (root: Object3D): void {
  const materials = new Set<Material>()
  const geometries = new Set<BufferGeometry>()
  root.traverse((object) => {
    if (object instanceof Mesh) {
      // BatchedMesh は頂点と配置行列用のテクスチャをまとめて解放する
      if (object instanceof BatchedMesh) object.dispose()
      else geometries.add(object.geometry)
      const list = Array.isArray(object.material) ? object.material : [object.material]
      list.forEach((material: Material) => materials.add(material))
    }
    if (object instanceof InstancedMesh || object instanceof Light) object.dispose()
  })
  for (const geometry of geometries) geometry.dispose()
  for (const material of materials) {
    for (const value of Object.values(material)) {
      if (value instanceof Texture) value.dispose()
    }
    material.dispose()
  }
}
