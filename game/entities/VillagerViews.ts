import { Group, Vector3, type Material, type PerspectiveCamera } from 'three'
import { CAMERA } from '../../data/camera'
import { PEOPLE, type PersonId } from '../../data/people'
import { ROUTINES, type Tool } from '../../data/routines'
import { HAND_TOOLS, VILLAGER_ANIMATION } from '../../data/villagerAnimation'
import type { GameAssets } from '../rendering/AssetLibrary'
import type { TalkSubject } from '../systems/TalkCamera'
import type { Vec3 } from '../types'
import type { LightSource } from '../world/fire'
import type { Well } from '../world/worldLayout'
import { dyeCloth } from './clothDye'
import { Crumbs, type CrumbKind } from './Crumbs'
import type { Footing } from './Footing'
import { HandTools, ToolShapes } from './HandTools'
import { Lantern } from './Lantern'
import type { Villager, VillagerPose } from './Villager'
import { VillagerView, type Work } from './VillagerView'
import { ViewRange } from './ViewRange'
import { WellView, type Drawer } from './WellView'

const RADIUS = 1.6
/** 仕事の一打で飛び散る物 */
const SCATTERED: Partial<Record<Work, CrumbKind>> = { till: 'clod', chop: 'chip', scatter: 'grain' }

/** 集落の住人すべての見た目 */
export class VillagerViews {
  readonly object = new Group()
  private readonly views: VillagerView[]
  private readonly tools: HandTools[]
  private readonly shapes: ToolShapes
  private readonly wells: WellView
  private readonly crumbs = new Crumbs()
  private readonly lantern: Lantern
  private readonly bearer: number
  /** 染め替えた服の材質 */
  private readonly dyed: Material[]
  private readonly range = new ViewRange(VILLAGER_ANIMATION.range)

  /** materials は構造物と共用する材質。onWork は、槌や鍬を打ち込んだり、縄を引いたりした瞬間に呼ぶ */
  constructor (
    private readonly villagers: readonly Villager[], assets: GameAssets, materials: Record<string, Material>, wells: readonly Well[],
    private readonly footing: Footing, private readonly onWork: (work: Work, position: Vec3) => void
  ) {
    this.shapes = new ToolShapes(assets.structures, materials)
    this.wells = new WellView(wells, this.shapes)
    this.views = villagers.map(({ id }) => {
      const { motions, model } = assets.people[PEOPLE[id].model]
      return new VillagerView(motions, model, footing, PEOPLE[id].size)
    })
    this.tools = villagers.map(({ id }) => {
      const { model } = PEOPLE[id]
      const tools = new Set(ROUTINES[id].stops.flatMap(({ tool }): Tool[] => tool ? [tool] : []))
      return new HandTools(this.shapes, assets.people[model].motions, tools, HAND_TOOLS.blanket.height[model], footing.groundHeight)
    })
    this.dyed = villagers.flatMap(({ id }, i) => {
      const { dye } = PEOPLE[id]
      return dye ? dyeCloth(this.views[i]!.object, dye) : []
    })
    this.bearer = villagers.findIndex(({ id }) => id === 'keeper')
    this.lantern = new Lantern(assets.relics.lantern!, assets.people.keeper.motions)
    this.object.add(
      ...this.views.map((view) => view.object), ...this.tools.map((tools) => tools.object), this.wells.object, this.crumbs.object, this.lantern.object
    )
  }

  update (dt: number, alpha: number, camera: PerspectiveCamera, focus: Vec3): void {
    this.range.aim(camera, focus)
    const drawers: Drawer[] = []
    this.villagers.forEach((villager, i) => {
      const [view, tools] = [this.views[i]!, this.tools[i]!]
      const visible = view.object.visible = tools.object.visible = this.range.includes(villager.body.position, RADIUS)
      if (i === this.bearer) this.lantern.object.visible = visible
      if (!visible) return
      const pose = villager.getPose(alpha)
      view.bearing = tools.bearing
      view.update(dt, pose)
      tools.update(dt, view, pose)
      if (i === this.bearer) this.lantern.update(dt, view, pose)
      if (pose.activity === 'draw') drawers.push({ hands: view.hands(), time: pose.time })
      if (view.struck) this.strike(view.struck, tools, pose)
    })
    this.wells.update(dt, camera.position, drawers)
    this.crumbs.update(dt)
  }

  private strike (work: Work, { tip }: HandTools, { position, yaw }: VillagerPose): void {
    this.onWork(work, tip)
    const kind = SCATTERED[work]
    if (!kind) return
    const at = work === 'chop' ? new Vector3().copy(tip).setY(tip.y + 0.05) : tip
    this.crumbs.throw(kind, at, yaw, this.footing.groundHeight(tip.x, tip.z, position.y + 0.3) ?? position.y)
  }

  /** 話している住人の顔の位置と、腰掛けていて向き直らないときの体の向き */
  portrait (id: PersonId, alpha: number): Pick<TalkSubject, 'face' | 'facing'> {
    const i = this.villagers.findIndex((villager) => villager.id === id)
    const pose = this.villagers[i]!.getPose(alpha)
    const head = this.views[i]!.headAt(pose)
    return { face: { ...head, y: head.y + CAMERA.talk.faceHeight }, facing: pose.bedside && pose.yaw }
  }

  /** 住人の持つ灯り */
  lights (): LightSource[] {
    return this.lantern.object.visible ? [this.lantern.light] : []
  }

  dispose (): void {
    this.views.forEach((view) => view.dispose())
    // 画像は元の材質と共用しているため、解放しない
    this.dyed.forEach((material) => material.dispose())
    this.shapes.dispose()
    this.wells.dispose()
    this.crumbs.dispose()
    this.lantern.dispose()
    this.object.removeFromParent()
  }
}
