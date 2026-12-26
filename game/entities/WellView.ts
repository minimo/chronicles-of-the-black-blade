import { CylinderGeometry, Group, Mesh, MeshStandardMaterial, Vector3 } from 'three'
import { WELL } from '../../data/villagerAnimation'
import { moveToward } from '../core/math'
import type { Vec3 } from '../types'
import type { Well } from '../world/worldLayout'
import type { ToolShapes } from './HandTools'

/** 水を汲んでいる人の両手と、汲み始めてからの時間 */
export interface Drawer {
  hands: readonly [Vector3, Vector3]
  time: number
}

const UP = new Vector3(0, 1, 0)

/** 1つの井戸の釣瓶と縄。汲む人が縄を引いた分だけ、桶が上がる */
class Bucket {
  readonly object = new Group()
  private readonly pail: Group
  private readonly ropes: Mesh[]
  /** 上がりきった所から下がっている長さ */
  private depth = 0
  private readonly before = [0, 0]
  private drawn = false
  private readonly top: Vector3
  private readonly handle = new Vector3()
  private readonly end = new Vector3()

  constructor (readonly well: Well, shapes: ToolShapes, rope: CylinderGeometry, material: MeshStandardMaterial) {
    this.top = new Vector3(well.pulley.x, well.pulley.y, well.pulley.z)
    this.pail = shapes.copy('well_pail')
    this.pail.rotation.y = well.yaw
    this.ropes = [0, 1, 2, 3].map(() => new Mesh(rope, material))
    this.object.add(this.pail, ...this.ropes)
  }

  update (dt: number, drawer: Drawer | null): void {
    if (drawer) this.pull(dt, drawer)
    else this.depth = moveToward(this.depth, 0, WELL.rewind * dt)
    this.drawn = drawer !== null
    const { handle, top } = this
    handle.copy(top)
    handle.y -= WELL.hang + this.depth
    this.pail.position.copy(handle)
    this.stretch(0, top, handle)
    this.ropes.forEach((rope, i) => { rope.visible = i === 0 || drawer !== null })
    if (!drawer) return
    const [upper, lower] = drawer.hands[0].y > drawer.hands[1].y ? drawer.hands : [drawer.hands[1], drawer.hands[0]]
    this.stretch(1, top, upper)
    this.stretch(2, upper, lower)
    this.end.copy(lower).y -= WELL.rope.tail
    this.stretch(3, lower, this.end)
  }

  /** 初めに底まで下ろし、その後は手が下がった分だけ引き上げる */
  private pull (dt: number, { hands, time }: Drawer): void {
    const lowering = time < WELL.lowered
    if (lowering) this.depth = Math.min(WELL.depth, this.depth + WELL.lowering * dt)
    hands.forEach(({ y }, i) => {
      if (this.drawn && !lowering) this.depth = Math.max(0, this.depth - Math.max(0, this.before[i]! - y))
      this.before[i] = y
    })
  }

  private stretch (index: number, from: Vector3, to: Vector3): void {
    const rope = this.ropes[index]!
    rope.position.lerpVectors(from, to, 0.5)
    rope.scale.y = Math.max(0.001, from.distanceTo(to))
    rope.quaternion.setFromUnitVectors(UP, this.end.subVectors(from, to).normalize())
  }
}

/** 集落の井戸の釣瓶 */
export class WellView {
  readonly object = new Group()
  private readonly rope = new CylinderGeometry(WELL.rope.radius, WELL.rope.radius, 1, 6)
  private readonly material = new MeshStandardMaterial({ color: WELL.rope.color, roughness: 0.95 })
  private readonly buckets: Bucket[]

  constructor (wells: readonly Well[], shapes: ToolShapes) {
    this.buckets = wells.map((well) => new Bucket(well, shapes, this.rope, this.material))
    for (const { object } of this.buckets) this.object.add(object)
  }

  update (dt: number, eye: Vec3, drawers: readonly Drawer[]): void {
    for (const bucket of this.buckets) {
      const { x, z } = bucket.well.position
      const near = Math.hypot(x - eye.x, z - eye.z) < WELL.range
      bucket.object.visible = near
      if (near) bucket.update(dt, drawers.find(({ hands: [hand] }) => Math.hypot(hand.x - x, hand.z - z) < 2) ?? null)
    }
  }

  dispose (): void {
    this.rope.dispose()
    this.material.dispose()
  }
}
