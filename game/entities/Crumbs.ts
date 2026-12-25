import { BoxGeometry, Color, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, Vector3 } from 'three'
import { CRUMBS } from '../../data/villagerAnimation'
import type { Vec3 } from '../types'

interface Crumb {
  position: Vector3
  velocity: Vector3
  spin: Quaternion
  size: number
  floor: number
  life: number
}

export type CrumbKind = 'grain' | 'chip' | 'clod'

const GRAVITY = 9.8

/** 撒いた餌、薪の木屑、掘り返した土の粒 */
export class Crumbs {
  readonly object = new InstancedMesh(new BoxGeometry(1, 0.6, 1.4), new MeshStandardMaterial({ roughness: 0.95 }), CRUMBS.pool)
  private readonly crumbs: Crumb[]
  private next = 0
  private readonly matrix = new Matrix4()
  private readonly scale = new Vector3()
  private readonly color = new Color()

  constructor () {
    this.crumbs = Array.from({ length: CRUMBS.pool }, () => ({
      position: new Vector3(), velocity: new Vector3(), spin: new Quaternion(), size: 0, floor: 0, life: 0
    }))
    this.crumbs.forEach((_, i) => this.object.setColorAt(i, this.color.set(0xffffff)))
    this.object.frustumCulled = false
  }

  /** at から yaw の向きへ放つ。floor は落ちる地面の高さ */
  throw (kind: CrumbKind, at: Vec3, yaw: number, floor: number): void {
    const { count, color, size, forward, up, spread } = CRUMBS[kind]
    for (let i = 0; i < count; i++) {
      const crumb = this.crumbs[this.next]!
      const angle = Math.random() * Math.PI * 2
      const aside = Math.random() * spread
      crumb.position.set(at.x, at.y, at.z)
      crumb.velocity.set(
        Math.sin(yaw) * forward + Math.sin(angle) * aside, up * (0.5 + Math.random() * 0.8), Math.cos(yaw) * forward + Math.cos(angle) * aside
      )
      crumb.spin.random()
      crumb.size = size * (0.6 + Math.random() * 0.8)
      crumb.floor = floor
      crumb.life = CRUMBS.life
      this.object.setColorAt(this.next, this.color.set(color).multiplyScalar(0.7 + Math.random() * 0.5))
      this.next = (this.next + 1) % this.crumbs.length
    }
    this.object.instanceColor!.needsUpdate = true
  }

  update (dt: number): void {
    let alive = false
    this.crumbs.forEach((crumb, i) => {
      const { position, velocity } = crumb
      if (crumb.life > 0) {
        alive = true
        if (position.y > crumb.floor) {
          velocity.y -= GRAVITY * dt
          position.addScaledVector(velocity, dt)
          position.y = Math.max(crumb.floor, position.y)
        } else crumb.life -= dt
      }
      this.scale.setScalar(crumb.life > 0 ? crumb.size * Math.min(1, crumb.life * 3) : 0)
      this.object.setMatrixAt(i, this.matrix.compose(position, crumb.spin, this.scale))
    })
    this.object.visible = alive
    this.object.instanceMatrix.needsUpdate = true
  }

  dispose (): void {
    this.object.geometry.dispose()
    ;(this.object.material as MeshStandardMaterial).dispose()
    this.object.dispose()
  }
}
