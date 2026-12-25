import { Group, type Material, type PerspectiveCamera } from 'three'
import { PEOPLE } from '../../data/people'
import { VILLAGER_ANIMATION } from '../../data/villagerAnimation'
import type { GameAssets } from '../rendering/AssetLibrary'
import type { Vec3 } from '../types'
import type { LightSource } from '../world/fire'
import { dyeCloth } from './clothDye'
import type { Footing } from './Footing'
import { Lantern } from './Lantern'
import type { Villager } from './Villager'
import { VillagerView } from './VillagerView'
import { ViewRange } from './ViewRange'

const RADIUS = 1.6

/** 集落の住人すべての見た目 */
export class VillagerViews {
  readonly object = new Group()
  private readonly views: VillagerView[]
  private readonly lantern: Lantern
  private readonly bearer: number
  /** 染め替えた服の材質 */
  private readonly dyed: Material[]
  private readonly range = new ViewRange(VILLAGER_ANIMATION.range)

  /** onHammer は、槌が鉄に当たったときに呼ぶ */
  constructor (private readonly villagers: readonly Villager[], assets: GameAssets, footing: Footing, onHammer: (position: Vec3) => void) {
    this.views = villagers.map(({ id }) => {
      const { motions, model } = assets.people[PEOPLE[id].model]
      return new VillagerView(motions, model, footing, onHammer)
    })
    this.dyed = villagers.flatMap(({ id }, i) => {
      const { dye } = PEOPLE[id]
      return dye ? dyeCloth(this.views[i]!.object, dye) : []
    })
    this.bearer = villagers.findIndex(({ id }) => id === 'keeper')
    this.lantern = new Lantern(assets.relics.lantern!, assets.people.keeper.motions)
    this.object.add(...this.views.map((view) => view.object), this.lantern.object)
  }

  update (dt: number, alpha: number, camera: PerspectiveCamera, focus: Vec3): void {
    this.range.aim(camera, focus)
    this.villagers.forEach((villager, i) => {
      const { object } = this.views[i]!
      object.visible = this.range.includes(villager.body.position, RADIUS)
      if (object.visible) this.views[i]!.update(dt, villager.getPose(alpha))
    })
    const bearer = this.views[this.bearer]!
    this.lantern.object.visible = bearer.object.visible
    if (bearer.object.visible) this.lantern.update(dt, bearer)
  }

  /** 住人の持つ灯り */
  lights (): LightSource[] {
    return this.lantern.object.visible ? [this.lantern.light] : []
  }

  dispose (): void {
    this.views.forEach((view) => view.dispose())
    // 画像は元の材質と共用しているため、解放しない
    this.dyed.forEach((material) => material.dispose())
    this.lantern.dispose()
    this.object.removeFromParent()
  }
}
