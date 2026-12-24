import { Frustum, Group, Matrix4, Sphere, Vector3, type PerspectiveCamera } from 'three'
import { RENDERING } from '../../data/rendering'
import type { GameAssets } from '../rendering/AssetLibrary'
import type { Vec3 } from '../types'
import { BeastView } from './BeastView'
import type { Enemy } from './Enemy'
import type { EnemyView } from './EnemyView'
import { HoundView } from './HoundView'
import { MarauderView } from './MarauderView'
import { WraithView } from './WraithView'

/** 敵を描く距離 (m) と、画面の外かどうかを調べる球の、中心の高さと半径 */
const RANGE = 130
const BOUNDS = { height: 1, radius: 2.4, beast: 7 }

function createView (enemy: Enemy, index: number, assets: GameAssets): EnemyView {
  switch (enemy.kind) {
    case 'hound': return new HoundView(assets.wolfMotions, assets.wolf)
    case 'marauder': return new MarauderView(assets.marauderMotions, assets.marauder)
    case 'wraith': return new WraithView(assets.wraithMotions, assets.wraith, index)
    case 'beast': return new BeastView(assets.beastMotions, assets.beast)
  }
}

/** すべての敵の見た目。画面にも影にも出ない敵は、姿勢の計算ごと省く */
export class EnemyViews {
  readonly object = new Group()
  private readonly views: EnemyView[]
  private readonly frustum = new Frustum()
  private readonly bounds = new Sphere(new Vector3(), 1)
  private readonly matrix = new Matrix4()

  constructor (private readonly enemies: readonly Enemy[], assets: GameAssets) {
    this.views = enemies.map((enemy, i) => createView(enemy, i, assets))
    this.object.add(...this.views.map((view) => view.object))
  }

  update (dt: number, alpha: number, camera: PerspectiveCamera, focus: Vec3): void {
    this.frustum.setFromProjectionMatrix(this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
    this.enemies.forEach((enemy, i) => {
      const view = this.views[i]!
      const { x, y, z } = enemy.body.position
      const distance = Math.hypot(x - focus.x, z - focus.z)
      this.bounds.center.set(x, y + BOUNDS.height, z)
      this.bounds.radius = enemy.kind === 'beast' ? BOUNDS.beast : BOUNDS.radius
      const casting = distance < RENDERING.shadow.halfExtent + this.bounds.radius
      if (casting || (distance < RANGE && this.frustum.intersectsSphere(this.bounds))) view.update(dt, enemy.getPose(alpha))
      else view.object.visible = false
    })
  }

  dispose (): void {
    this.views.forEach((view) => view.dispose())
  }
}
