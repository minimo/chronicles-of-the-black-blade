import { Group, Mesh, Vector3, type PerspectiveCamera } from 'three'
import { faceOf } from '../../data/faces'
import { PEOPLE } from '../../data/people'
import { DETAIL } from '../../data/rendering'
import type { Tool } from '../../data/routines'
import { VILLAGER_ANIMATION } from '../../data/villagerAnimation'
import type { GameAssets } from '../rendering/AssetLibrary'
import { DetailCache, levelAt, type Level } from '../rendering/detail'
import type { Vec3 } from '../types'
import type { LightSource } from '../world/fire'
import type { BuildingMaterials } from '../world/buildingMaterials'
import type { Well } from '../world/worldLayout'
import { Blanket } from './Blanket'
import { Crumbs, type CrumbKind } from './Crumbs'
import type { Footing } from './Footing'
import { HandTools, ToolShapes } from './HandTools'
import { Lantern } from './Lantern'
import type { Villager, VillagerPose } from './Villager'
import { HEAD_MATERIAL, isFlesh, VillagerSkin, wearHead } from './VillagerSkin'
import { VillagerView, type Work } from './VillagerView'
import { ViewRange } from './ViewRange'
import { WellView, type Drawer } from './WellView'

const RADIUS = 1.6
/** 見えていなかった住人は、この時間が過ぎたとみなす (秒)。布団を掛ける途中や、目を閉じる途中からは見せない */
const AWAY = 60
/** 仕事の一打で飛び散る物 */
const SCATTERED: Partial<Record<Work, CrumbKind>> = { till: 'clod', chop: 'chip', scatter: 'grain' }

/** 集落の住人すべての見た目 */
export class VillagerViews {
  speaking = false
  readonly object = new Group()
  private readonly views: VillagerView[]
  private readonly tools: HandTools[]
  private readonly shapes: ToolShapes
  private readonly wells: WellView
  private readonly crumbs = new Crumbs()
  private readonly lantern: Lantern
  private readonly bearer: number
  private readonly skins: VillagerSkin[]
  private readonly cache = new DetailCache()
  private readonly detail: { level: Level, set: ((level: Level) => void)[] }[]
  private readonly blankets: Blanket[]
  private readonly unseen: boolean[]
  private readonly range = new ViewRange(VILLAGER_ANIMATION.range)

  /** materials は構造物と共用する材質。onWork は、槌や鍬を打ち込んだり、縄を引いたりした瞬間に呼ぶ */
  constructor (
    private readonly villagers: readonly Villager[], assets: GameAssets, materials: BuildingMaterials, wells: readonly Well[],
    private readonly footing: Footing, private readonly onWork: (work: Work, position: Vec3) => void
  ) {
    this.shapes = new ToolShapes(assets.structures, materials)
    this.wells = new WellView(wells, this.shapes)
    this.views = villagers.map(({ id }) => {
      const { model, size, outfit } = PEOPLE[id]
      const figure = assets.people[model]
      const view = new VillagerView(figure.motions, figure.model, footing, size, outfit && `idle_${outfit}`)
      const head = assets.heads[id]
      if (head) wearHead(view.object, head)
      return view
    })
    this.tools = villagers.map(({ id, routine }) => {
      const { model } = PEOPLE[id]
      const tools = new Set(routine.stops.flatMap(({ tool }): Tool[] => tool ? [tool] : []))
      return new HandTools(this.shapes, assets.people[model].motions, tools, footing.groundHeight)
    })
    this.skins = villagers.map(({ id }, i) => new VillagerSkin(this.views[i]!.object, id, assets.outfits[id]))
    this.detail = this.views.map(({ object }, i) => {
      const set: ((level: Level) => void)[] = []
      const { eyes, front } = faceOf(villagers[i]!.id)
      const eye = (x: number, y: number, z: number) => z > front && eyes.some(({ at, half }) =>
        Math.abs(x - at[0]) < half[0] * 1.3 && Math.abs(y - at[1]) < half[1] * 1.4)
      object.traverse(node => {
        if (node instanceof Mesh && isFlesh(node)) set.push(this.cache.bind(node, node.material.name === HEAD_MATERIAL ? eye : undefined))
      })
      return { level: 0, set }
    })
    this.blankets = villagers.map(({ id, residence }, i) => {
      const { model, size = 1 } = PEOPLE[id]
      return new Blanket(materials, assets.people[model].motions, model, size, residence.bedWidth, i * 5.3)
    })
    this.unseen = villagers.map(() => true)
    this.bearer = villagers.findIndex(({ id }) => id === 'keeper')
    this.lantern = new Lantern(assets.relics.lantern!, assets.people.keeper.motions)
    this.object.add(
      ...this.views.map((view) => view.object), ...this.tools.map((tools) => tools.object), ...this.blankets.map((blanket) => blanket.object),
      this.wells.object, this.crumbs.object, this.lantern.object
    )
  }

  /** frozen の間は、主人公と話している住人のほかは姿勢を保つ */
  update (dt: number, alpha: number, camera: PerspectiveCamera, focus: Vec3, frozen: boolean): void {
    this.range.aim(camera, focus)
    const drawers: Drawer[] = []
    this.villagers.forEach((villager, i) => {
      const [view, tools] = [this.views[i]!, this.tools[i]!]
      const visible = view.object.visible = tools.object.visible = this.range.includes(villager.body.position, RADIUS)
      if (i === this.bearer) this.lantern.object.visible = visible
      const blanket = this.blankets[i]!
      if (!visible) {
        blanket.object.visible = false
        this.unseen[i] = true
        return
      }
      const elapsed = frozen && !villager.engaged ? 0 : dt
      const passed = this.unseen[i] ? AWAY : elapsed
      this.unseen[i] = false
      const pose = villager.getPose(alpha)
      const detail = this.detail[i]!
      const distance = camera.position.distanceTo(pose.position)
      const level = villager.engaged ? 0 : levelAt(distance, detail.level, DETAIL.villagers)
      if (level !== detail.level) {
        detail.level = level
        for (const set of detail.set) set(level)
      }
      view.bearing = tools.bearing
      view.update(elapsed, pose)
      tools.update(elapsed, view, pose)
      blanket.update(passed, pose)
      this.skins[i]!.update(passed, pose, blanket.edge, villager.engaged && this.speaking)
      if (i === this.bearer) this.lantern.update(elapsed, view, pose)
      if (pose.activity === 'draw') drawers.push({ hands: view.hands(), time: pose.time })
      if (view.struck) this.strike(view.struck, tools, pose)
    })
    this.wells.update(frozen ? 0 : dt, camera.position, drawers)
    this.crumbs.update(dt)
  }

  private strike (work: Work, { tip }: HandTools, { position, yaw }: VillagerPose): void {
    this.onWork(work, tip)
    const kind = SCATTERED[work]
    if (!kind) return
    const at = work === 'chop' ? new Vector3().copy(tip).setY(tip.y + 0.05) : tip
    this.crumbs.throw(kind, at, yaw, this.footing.groundHeight(tip.x, tip.z, position.y + 0.3) ?? position.y)
  }

  /** 住人の持つ灯り */
  lights (): LightSource[] {
    return this.lantern.object.visible ? [this.lantern.light] : []
  }

  dispose (): void {
    this.cache.dispose()
    this.views.forEach((view) => view.dispose())
    this.skins.forEach((skin) => skin.dispose())
    this.blankets.forEach((blanket) => blanket.dispose())
    this.shapes.dispose()
    this.wells.dispose()
    this.crumbs.dispose()
    this.lantern.dispose()
    this.object.removeFromParent()
  }
}
