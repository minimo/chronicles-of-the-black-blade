import type { Group } from 'three'
import { HOUND } from '../../data/hound'
import { HOUND_ANIMATION as ANIMATION } from '../../data/houndAnimation'
import type { MotionSet } from '../animation/MotionSet'
import { lerp, smoothstep } from '../core/math'
import type { EnemyPose } from './Enemy'
import { hitTime, QuadrupedView, type Act } from './QuadrupedView'

const RIG = {
  legs: ['frontL', 'frontR', 'hindL', 'hindR'].map((leg) => [`${leg}_upper`, `${leg}_lower`, `${leg}_cannon`] as const),
  chest: 'chest', pelvis: 'pelvis', neck: 'neck', head: 'head'
}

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
  constructor (motions: MotionSet, source?: Group) {
    super(motions, RIG, ANIMATION, source, (material) => { material.roughness = 1 })
  }

  override update (dt: number, hound: EnemyPose): void {
    super.update(dt, hound)
    const sinking = hound.state === 'dead' ? smoothstep(HOUND.corpseTime, HOUND.corpseTime + 1.5, hound.stateTime) : 0
    this.object.visible = sinking < 1
    this.object.position.y -= sinking * 0.6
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
