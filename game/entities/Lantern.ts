import { Box3, Group, Mesh, MeshStandardMaterial, Quaternion, Vector3 } from 'three'
import { LANTERN } from '../../data/villagerAnimation'
import type { MotionSet } from '../animation/MotionSet'
import { damp } from '../core/math'
import type { ModelPart } from '../rendering/AssetLibrary'
import type { LightSource } from '../world/fire'
import { Pendulum } from './Pendulum'
import type { VillagerPose } from './Villager'
import type { VillagerView } from './VillagerView'

/** 手から提げた灯籠。揺れながら周りを照らす。休む間は、脇の床に置く */
export class Lantern {
  readonly object = new Group()
  private readonly material: MeshStandardMaterial
  private readonly hand: number
  private readonly grip = new Vector3(...LANTERN.grip)
  private readonly turn = new Quaternion()
  private readonly pivot = new Vector3()
  private readonly swing = new Pendulum(LANTERN.length, LANTERN.damping)
  /** 底から持ち手までの高さ */
  private readonly height: number
  /** 光の中心と、持ち主の足元 */
  private readonly flame = new Vector3()
  private readonly bearer = new Vector3()
  private placed = false
  /** 話している間に絞る、光の強さの割合 */
  private brightness = 1

  constructor (parts: readonly ModelPart[], motions: MotionSet) {
    this.hand = motions.indexOf('LeftHand')
    // 中の火で、覆いが内側から光って見えるようにする
    this.material = new MeshStandardMaterial({ color: 0x2a1c10, emissive: LANTERN.light.color, emissiveIntensity: 2.2, roughness: 0.4 })
    for (const { geometry, material } of parts) {
      const mesh = new Mesh(geometry, material.name.endsWith('_glass') ? this.material : material)
      mesh.castShadow = mesh.receiveShadow = true
      this.object.add(mesh)
    }
    this.height = -new Box3().setFromObject(this.object).min.y
  }

  /** view の姿勢を決めた後に呼ぶ。休む間は、脇の床に置く */
  update (dt: number, { skeleton, object }: VillagerView, { bedside, activity }: VillagerPose): void {
    const { bearer, flame, pivot, swing } = this
    this.brightness = damp(this.brightness, activity === 'talk' ? LANTERN.talking.brightness : 1, LANTERN.talking.easing, dt)
    this.placed = bedside !== null
    if (bedside) {
      this.object.position.set(bedside.x, bedside.y + this.height, bedside.z)
      this.object.rotation.set(0, object.rotation.y, 0)
      flame.copy(this.object.position).y -= LANTERN.length
      swing.release()
      return
    }
    skeleton.turnOf(this.hand, this.turn)
    object.updateMatrixWorld()
    bearer.copy(object.position)
    pivot.copy(this.grip).applyQuaternion(this.turn).add(skeleton.positions[this.hand]!)
    object.localToWorld(pivot)
    swing.update(dt, pivot)
    this.object.position.copy(pivot)
    swing.rotation(object.rotation.y, this.object.quaternion)
    flame.copy(swing.bob)
  }

  get light (): LightSource {
    const { bearer, flame } = this
    // 床に置いた灯は、床に近すぎて白く飛ばないよう、少し上から照らす
    if (this.placed) return { position: { x: flame.x, y: flame.y + LANTERN.lightAway, z: flame.z }, ...LANTERN.light, intensity: LANTERN.light.intensity * LANTERN.resting }
    const dx = flame.x - bearer.x
    const dz = flame.z - bearer.z
    const away = Math.max(1, LANTERN.lightAway / (Math.hypot(dx, dz) || 1))
    return {
      position: { x: bearer.x + dx * away, y: Math.min(flame.y, bearer.y + LANTERN.lightHeight), z: bearer.z + dz * away }, ...LANTERN.light,
      intensity: LANTERN.light.intensity * this.brightness
    }
  }

  dispose (): void {
    this.material.dispose()
    this.object.removeFromParent()
  }
}
