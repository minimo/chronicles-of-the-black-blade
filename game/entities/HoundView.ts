import type { Group } from 'three'
import { HOUND } from '../../data/hound'
import { FOOT_HEIGHTS } from '../../data/heroAnimation'
import { HOUND_ANIMATION as ANIMATION } from '../../data/houndAnimation'
import type { MotionSet } from '../animation/MotionSet'
import { clamp, damp, lerp, smoothstep } from '../core/math'
import { patch } from '../rendering/shaderPatch'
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

export function jawOpening ({ state, stateTime }: Pick<EnemyPose, 'state' | 'stateTime'>): number {
  if (state === 'attack') {
    const { windup, activeTo } = HOUND.attack
    return smoothstep(windup - ANIMATION.jaw.prepare, windup, stateTime)
      * (1 - smoothstep(activeTo - ANIMATION.jaw.snap, activeTo, stateTime))
  }
  if (state === 'chase') return 0.22 + 0.07 * Math.sin(stateTime * 13)
  return state === 'alert' || state === 'circle' ? 0.12 : 0
}

/** 基準姿勢の口角を軸に下顎だけを回す。上下の唇を結ぶ面を口の内側にする */
const OPEN_JAW = `
  float seam = 0.658 - 0.032 * smoothstep(0.504, 0.595, position.z);
  float lower = (1.0 - smoothstep(-0.006, 0.003, position.y - seam))
    * smoothstep(0.485, 0.523, position.z) * smoothstep(0.54, 0.60, position.y);
  float angle = uJaw * lower * ${ANIMATION.jaw.angle};
  vec2 hinge = vec2(0.653, 0.498);
  transformed.yz = hinge + mat2(cos(angle), sin(angle), -sin(angle), cos(angle)) * (position.yz - hinge);
  vMouth = vec2(lower, position.z);`

const INSIDE = `
  float inside = smoothstep(0.01, 0.16, vMouth.x) * (1.0 - smoothstep(0.80, 0.99, vMouth.x))
    * smoothstep(0.505, 0.53, vMouth.y) * smoothstep(0.0, 0.45, uJaw);
  vec3 throat = mix(vec3(0.018, 0.003, 0.003), vec3(0.15, 0.031, 0.024), smoothstep(0.52, 0.88, vMouth.x));
  float fang = 1.0 - smoothstep(0.85, 1.05, abs(vMouth.y - 0.577 + vMouth.x * 0.009) / 0.007 + vMouth.x * 1.75);
  throat = mix(throat, vec3(0.76, 0.64, 0.46), fang);
  diffuseColor.rgb = mix(diffuseColor.rgb, throat, inside);`

/** 野犬の見た目 */
export class HoundView extends QuadrupedView {
  private slope = 0
  private readonly jaw = { value: 0 }

  constructor (motions: MotionSet, source?: Group, footing?: Footing) {
    super(motions, RIG, ANIMATION, source, footing, (material) => { material.roughness = 1 })
    for (const material of this.model?.materials ?? []) {
      material.customProgramCacheKey = () => 'hound-jaw'
      material.onBeforeCompile = (shader) => {
        shader.uniforms.uJaw = this.jaw
        const common = '#include <common>\nuniform float uJaw;\nvarying vec2 vMouth;'
        shader.vertexShader = patch(shader.vertexShader, '#include <common>', common)
        shader.vertexShader = patch(shader.vertexShader, '#include <begin_vertex>', '#include <begin_vertex>' + OPEN_JAW)
        shader.fragmentShader = patch(shader.fragmentShader, '#include <common>', common)
        shader.fragmentShader = patch(shader.fragmentShader, '#include <map_fragment>', '#include <map_fragment>' + INSIDE)
      }
    }
  }

  override update (dt: number, hound: EnemyPose): void {
    super.update(dt, hound)
    this.jaw.value = damp(this.jaw.value, jawOpening(hound), ANIMATION.jaw.damping, dt)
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
