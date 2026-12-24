import type { Group } from 'three'
import { HOUND } from '../../data/hound'
import { FOOT_HEIGHTS } from '../../data/heroAnimation'
import { HOUND_ANIMATION as ANIMATION } from '../../data/houndAnimation'
import type { MotionSet } from '../animation/MotionSet'
import { clamp, damp, lerp, smoothstep } from '../core/math'
import type { EnemyPose } from './Enemy'
import type { Footing } from './Footing'
import { hitTime, QuadrupedView, type Act } from './QuadrupedView'

const RIG = {
  legs: ['frontL', 'frontR', 'hindL', 'hindR'].map((leg) => [`${leg}_upper`, `${leg}_lower`, `${leg}_cannon`] as const),
  chest: 'chest', pelvis: 'pelvis', neck: 'neck', head: 'head',
  steps: { walker: 'hound', toes: ['frontL_paw', 'frontR_paw', 'hindL_paw', 'hindR_paw'], heights: FOOT_HEIGHTS.hound, fullStride: 6 }
} as const

function reelTime (stateTime: number): number {
  const keys = ANIMATION.reel
  const next = keys.findIndex(([time]) => time > stateTime)
  if (next <= 0) return keys.at(-1)![1]
  const [from, a] = keys[next - 1]!
  const [to, b] = keys[next]!
  return lerp(a, b, smoothstep(from, to, stateTime))
}

/** 野犬の見た目 */
export class HoundView extends QuadrupedView {
  private slope = 0

  constructor (motions: MotionSet, source?: Group, footing?: Footing) {
    super(motions, RIG, ANIMATION, source, footing, (material) => { material.roughness = 1 })
  }

  override update (dt: number, hound: EnemyPose): void {
    super.update(dt, hound)
    const sinking = hound.state === 'dead' ? smoothstep(HOUND.corpseTime, HOUND.corpseTime + 1.5, hound.stateTime) : 0
    this.object.visible = sinking < 1
    this.object.position.y -= sinking * 0.6
    this.followSlope(dt, hound)
  }

  /** 前足と後ろ足の下の高さの差から、体を坂に沿わせる */
  private followSlope (dt: number, { position: { x, y, z }, yaw }: EnemyPose): void {
    if (!this.footing) return
    const { reach, above, max, damping } = ANIMATION.slope
    const heightAt = (ahead: number) => {
      const height = this.footing!.groundHeight(x + Math.sin(yaw) * ahead, z + Math.cos(yaw) * ahead, y + above)
      return height === null || Math.abs(height - y) > above ? y : height
    }
    this.slope = damp(this.slope, clamp(Math.atan2(heightAt(-reach) - heightAt(reach), reach * 2), -max, max), damping, dt)
    this.object.rotation.x = this.slope
  }

  protected actOf ({ state, stateTime, stateLimit, hitFromLeft }: EnemyPose): Act | null {
    if (state === 'attack') return { clip: 'attack', time: stateTime, blend: 'attack' }
    if (state === 'dead') return { clip: 'dead', time: stateTime, blend: 'dead' }
    if (state === 'reel') return { clip: 'dead', time: reelTime(stateTime), blend: 'stagger' }
    if (state !== 'stagger') return null
    const clip = hitFromLeft ? 'hitLeft' : 'hitRight'
    return { clip, time: hitTime(stateTime, stateLimit, ANIMATION.hit.peak, this.motions.clip(clip).duration), blend: 'stagger' }
  }

  protected isStalking ({ state }: EnemyPose): boolean {
    return state === 'circle' || state === 'alert'
  }

  protected isLoose ({ state, stateTime }: EnemyPose): boolean {
    // 飛びかかった後は、噛みつく演技をそのまま見せる
    return state !== 'dead' && state !== 'stagger' && state !== 'reel' && !(state === 'attack' && stateTime > HOUND.attack.windup)
  }
}
