import { Quaternion, Vector3 } from 'three'

const DOWN = new Vector3(0, -1, 0)
const UP = new Vector3(0, 1, 0)
const GRAVITY = 9.8
/** 揺れの計算の刻み (秒)。描画の間隔が乱れても、同じ揺れ方にする */
const STEP = 1 / 120

/** 手から提げた物の揺れ */
export class Pendulum {
  /** 重心の位置 */
  readonly bob = new Vector3()
  private readonly velocity = new Vector3()
  private readonly lastPivot = new Vector3()
  private readonly carried = new Vector3()
  private readonly arm = new Vector3()
  private readonly at = new Vector3()
  private readonly turn = new Quaternion()
  private hanging = false

  /** length は支点から重心までの長さ (m)、damping は揺れの収まる早さ (1/秒) */
  constructor (private readonly length: number, private readonly damping: number) {}

  update (dt: number, pivot: Vector3): void {
    const { arm, at, bob, carried, lastPivot, velocity, length, damping } = this
    if (!this.hanging || bob.distanceTo(pivot) > 1.5) {
      bob.copy(pivot).addScaledVector(DOWN, length)
      lastPivot.copy(pivot)
      velocity.set(0, 0, 0)
      this.hanging = true
    }
    const span = Math.min(dt, 0.1)
    if (span < 1e-6) return
    // 揺れは、手の動きに対して収める。空間に対して収めると、歩く間ずっと後ろへ流れる
    carried.subVectors(pivot, lastPivot).divideScalar(span)
    for (let left = span; left > 1e-6; left -= STEP) {
      const h = Math.min(STEP, left)
      velocity.y -= GRAVITY * h
      velocity.sub(carried).multiplyScalar(Math.exp(-damping * h)).add(carried)
      at.copy(lastPivot).addScaledVector(carried, h)
      lastPivot.copy(at)
      arm.copy(bob).addScaledVector(velocity, h).sub(at).setLength(length).add(at)
      velocity.subVectors(arm, bob).divideScalar(h)
      bob.copy(arm)
    }
  }

  /** 揺れに合わせた向き。yaw は持ち主の水平角 */
  rotation (yaw: number, out: Quaternion): Quaternion {
    return out.setFromUnitVectors(DOWN, this.arm.subVectors(this.bob, this.lastPivot).normalize()).multiply(this.turn.setFromAxisAngle(UP, yaw))
  }

  /** 次に持ったとき、真下に垂れた所から始める */
  release (): void {
    this.hanging = false
  }
}
