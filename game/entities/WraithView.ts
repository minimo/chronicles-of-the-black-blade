import { Color, Group, Quaternion, Vector3, type MeshStandardMaterial, type Object3D } from 'three'
import { WRAITH_ANIMATION as ANIMATION } from '../../data/foeAnimation'
import { WRAITH } from '../../data/wraith'
import { Inertia } from '../animation/Inertia'
import type { MotionSet } from '../animation/MotionSet'
import { Pose } from '../animation/Pose'
import { clamp, damp, smoothstep } from '../core/math'
import { patch } from '../rendering/shaderPatch'
import { NOISE } from '../world/surfaceMaterials'
import type { EnemyPose } from './Enemy'
import { FoeModel, type EnemyView } from './EnemyView'
import { hitTime } from './QuadrupedView'

const GLOW = new Color(0x8fd0ff)
const X_AXIS = new Vector3(1, 0, 0)
const Z_AXIS = new Vector3(0, 0, 1)

interface Spirit {
  /** 溶けて消えている割合 */
  uDissolve: { value: number }
  /** 魔力を溜めている強さ */
  uPower: { value: number }
  uTime: { value: number }
  uGlow: { value: Color }
}

/** 縁が青白く透け、消えるときは燃え残りのように崩れる */
function makeSpectral (material: MeshStandardMaterial, uniforms: Spirit): void {
  material.color.multiplyScalar(0.72)
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = patch(shader.vertexShader, '#include <common>', '#include <common>\nvarying vec3 vBody;')
    shader.vertexShader = patch(shader.vertexShader, '#include <begin_vertex>', '#include <begin_vertex>\nvBody = position;')
    shader.fragmentShader = patch(shader.fragmentShader, '#include <common>', `#include <common>
      varying vec3 vBody;
      uniform float uDissolve;
      uniform float uPower;
      uniform float uTime;
      uniform vec3 uGlow;
      ${NOISE}
      float spiritEdge;`)
    shader.fragmentShader = patch(shader.fragmentShader, '#include <map_fragment>', `#include <map_fragment>
      {
        vec2 place = vec2(vBody.x + vBody.z * 0.7, vBody.y);
        float grain = softNoise(place * 9.0) * 0.6 + softNoise(place * 23.0) * 0.4;
        // 裾は霧に溶け、消えるときは全身が下から崩れる
        float hem = smoothstep(0.42, 0.02, vBody.y) * (0.6 + 0.4 * softNoise(vec2(place.x * 5.0, uTime * 0.8)));
        float gone = max(hem, uDissolve * 1.25 + (1.0 - clamp(vBody.y / 1.9, 0.0, 1.0)) * uDissolve * 0.5);
        if (grain < gone) discard;
        spiritEdge = smoothstep(0.12, 0.0, grain - gone) * step(0.01, uDissolve + hem);
      }`)
    shader.fragmentShader = patch(shader.fragmentShader, '#include <emissivemap_fragment>', `
      {
        float rim = pow(clamp(1.0 - abs(dot(normalize(vViewPosition), normal)), 0.0, 1.0), 2.6);
        float vein = smoothstep(0.62, 0.8, softNoise(vec2(vBody.x * 6.0, vBody.y * 4.0 - uTime * 0.7)));
        totalEmissiveRadiance += uGlow * (rim * (0.55 + uPower * 1.6) + spiritEdge * 1.3 + vein * (0.05 + uPower * 0.5));
      }`)
  }
  material.customProgramCacheKey = () => 'spectral'
}

/** 亡霊の見た目。地面から浮き、裾の布が動きに遅れて付いてくる */
export class WraithView implements EnemyView {
  readonly object = new Group()
  private readonly model: FoeModel | null = null
  private readonly shroud: Object3D | null = null
  private readonly pose: Pose
  private readonly inertia: Inertia
  private readonly spirit: Spirit = { uDissolve: { value: 0 }, uPower: { value: 0 }, uTime: { value: 0 }, uGlow: { value: GLOW } }
  private readonly velocity = new Vector3()
  private readonly trail = new Vector3()
  private readonly previous = new Vector3()
  private readonly turn = new Quaternion()
  private readonly roll = new Quaternion()
  private readonly rest = new Quaternion()
  private key = ''
  private lastStateTime = 0
  private started = false
  private time: number
  /** 現れてからの時間 */
  private present = 0
  private height = 0

  /** モデルを渡さなければ、姿勢の計算だけを行う。seed で漂う調子を個体ごとにずらす */
  constructor (private readonly motions: MotionSet, source?: Group, seed = 0) {
    this.time = seed * 7.3
    this.pose = new Pose(motions.bones.length)
    this.inertia = new Inertia(motions.bones.length)
    if (!source) return
    this.model = new FoeModel(source, motions, (material) => makeSpectral(material, this.spirit))
    this.object.add(this.model.object)
    this.shroud = this.model.object.getObjectByName('Shroud') ?? null
    if (this.shroud) this.rest.copy(this.shroud.quaternion)
  }

  update (dt: number, wraith: EnemyPose): void {
    const { state, stateTime, position, yaw } = wraith
    this.time += dt
    this.present = state === 'dead' ? 0 : this.present + dt
    this.compose(dt, wraith)

    if (!this.started) {
      this.previous.copy(position)
      this.height = position.y
    }
    this.started = true
    if (dt > 0) {
      this.trail.copy(position).sub(this.previous).divideScalar(dt).clampLength(0, 8)
      this.previous.copy(position)
      this.velocity.lerp(this.trail, 1 - Math.exp(-5 * dt))
    }
    const { bob, lean, dissolve } = ANIMATION
    // 足で歩かないため、段差は滑らかに越える
    this.height = damp(this.height, position.y, 6, dt)
    const alive = state !== 'dead'
    this.object.position.set(position.x, this.height + WRAITH.hover + (alive ? Math.sin(this.time * bob.speed) * bob.height : 0), position.z)
    const ahead = this.velocity.x * Math.sin(yaw) + this.velocity.z * Math.cos(yaw)
    const aside = this.velocity.x * Math.cos(yaw) - this.velocity.z * Math.sin(yaw)
    this.object.rotation.set(clamp(ahead * lean, -0.25, 0.25), yaw, clamp(-aside * lean, -0.2, 0.2), 'YXZ')

    const gone = alive ? 1 - smoothstep(0, dissolve.appear, this.present) : smoothstep(dissolve.from, dissolve.to, stateTime)
    this.object.visible = gone < 1
    this.spirit.uDissolve.value = gone
    this.spirit.uTime.value = this.time
    this.spirit.uPower.value = damp(this.spirit.uPower.value, this.powerOf(wraith), 9, dt)
    this.model?.apply(this.pose)
    this.model?.flash(wraith.sinceHit, ANIMATION.flash)
    this.hangShroud(ahead, aside)
  }

  dispose (): void {
    this.model?.dispose()
    this.object.removeFromParent()
  }

  private powerOf ({ state, move, stateTime }: EnemyPose): number {
    if (state !== 'attack') return 0
    const release = move === 'cast' ? WRAITH.cast.release : WRAITH.burst.activeFrom
    return stateTime < release ? stateTime / release : Math.max(0, 1 - (stateTime - release) * 2.5)
  }

  private compose (dt: number, { state, stateTime, stateLimit, move }: EnemyPose): void {
    const { motions, pose, inertia } = this
    let key = 'idle'
    let blend: keyof typeof ANIMATION.blend = 'move'
    if (state === 'attack') [key, blend] = [move, 'attack']
    else if (state === 'stagger' || state === 'reel') [key, blend] = ['hurt', 'stagger']
    else if (state === 'dead') key = blend = 'dead'
    const time = key === 'idle' ? this.time : key === 'hurt' ? hitTime(stateTime, stateLimit, 0.2, motions.clip('hurt').duration) : stateTime
    motions.sample(key, time, pose)
    if (key !== this.key || (key !== 'idle' && stateTime < this.lastStateTime)) {
      inertia.begin(pose, ANIMATION.blend[blend], ANIMATION.maxCarrySpeed)
    }
    this.key = key
    this.lastStateTime = stateTime
    inertia.apply(pose, dt)
  }

  /** 腰布を腰の位置から真下へ垂らし、進む向きの後ろへなびかせる */
  private hangShroud (ahead: number, aside: number): void {
    const { shroud } = this
    if (!shroud) return
    const { trail, maxAngle } = ANIMATION.shroud
    const hips = shroud.parent!.getObjectByName('Hips')
    if (hips) shroud.position.copy(hips.position)
    const sway = Math.sin(this.time * 1.1) * 0.05
    this.turn.setFromAxisAngle(X_AXIS, clamp(ahead * trail + sway, -maxAngle, maxAngle))
    this.roll.setFromAxisAngle(Z_AXIS, clamp(-aside * trail + Math.cos(this.time * 0.83) * 0.04, -maxAngle, maxAngle))
    // モデルの前後左右の軸で回すため、骨の親の向きを打ち消してから掛ける
    const parent = shroud.parent!.getWorldQuaternion(PARENT)
    const model = this.object.getWorldQuaternion(MODEL).invert().multiply(parent)
    shroud.quaternion.copy(model).invert().multiply(this.turn.multiply(this.roll)).multiply(model).multiply(this.rest)
  }
}

const PARENT = new Quaternion()
const MODEL = new Quaternion()
