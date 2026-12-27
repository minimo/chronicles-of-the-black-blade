import { Group, type Object3D, type PerspectiveCamera } from 'three'
import type { GameAssets } from '../rendering/AssetLibrary'
import type { Vec3 } from '../types'
import { BeastView } from './BeastView'
import type { Enemy } from './Enemy'
import type { EnemyView } from './EnemyView'
import type { Footing } from './Footing'
import { HoundView } from './HoundView'
import { MarauderView } from './MarauderView'
import { ViewRange } from './ViewRange'
import { WraithView } from './WraithView'

/** 敵を描く距離 (m) と、画面の外かどうかを調べる球の半径 */
const RANGE = 130
const BOUNDS = { radius: 2.4, beast: 7 }

function createView (enemy: Enemy, index: number, assets: GameAssets, footing: Footing): EnemyView {
  switch (enemy.kind) {
    case 'hound': return new HoundView(assets.wolfMotions, assets.wolf, footing)
    case 'marauder': return new MarauderView(assets.marauderMotions, assets.marauder, footing)
    case 'wraith': return new WraithView(assets.wraithMotions, assets.wraith, index)
    case 'beast': return new BeastView(assets.beastMotions, assets.beast, footing)
  }
}

/** すべての敵の見た目。画面にも影にも出ない敵は、姿勢の計算ごと省く */
export class EnemyViews {
  readonly object = new Group()
  private readonly views: EnemyView[]
  private readonly range = new ViewRange(RANGE)

  constructor (private readonly enemies: readonly Enemy[], assets: GameAssets, footing: Footing) {
    this.views = enemies.map((enemy, i) => createView(enemy, i, assets, footing))
    for (const { object } of this.views) this.object.add(object)
  }

  /** frozen の間、生きている敵は姿勢を保つ。体だけを止めて時間を進めると、その場で足踏みしてしまう */
  update (dt: number, alpha: number, camera: PerspectiveCamera, focus: Vec3, frozen: boolean): void {
    this.range.aim(camera, focus)
    this.enemies.forEach((enemy, i) => {
      const view = this.views[i]!
      if (!enemy.present) {
        view.object.visible = false
        return
      }
      const radius = enemy.kind === 'beast' ? BOUNDS.beast : BOUNDS.radius
      if (this.range.includes(enemy.body.position, radius)) view.update(frozen && enemy.alive ? 0 : dt, enemy.getPose(alpha))
      else view.object.visible = false
    })
  }

  /** 敵の見た目。画面に出していなければ null */
  objectOf (enemy: Enemy | null): Object3D | null {
    const object = enemy && this.views[this.enemies.indexOf(enemy)]?.object
    return object?.visible ? object : null
  }

  dispose (): void {
    this.views.forEach((view) => view.dispose())
  }
}
