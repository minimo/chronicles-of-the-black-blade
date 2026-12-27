import { Group, type Material } from 'three'
import type { ModelPart } from '../rendering/AssetLibrary'
import { mergeParts } from './buildingMaterials'
import { transform } from './instancing'
import type { WorldLayout } from './worldLayout'

/** 隣の郡へ続く吊り橋。修理の段階ごとの姿を作っておき、1つだけを見せる */
export class BridgeView {
  readonly object = new Group()

  constructor ({ bridge }: WorldLayout, structures: Record<string, ModelPart[]>, materials: Record<string, Material>) {
    for (const { model, position, yaw, scale } of bridge) {
      const parts = structures[model]
      if (!parts) throw new Error(`素材がありません: ${model}`)
      const matrix = transform(position, yaw, scale)
      const stage = new Group()
      stage.add(...mergeParts(parts.map(({ geometry, material: { name } }) => ({ name, geometry: geometry.clone().applyMatrix4(matrix) })), materials))
      this.object.add(stage)
    }
    this.update(0)
  }

  update (stage: number): void {
    this.object.children.forEach((child, i) => { child.visible = i === stage })
  }
}
