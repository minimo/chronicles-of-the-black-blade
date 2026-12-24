import { Frustum, Matrix4, Sphere, Vector3, type PerspectiveCamera } from 'three'
import { RENDERING } from '../../data/rendering'
import type { Vec3 } from '../types'

/** 足元から見た、体の中心の高さ (m) */
const CENTER = 1

/** 画面か、主人公の周りの影の範囲に入っているかを調べる。どちらにも出ない人物は、姿勢の計算ごと省く */
export class ViewRange {
  private readonly frustum = new Frustum()
  private readonly bounds = new Sphere(new Vector3(), 1)
  private readonly matrix = new Matrix4()
  private focus: Vec3 = { x: 0, y: 0, z: 0 }

  constructor (private readonly distance: number) {}

  aim (camera: PerspectiveCamera, focus: Vec3): void {
    this.focus = focus
    this.frustum.setFromProjectionMatrix(this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
  }

  includes ({ x, y, z }: Vec3, radius: number): boolean {
    const away = Math.hypot(x - this.focus.x, z - this.focus.z)
    if (away < RENDERING.shadow.halfExtent + radius) return true
    this.bounds.center.set(x, y + CENTER, z)
    this.bounds.radius = radius
    return away < this.distance && this.frustum.intersectsSphere(this.bounds)
  }
}
