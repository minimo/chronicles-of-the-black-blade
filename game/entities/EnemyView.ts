import { Group, Mesh, type MeshStandardMaterial } from 'three'
import { EFFECTS } from '../../data/effects'
import type { MotionSet } from '../animation/MotionSet'
import type { Pose } from '../animation/Pose'
import { SkinnedModel } from '../animation/SkinnedModel'
import { clamp } from '../core/math'
import type { EnemyPose } from './Enemy'

/** 敵1体の見た目 */
export interface EnemyView {
  readonly object: Group
  update (dt: number, enemy: EnemyPose): void
  dispose (): void
}

/** 敵のモデル。形と画像は同じ種類で共有し、被弾の発光を個体ごとに変えるために材質だけを複製する */
export class FoeModel {
  readonly object = new Group()
  readonly materials: MeshStandardMaterial[] = []
  readonly model: SkinnedModel

  /** adapt を渡すと、複製した材質を種類ごとの見た目に仕立てる */
  constructor (source: Group, motions: MotionSet, adapt?: (material: MeshStandardMaterial) => void) {
    this.model = new SkinnedModel(source, motions)
    const copies = new Map<MeshStandardMaterial, MeshStandardMaterial>()
    this.model.object.traverse((node) => {
      if (!(node instanceof Mesh)) return
      const original = node.material as MeshStandardMaterial
      const copy = copies.get(original) ?? original.clone()
      if (!copies.has(original)) {
        adapt?.(copy)
        copies.set(original, copy)
        this.materials.push(copy)
      }
      node.material = copy
    })
    this.object.add(this.model.object)
  }

  apply (pose: Pose): void {
    this.model.apply(pose)
  }

  /** 攻撃を受けた直後に、短く光らせる。大きな体は一面が光って見えるため、amount で弱める */
  flash (sinceHit: number, amount = 1): void {
    const strength = clamp(1 - sinceHit / EFFECTS.hitFlashTime, 0, 1) * amount
    for (const material of this.materials) material.emissive.setRGB(strength * 0.2, strength * 0.1, strength * 0.05)
  }

  dispose (): void {
    this.materials.forEach((material) => material.dispose())
    this.object.removeFromParent()
  }
}
