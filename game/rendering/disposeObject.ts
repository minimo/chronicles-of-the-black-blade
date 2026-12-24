import { InstancedMesh, Light, Mesh, Texture, type Material, type Object3D } from 'three'

/** 配下のジオメトリ、マテリアル、テクスチャ、影のバッファを解放する */
export function disposeObject (root: Object3D): void {
  const materials = new Set<Material>()
  root.traverse((object) => {
    if (object instanceof Mesh) {
      object.geometry.dispose()
      const list = Array.isArray(object.material) ? object.material : [object.material]
      list.forEach((material: Material) => materials.add(material))
    }
    if (object instanceof InstancedMesh || object instanceof Light) object.dispose()
  })
  for (const material of materials) {
    for (const value of Object.values(material)) {
      if (value instanceof Texture) value.dispose()
    }
    material.dispose()
  }
}
