import type { Walker } from '../../data/audio'
import { FootSensor, type FootHeights } from '../animation/FootSensor'
import type { GroundHeight } from '../animation/GroundFit'
import type { Skeleton } from '../animation/Skeleton'
import type { Footfall } from '../systems/SoundSystem'
import type { Vec3 } from '../types'

/** 見た目と地面との接点。渡さなければ、平らな地面に立つものとして姿勢だけを計算する */
export interface Footing {
  groundHeight: GroundHeight
  onStep: (footfall: Footfall) => void
}

/** 足が着いた瞬間を、ワールド座標の足音として知らせる */
export class Footsteps {
  private readonly sensor: FootSensor

  constructor (
    private readonly skeleton: Skeleton, private readonly walker: Walker, private readonly feet: readonly (readonly number[])[],
    heights: FootHeights, private readonly footing: Footing
  ) {
    this.sensor = new FootSensor(skeleton, feet, heights)
  }

  /** skeleton は、地面に合わせる前の、平らな地面での姿勢にしておく */
  update (position: Vec3, yaw: number, force: number): void {
    for (const foot of this.sensor.read()) {
      const { x, z } = this.skeleton.positions[this.feet[foot]![0]!]!
      this.footing.onStep({
        walker: this.walker, force,
        position: { x: position.x + Math.cos(yaw) * x + Math.sin(yaw) * z, y: position.y, z: position.z - Math.sin(yaw) * x + Math.cos(yaw) * z }
      })
    }
  }

  reset (): void {
    this.sensor.reset()
  }
}
