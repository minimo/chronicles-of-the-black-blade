import { Quaternion, Vector3 } from 'three'
import { clamp } from '../core/math'
import { Pose } from './Pose'

const q = new Quaternion()
const q2 = new Quaternion()
const v = new Vector3()

function toVector (rotation: Quaternion, out: Vector3): Vector3 {
  const sign = rotation.w < 0 ? -1 : 1
  const sine = Math.hypot(rotation.x, rotation.y, rotation.z)
  const angle = 2 * Math.atan2(sine, rotation.w * sign)
  return out.set(rotation.x, rotation.y, rotation.z).multiplyScalar(sine > 1e-6 ? (angle / sine) * sign : 2 * sign)
}

function fromVector (vector: Vector3, out: Quaternion): Quaternion {
  const angle = vector.length()
  const scale = angle > 1e-6 ? Math.sin(angle / 2) / angle : 0.5
  return out.set(vector.x * scale, vector.y * scale, vector.z * scale, Math.cos(angle / 2)).normalize()
}

/**
 * 動きの切り替え。
 * 二つの動きを重ねて溶かすのではなく、切り替えた瞬間の姿勢の差と動きの勢いを、決めた時間でなめらかに 0 へ減らす。
 * 途中で何度切り替わっても飛ばず、振り抜いた腕の勢いも次の動きへ引き継がれる。
 */
export class Inertia {
  private readonly shown: Pose
  private readonly before: Pose
  private readonly offsets: Vector3[]
  private readonly speeds: Vector3[]
  private readonly rootOffset = new Vector3()
  private readonly rootSpeed = new Vector3()
  private elapsed = Infinity
  private duration = 1
  private lastDt = 1 / 60
  private started = false

  constructor (bones: number) {
    this.shown = new Pose(bones)
    this.before = new Pose(bones)
    this.offsets = Array.from({ length: bones }, () => new Vector3())
    this.speeds = Array.from({ length: bones }, () => new Vector3())
  }

  /** 直前まで見えていた姿勢から target へ、duration 秒でつなぎ始める */
  begin (target: Pose, duration: number, maxSpeed: number): void {
    if (!this.started) return
    this.duration = duration
    this.elapsed = 0
    const { shown, before, lastDt } = this
    for (let i = 0; i < shown.bones; i++) {
      const at = i * 4
      q.fromArray(shown.rotations, at)
      toVector(q2.fromArray(target.rotations, at).invert().premultiply(q), this.offsets[i]!)
      toVector(q2.fromArray(before.rotations, at).invert().premultiply(q), this.speeds[i]!)
        .divideScalar(lastDt).clampLength(0, maxSpeed)
    }
    this.rootOffset.subVectors(shown.root, target.root)
    this.rootSpeed.subVectors(shown.root, before.root).divideScalar(lastDt).clampLength(0, 2)
  }

  /** apply の後に姿勢を直したら呼ぶ。次の切り替えを、実際に見えている姿勢から始める */
  correct (pose: Pose): void {
    this.shown.copy(pose)
  }

  /** pose に残っている差を加え、画面に出す姿勢にする */
  apply (pose: Pose, dt: number): void {
    this.elapsed += dt
    const s = clamp(this.elapsed / this.duration, 0, 1)
    if (s < 1) {
      // 両端で速度と加速度がつながる5次曲線
      const s3 = s * s * s
      const remain = 1 - s3 * (10 - 15 * s + 6 * s * s)
      const carry = (s - s3 * (6 - 8 * s + 3 * s * s)) * this.duration
      for (let i = 0; i < pose.bones; i++) {
        v.copy(this.offsets[i]!).multiplyScalar(remain).addScaledVector(this.speeds[i]!, carry)
        q.fromArray(pose.rotations, i * 4).premultiply(fromVector(v, q2)).toArray(pose.rotations, i * 4)
      }
      pose.root.addScaledVector(this.rootOffset, remain).addScaledVector(this.rootSpeed, carry)
    }
    if (dt <= 0) return
    this.before.copy(this.started ? this.shown : pose)
    this.shown.copy(pose)
    this.lastDt = dt
    this.started = true
  }
}
