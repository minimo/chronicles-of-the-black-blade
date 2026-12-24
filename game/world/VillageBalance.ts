import { Group, Mesh, type Material } from 'three'
import { BALANCE, VILLAGE_BALANCE } from '../../data/balance'
import { lerp } from '../core/math'
import type { ModelPart } from '../rendering/AssetLibrary'
import type { PlacedObject } from './worldLayout'

/** 1回の計算で進める時間の上限 (秒)。描画が途切れた後に、腕が跳ね上がるのを防ぐ */
const MAX_STEP = 1 / 30

/**
 * 灯守の村の広場に立つ天秤。宇宙の天秤と同じ向きに傾く。
 * 法へ寄るほど揺れが止み、混沌へ寄るほど震える。柱は StructureView が描く
 */
export class VillageBalance {
  readonly object = new Group()
  private readonly beam = new Group()
  private readonly pans: { object: Group, side: number }[]
  private angle: number | null = null
  private velocity = 0
  private time = 0

  /** 左に法、右に混沌の皿を下げる */
  constructor (post: PlacedObject, parts: Record<string, ModelPart[]>, materials: Record<string, Material>) {
    const fill = (group: Group, model: string): Group => {
      const found = parts[model]
      if (!found) throw new Error(`素材がありません: ${model}`)
      for (const { geometry, material } of found) {
        const mesh = new Mesh(geometry, materials[material.name])
        mesh.castShadow = mesh.receiveShadow = true
        group.add(mesh)
      }
      return group
    }
    this.pans = [
      { object: fill(new Group(), 'balance_pan_law'), side: -1 }, { object: fill(new Group(), 'balance_pan_chaos'), side: 1 }
    ]
    this.object.add(fill(this.beam, 'balance_beam'), ...this.pans.map(({ object }) => object))
    this.object.position.set(post.position.x, post.position.y + VILLAGE_BALANCE.pivot, post.position.z)
    this.object.rotation.y = post.yaw
  }

  /** 腕を大きく振る */
  swing (): void {
    this.velocity += VILLAGE_BALANCE.swing
  }

  update (dt: number, balance: number): void {
    const { maxTilt, stiffness, damping, sway, arm, panLag } = VILLAGE_BALANCE
    const lean = balance / BALANCE.limit
    const step = Math.min(dt, MAX_STEP)
    this.time += step * lerp(sway.lawSpeed, sway.chaosSpeed, (lean + 1) / 2)
    const target = lean * maxTilt
    this.angle ??= target
    this.velocity += ((target - this.angle) * stiffness - this.velocity * damping) * step
    this.angle += this.velocity * step
    // 法に寄り切ると揺れは消え、混沌へ寄るほど大きくなる。腕の戻る周期と重なって膨らまないよう、後から足す
    const unrest = (Math.sin(this.time) + 0.45 * Math.sin(this.time * 2.37 + 1)) * sway.size * (1 + lean)
    const angle = this.angle + unrest
    // 正の傾きで、向かって右の混沌の皿が沈む
    this.beam.rotation.z = -angle
    for (const { object, side } of this.pans) {
      object.position.set(Math.cos(angle) * arm * side, -Math.sin(angle) * arm * side, 0)
      object.rotation.z = this.velocity * panLag
    }
  }
}
