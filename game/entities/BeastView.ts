import type { Group } from 'three'
import { BEAST_ANIMATION as ANIMATION } from '../../data/foeAnimation'
import { FOOT_HEIGHTS } from '../../data/heroAnimation'
import type { Gait } from '../animation/Locomotion'
import type { MotionSet } from '../animation/MotionSet'
import { damp } from '../core/math'
import type { BeastPose } from './Beast'
import type { EnemyPose } from './Enemy'
import type { Footing } from './Footing'
import { QuadrupedView, type Act } from './QuadrupedView'

const RIG = {
  legs: ['frontUprL frontLwrL frontHorselinkL', 'frontUprR frontLwrR frontHorselinkR', 'rearUprL rearLwrL rearHorselinkL', 'rearUprR rearLwrR rearHorselinkR']
    .map((names) => names.split(' ') as [string, string, string]),
  chest: 'spine_04', pelvis: 'hips', neck: 'neck_01', head: 'head',
  steps: { walker: 'beast', toes: ['frontToeL', 'frontToeR', 'rearToeL', 'rearToeR'], heights: FOOT_HEIGHTS.beast, fullStride: 9 }
} as const

/** 状態と同じ名前の演技を持つ状態 */
const ACTS: Partial<Record<EnemyPose['state'], { clip: string, blend: Act['blend'] }>> = {
  alert: { clip: 'roar', blend: 'attack' },
  chargeReady: { clip: 'chargeReady', blend: 'attack' },
  chargeStop: { clip: 'chargeStop', blend: 'stagger' },
  stagger: { clip: 'flinch', blend: 'stagger' },
  reel: { clip: 'flinch', blend: 'stagger' },
  topple: { clip: 'topple', blend: 'stagger' },
  dead: { clip: 'dead', blend: 'dead' }
}

/** 天秤喰いの見た目。巨体を地面の傾きに沿わせる */
export class BeastView extends QuadrupedView {
  private slope = 0

  constructor (motions: MotionSet, source?: Group, footing?: Footing) {
    super(motions, RIG, ANIMATION, source, footing)
  }

  override update (dt: number, beast: EnemyPose): void {
    super.update(dt, beast)
    this.slope = damp(this.slope, (beast as BeastPose).slope, 8, dt)
    this.object.rotation.x = this.slope
  }

  protected actOf ({ state, stateTime, move }: EnemyPose): Act | null {
    if (state === 'attack') return { clip: move, time: stateTime, blend: 'attack' }
    const act = ACTS[state]
    return act ? { ...act, time: stateTime } : null
  }

  protected override gaitsOf ({ state }: EnemyPose): readonly Gait[] {
    return state === 'charge' ? ANIMATION.gaits : ANIMATION.walking
  }

  protected isStalking ({ state }: EnemyPose): boolean {
    return state === 'chase'
  }

  protected isLoose ({ state }: EnemyPose): boolean {
    return state === 'idle' || state === 'patrol' || state === 'chase'
  }
}
