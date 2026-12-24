import { Group, Mesh, MeshStandardMaterial, Quaternion, Vector3 } from 'three'
import { LANTERN } from '../../data/villagerAnimation'
import type { MotionSet } from '../animation/MotionSet'
import type { ModelPart } from '../rendering/AssetLibrary'
import type { LightSource } from '../world/fire'
import type { VillagerView } from './VillagerView'

const DOWN = new Vector3(0, -1, 0)
const UP = new Vector3(0, 1, 0)
const GRAVITY = 9.8
/** 揺れの計算の刻み (秒)。描画の間隔が乱れても、同じ揺れ方にする */
const STEP = 1 / 120

/** 手から提げた灯籠。振り子として揺れ、周りを照らす */
export class Lantern {
  readonly object = new Group()
  private readonly material: MeshStandardMaterial
  private readonly hand: number
  private readonly grip = new Vector3(...LANTERN.grip)
  private readonly turn = new Quaternion()
  private readonly pivot = new Vector3()
  private readonly lastPivot = new Vector3()
  private readonly carried = new Vector3()
  /** 重心の位置と速度 */
  private readonly bob = new Vector3()
  private readonly velocity = new Vector3()
  private readonly arm = new Vector3()
  /** 持ち主の足元 */
  private readonly bearer = new Vector3()
  private hanging = false

  constructor (parts: readonly ModelPart[], motions: MotionSet) {
    this.hand = motions.indexOf('LeftHand')
    // 中の火で、覆いが内側から光って見えるようにする
    this.material = new MeshStandardMaterial({ color: 0x2a1c10, emissive: LANTERN.light.color, emissiveIntensity: 2.2, roughness: 0.4 })
    for (const { geometry, material } of parts) {
      const mesh = new Mesh(geometry, material.name.endsWith('_glass') ? this.material : material)
      mesh.castShadow = mesh.receiveShadow = true
      this.object.add(mesh)
    }
  }

  /** view の姿勢を決めた後に呼ぶ */
  update (dt: number, { skeleton, object }: VillagerView): void {
    skeleton.turnOf(this.hand, this.turn)
    object.updateMatrixWorld()
    this.bearer.copy(object.position)
    this.pivot.copy(this.grip).applyQuaternion(this.turn).add(skeleton.positions[this.hand]!)
    object.localToWorld(this.pivot)
    const { arm, bob, carried, lastPivot, pivot, velocity } = this
    if (!this.hanging || bob.distanceTo(pivot) > 1.5) {
      bob.copy(pivot).addScaledVector(DOWN, LANTERN.length)
      lastPivot.copy(pivot)
      velocity.set(0, 0, 0)
      this.hanging = true
    }
    const span = Math.min(dt, 0.1)
    // 揺れは、手の動きに対して収める。空間に対して収めると、歩く間ずっと後ろへ流れる
    if (span > 1e-6) carried.subVectors(pivot, lastPivot).divideScalar(span)
    for (let left = span; left > 1e-6; left -= STEP) {
      const h = Math.min(STEP, left)
      velocity.y -= GRAVITY * h
      velocity.sub(carried).multiplyScalar(Math.exp(-LANTERN.damping * h)).add(carried)
      pivot.copy(lastPivot).addScaledVector(carried, h)
      lastPivot.copy(pivot)
      arm.copy(bob).addScaledVector(velocity, h).sub(pivot).setLength(LANTERN.length).add(pivot)
      velocity.subVectors(arm, bob).divideScalar(h)
      bob.copy(arm)
    }
    this.object.position.copy(pivot)
    this.object.quaternion.setFromUnitVectors(DOWN, arm.subVectors(bob, pivot).normalize())
      .multiply(this.turn.setFromAxisAngle(UP, object.rotation.y))
  }

  get light (): LightSource {
    const { bearer, bob } = this
    const dx = bob.x - bearer.x
    const dz = bob.z - bearer.z
    const away = Math.max(1, LANTERN.lightAway / (Math.hypot(dx, dz) || 1))
    return {
      position: { x: bearer.x + dx * away, y: Math.min(bob.y, bearer.y + LANTERN.lightHeight), z: bearer.z + dz * away }, ...LANTERN.light
    }
  }

  dispose (): void {
    this.material.dispose()
    this.object.removeFromParent()
  }
}
