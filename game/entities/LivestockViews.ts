import { Group, type PerspectiveCamera } from 'three'
import type { LivestockKind } from '../../data/livestock'
import { LIVESTOCK_ANIMATION, LIVESTOCK_STEPS, LIVESTOCK_TINT } from '../../data/livestockAnimation'
import type { GameAssets } from '../rendering/AssetLibrary'
import type { Vec3 } from '../types'
import type { EnemyPose } from './Enemy'
import type { Footing } from './Footing'
import type { Livestock } from './Livestock'
import { QuadrupedView, type Act, type QuadrupedRig } from './QuadrupedView'
import { ViewRange } from './ViewRange'

const RADIUS = 1.4

/** 鶏は二本脚だが、骨の並びの考え方は四足と同じで、脚の数だけが違う */
function rigOf (kind: LivestockKind): QuadrupedRig {
  const { walker, heights, fullStride } = LIVESTOCK_STEPS[kind]
  const steps = { walker, heights, fullStride }
  if (kind === 'chicken') {
    return {
      legs: ['legL', 'legR'].map((leg) => [`${leg}_upper`, `${leg}_lower`, `${leg}_foot`] as const),
      chest: 'neck', pelvis: 'tail', neck: 'neck', head: 'head', steps: { ...steps, toes: ['legL_foot', 'legR_foot'] }
    }
  }
  const legs = ['frontL', 'frontR', 'hindL', 'hindR']
  return {
    legs: legs.map((leg) => [`${leg}_upper`, `${leg}_lower`, `${leg}_cannon`] as const),
    chest: 'chest', pelvis: 'pelvis', neck: 'neck', head: 'head', steps: { ...steps, toes: legs.map((leg) => `${leg}_hoof`) }
  }
}

/** 家畜の見た目 */
export class LivestockView extends QuadrupedView {
  constructor (kind: LivestockKind, assets: Pick<GameAssets, 'livestock'>, footing?: Footing) {
    const { model, motions } = assets.livestock[kind]
    super(motions, rigOf(kind), LIVESTOCK_ANIMATION[kind], model, footing, (material) => {
      material.color.set(LIVESTOCK_TINT[kind])
      material.roughness = 1
      material.metalness = 0
    })
  }

  protected actOf ({ move, stateTime }: EnemyPose): Act | null {
    return move === 'graze' ? { clip: 'graze', time: stateTime, blend: 'attack' } : null
  }

  protected isStalking (): boolean {
    return false
  }

  protected isLoose ({ move }: EnemyPose): boolean {
    return move !== 'graze'
  }
}

/** すべての家畜の見た目。画面にも影にも出ないものは、姿勢の計算ごと省く */
export class LivestockViews {
  readonly object = new Group()
  private readonly views: LivestockView[]
  private readonly ranges = new Map<LivestockKind, ViewRange>()

  constructor (private readonly herd: readonly Livestock[], assets: GameAssets, footing: Footing) {
    this.views = herd.map(({ kind }) => new LivestockView(kind, assets, footing))
    for (const { kind } of herd) if (!this.ranges.has(kind)) this.ranges.set(kind, new ViewRange(LIVESTOCK_STEPS[kind].range))
    for (const { object } of this.views) this.object.add(object)
  }

  /** dt を 0 にすると、姿勢を保つ */
  update (dt: number, alpha: number, camera: PerspectiveCamera, focus: Vec3): void {
    for (const range of this.ranges.values()) range.aim(camera, focus)
    this.herd.forEach((animal, i) => {
      const view = this.views[i]!
      view.object.visible = this.ranges.get(animal.kind)!.includes(animal.body.position, RADIUS)
      if (view.object.visible) view.update(dt, animal.getPose(alpha))
    })
  }

  dispose (): void {
    this.views.forEach((view) => view.dispose())
    this.object.removeFromParent()
  }
}
