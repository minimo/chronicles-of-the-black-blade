import { CatmullRomCurve3, Group, Matrix4, Mesh, MeshStandardMaterial, Quaternion, TubeGeometry, Vector3, type Material } from 'three'
import type { Tool } from '../../data/routines'
import { HAND_TOOLS } from '../../data/villagerAnimation'
import type { GroundHeight } from '../animation/GroundFit'
import type { MotionSet } from '../animation/MotionSet'
import { clamp, damp, moveToward, smoothstep } from '../core/math'
import type { ModelPart } from '../rendering/AssetLibrary'
import { mergeParts } from '../world/buildingMaterials'
import { Pendulum } from './Pendulum'
import type { VillagerPose } from './Villager'
import type { VillagerView } from './VillagerView'

const SIDE = new Vector3(1, 0, 0)
const UP = new Vector3(0, 1, 0)
const SIDES = ['Left', 'Right'] as const

/** 手に持つ物の形。材質と頂点は、全員で使い回す */
export class ToolShapes {
  private readonly shapes: Record<string, Group>
  private readonly water = new MeshStandardMaterial({ color: 0x8a9ea8, roughness: 0.1, transparent: true, opacity: 0.45, depthWrite: false })

  constructor (structures: Record<string, ModelPart[]>, materials: Record<string, Material>) {
    this.shapes = Object.fromEntries(['hoe', 'axe', 'pail', 'pail_water', 'basket', 'hay', 'blanket', 'well_pail'].map((name) => {
      const parts = structures[name]
      if (!parts) throw new Error(`素材がありません: ${name}`)
      const group = new Group()
      group.add(...mergeParts(parts.map(({ geometry, material }) => ({ name: material.name, geometry: geometry.clone() })), materials))
      return [name, group]
    }))
    // 縁から落ちる水の筋。高さ 1、先までの距離 1 で作り、使うときに伸ばす
    const fall = new CatmullRomCurve3([0, 0.15, 0.4, 0.7, 1].map((t) => new Vector3(0, -t, Math.sqrt(t))))
    this.shapes.stream = new Group().add(new Mesh(new TubeGeometry(fall, 12, 0.022, 6), this.water))
  }

  /** 頂点と材質を共用する複製 */
  copy (name: string): Group {
    return this.shapes[name]!.clone()
  }

  dispose (): void {
    for (const group of Object.values(this.shapes)) group.traverse((node) => { if (node instanceof Mesh) (node as Mesh).geometry.dispose() })
    this.water.dispose()
  }
}

/** 1人の住人が手に持つ道具。仕事の間は使う形に、歩く間は提げる形に持ち替える */
export class HandTools {
  readonly object = new Group()
  /** 道具の先。刃や、餌を放る手の位置 */
  readonly tip = new Vector3()
  /** 槌は体に作り付けなので、ここには含めない */
  private readonly held = new Map<Tool, Group>()
  private readonly water: Group
  private readonly stream: Group
  private readonly blanket: Group
  private current: Tool | null = null
  /** 手に取り終えた割合 */
  private taken = 0
  private using = 0
  private lowered = 0
  private tilt = 0
  private covered = 0
  private readonly swing = new Pendulum(HAND_TOOLS.hanging.length, HAND_TOOLS.hanging.damping)
  private readonly bones: Record<(typeof SIDES)[number], number>
  /** 両手の握りの中心。ワールド座標 */
  private readonly grips = { Left: new Vector3(), Right: new Vector3() }
  private readonly turn = new Quaternion()
  private readonly rotation = new Quaternion()
  private readonly carried = new Quaternion()
  private readonly lean = new Quaternion()
  private readonly shaft = new Vector3()
  private readonly blade = new Vector3()
  private readonly across = new Vector3()
  private readonly spot = new Vector3()
  private readonly basis = new Matrix4()

  /** bulk は、体の厚みに合わせた毛布の高さの倍率 */
  constructor (
    shapes: ToolShapes, private readonly motions: MotionSet, tools: ReadonlySet<Tool>, private readonly bulk: number,
    private readonly groundHeight: GroundHeight
  ) {
    this.bones = { Left: motions.indexOf('LeftHand'), Right: motions.indexOf('RightHand') }
    for (const tool of tools) if (tool !== 'hammer') this.held.set(tool, shapes.copy(tool))
    this.water = shapes.copy('pail_water')
    this.stream = shapes.copy('stream')
    this.blanket = shapes.copy('blanket')
    this.held.get('pail')?.add(this.water)
    this.object.add(...this.held.values(), this.stream, this.blanket)
    for (const shape of this.object.children) shape.visible = false
  }

  /** 荷を両腕で抱えているか */
  get bearing (): boolean {
    return this.current === 'hay' && this.lowered < 0.5
  }

  /** view の姿勢を決めた後に呼ぶ */
  update (dt: number, view: VillagerView, pose: VillagerPose): void {
    const { takeUp } = HAND_TOOLS
    const wanted = pose.bedside || pose.tool === 'hammer' ? null : pose.tool
    if (wanted !== this.current) {
      this.taken = moveToward(this.taken, 0, dt / takeUp)
      if (this.taken === 0) this.pick(wanted)
    } else this.taken = moveToward(this.taken, 1, dt / takeUp)
    this.locate(view)
    this.cover(dt, pose)
    this.stream.visible = false
    const { current } = this
    if (!current || current === 'hammer') return
    const shape = this.held.get(current)!
    shape.visible = this.taken > 0
    shape.scale.setScalar(Math.max(0.001, smoothstep(0, 1, this.taken)))
    if (current === 'hoe' || current === 'axe') this.wield(dt, shape, current, pose)
    else if (current === 'hay') this.bear(dt, shape, pose)
    else this.hang(dt, shape, current, pose)
  }

  private pick (tool: Tool | null): void {
    if (this.current) this.held.get(this.current)!.visible = false
    this.current = tool
    this.using = this.lowered = this.tilt = 0
    this.swing.release()
  }

  private locate ({ skeleton, object }: VillagerView): void {
    object.updateMatrixWorld()
    for (const side of SIDES) {
      const bone = this.bones[side]
      this.grips[side].set(...this.motions.hands![side].grip).applyQuaternion(skeleton.turnOf(bone, this.turn)).add(skeleton.positions[bone]!)
      object.localToWorld(this.grips[side])
    }
    this.tip.copy(this.grips.Right)
  }

  /** 鍬と斧。使う間は両手の握りを結ぶ線に、歩く間は右手の握る向きに柄を合わせる */
  private wield (dt: number, shape: Group, tool: 'hoe' | 'axe', pose: VillagerPose): void {
    const { left, right, carry } = HAND_TOOLS.shafts[tool]
    const { grips, shaft, blade, across, rotation, carried, spot } = this
    this.using = damp(this.using, pose.activity === 'till' || pose.activity === 'chop' ? 1 : 0, HAND_TOOLS.regrip, dt)
    // 提げる: 刃を前にして、刃先を下へ向ける
    this.axisOf('Right', pose.yaw, shaft)
    if (shaft.x * Math.sin(pose.yaw) + shaft.z * Math.cos(pose.yaw) > 0) shaft.negate()
    blade.copy(UP).negate()
    this.orient(shaft, blade, carried)
    spot.copy(grips.Right).addScaledVector(shaft, -carry)
    // 使う: 刃は、柄を体の左右の軸で回した向きに付いている
    shaft.subVectors(grips.Left, grips.Right).multiplyScalar(Math.sign(left - right)).normalize()
    across.copy(SIDE).applyAxisAngle(UP, pose.yaw)
    blade.crossVectors(shaft, across)
    this.orient(shaft, blade, rotation)
    shape.position.copy(grips.Right).addScaledVector(shaft, -right).lerp(spot, 1 - this.using)
    shape.quaternion.copy(rotation).slerp(carried, 1 - this.using)
    this.tip.copy(shape.position)
  }

  /** 握る軸のワールド座標での向き。locate の直後に呼ぶ */
  private axisOf (side: (typeof SIDES)[number], yaw: number, out: Vector3): Vector3 {
    // locate の最後に読んだのは右手なので、turn はそのまま使える
    return out.set(...this.motions.hands![side].axis).applyQuaternion(this.turn).applyAxisAngle(UP, yaw).normalize()
  }

  /** 柄 (+Y) と刃 (-Z) の向きから、道具の向きを決める */
  private orient (shaft: Vector3, blade: Vector3, out: Quaternion): void {
    blade.addScaledVector(shaft, -blade.dot(shaft)).normalize().negate()
    this.across.crossVectors(shaft, blade)
    out.setFromRotationMatrix(this.basis.makeBasis(this.across, shaft, blade))
  }

  /** 桶は右手に、籠は左手に提げる。両手を使う仕事の間は、脇に置く */
  private hang (dt: number, shape: Group, tool: Exclude<Tool, 'hoe' | 'axe' | 'hay' | 'hammer'>, pose: VillagerPose): void {
    const { ground, pour } = HAND_TOOLS
    const { side, front, height } = ground[tool]
    const { activity, time, yaw } = pose
    const hand = tool === 'pail' ? this.grips.Right : this.grips.Left
    this.swing.update(dt, hand)
    this.swing.rotation(yaw, this.rotation)
    const busy = activity === 'draw' || activity === 'tend' || activity === 'pick'
    this.lowered = damp(this.lowered, busy ? 1 : 0, ground.easing, dt)
    this.place(pose, side, front, this.spot)
    this.spot.y += height
    shape.position.copy(hand).lerp(this.spot, this.lowered)
    shape.quaternion.copy(this.rotation).slerp(this.carried.setFromAxisAngle(UP, yaw), this.lowered)
    if (tool === 'basket') return
    const pouring = activity === 'pour' && time > pour.from && time < pour.to
    this.tilt = damp(this.tilt, pouring ? pour.tilt : 0, pour.easing, dt)
    shape.quaternion.multiply(this.lean.setFromAxisAngle(SIDE, this.tilt))
    // 手は桶の底を支え、口を前へ向ける
    const ahead = pour.ahead * (this.tilt / pour.tilt)
    shape.position.x += Math.sin(yaw) * ahead
    shape.position.z += Math.cos(yaw) * ahead
    // 井戸へ向かう間は空で、汲んだ後は満ちている
    this.water.children.forEach((mesh) => { mesh.visible = pose.errand !== 'draw' && this.tilt < 0.4 && !(activity === 'pour' && time > pour.from) })
    if (!pouring || this.tilt < pour.tilt * 0.75) return
    const { stream, spot } = this
    spot.set(...pour.lip).applyQuaternion(shape.quaternion).add(shape.position)
    stream.visible = true
    stream.position.copy(spot)
    stream.rotation.y = yaw
    const drop = spot.y - this.floorAt(spot.x + Math.sin(yaw) * pour.reach, spot.z + Math.cos(yaw) * pour.reach, spot.y) - pour.floor
    // 揺らいで見えるよう、太さと先を細かく変える
    const flutter = 1 + Math.sin(time * 31) * 0.12 + Math.sin(time * 47) * 0.08
    stream.scale.set(0.5 * flutter, Math.max(0.05, drop), pour.reach * flutter)
  }

  /** 干し草は両腕に抱え、着いたら桶へ下ろす */
  private bear (dt: number, shape: Group, pose: VillagerPose): void {
    const { ahead, above, drop, from, gone, easing } = HAND_TOOLS.hay
    const { yaw, time } = pose
    const there = pose.activity === pose.errand
    this.lowered = damp(this.lowered, there && time > from ? 1 : 0, easing, dt)
    this.place(pose, 0, drop.front, this.spot)
    this.spot.y += drop.up
    shape.position.lerpVectors(this.grips.Left, this.grips.Right, 0.5)
    shape.position.x += Math.sin(yaw) * ahead
    shape.position.y += above
    shape.position.z += Math.cos(yaw) * ahead
    shape.position.lerp(this.spot, this.lowered)
    shape.quaternion.setFromAxisAngle(UP, yaw)
    if (there) shape.scale.multiplyScalar(clamp((gone - time) / 0.8, 0.001, 1))
  }

  /** 眠る間は毛布を掛ける */
  private cover (dt: number, { activity, position, yaw }: VillagerPose): void {
    this.covered = moveToward(this.covered, activity === 'sleep' ? 1 : 0, dt / HAND_TOOLS.blanket.time)
    const raised = smoothstep(0.35, 1, this.covered)
    this.blanket.visible = activity === 'sleep' && raised > 0
    this.blanket.position.set(position.x, position.y, position.z)
    this.blanket.rotation.y = yaw
    this.blanket.scale.y = Math.max(0.05, raised) * this.bulk
  }

  /** 体から見て左へ side、前へ front の地面 */
  private place ({ position: { x, y, z }, yaw }: VillagerPose, side: number, front: number, out: Vector3): void {
    out.set(x + Math.cos(yaw) * side + Math.sin(yaw) * front, 0, z - Math.sin(yaw) * side + Math.cos(yaw) * front)
    out.y = this.floorAt(out.x, out.z, y + 0.3)
  }

  private floorAt (x: number, z: number, fromY: number): number {
    return this.groundHeight(x, z, fromY) ?? fromY
  }
}
