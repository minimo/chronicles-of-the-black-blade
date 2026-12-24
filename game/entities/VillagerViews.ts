import { Group, type PerspectiveCamera } from 'three'
import { VILLAGER_ANIMATION } from '../../data/villagerAnimation'
import type { GameAssets } from '../rendering/AssetLibrary'
import type { Vec3 } from '../types'
import type { LightSource } from '../world/fire'
import type { Footing } from './Footing'
import { Lantern } from './Lantern'
import type { Villager } from './Villager'
import { VillagerView } from './VillagerView'
import { ViewRange } from './ViewRange'

const RADIUS = 1.6

/** 村の住人すべての見た目 */
export class VillagerViews {
  readonly object = new Group()
  private readonly views: VillagerView[]
  private readonly lantern: Lantern
  private readonly bearer: number
  private readonly range = new ViewRange(VILLAGER_ANIMATION.range)

  /** onHammer は、鍛冶屋の槌が金床に当たったときに呼ぶ */
  constructor (private readonly villagers: readonly Villager[], assets: GameAssets, footing: Footing, onHammer: (position: Vec3) => void) {
    this.views = villagers.map(({ id }) => new VillagerView(assets.people[id].motions, assets.people[id].model, footing, onHammer))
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
    this.lantern.dispose()
    this.object.removeFromParent()
  }
}
