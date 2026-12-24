import type { EnemyKind } from '../../data/world'
import type { Vec3 } from '../types'
import type { CharacterBody } from './CharacterBody'

export type EnemyState =
  | 'idle' | 'patrol' | 'alert' | 'chase' | 'circle' | 'attack' | 'stagger' | 'dead'
  // 盾で受ける敵
  | 'guard' | 'guardHit' | 'guardBreak' | 'deflect'
  // 攻撃を弾かれてよろけている
  | 'reel'
  // 大型の獣
  | 'chargeReady' | 'charge' | 'chargeStop' | 'topple'

export interface EnemyContext {
  /** 主人公の位置。気付かれない状況では null */
  player: Vec3 | null
  /** 攻撃を始めてよいか (同時に襲う数の制限) */
  mayAttack: boolean
  /** 主人公が武器を振り始めているか。盾を構えるきっかけになる */
  playerSwinging: boolean
}

export interface Hurtbox {
  part: string
  from: Vec3
  to: Vec3
  radius: number
  multiplier: number
}

/** 攻撃の判定。from と to を結ぶ線分に太さを持たせた形 */
export interface Strike {
  from: Vec3
  to: Vec3
  radius: number
  damage: number
  /** 主人公を押す強さの倍率 */
  force: number
}

/** 攻撃の判定を出すもの。敵の体のほか、放たれた魔力の塊も含む */
export interface StrikeSource {
  /** 攻撃が来る側の位置。盾で防げるかと、押される向きを決める */
  readonly origin: Vec3
  /** 判定が出ている攻撃。当たった後は consumeStrike で打ち切る */
  strikes (): Strike[]
  consumeStrike (): void
  /** 盾で受け止められたときの反動 */
  recoil (direction: Vec3): void
  /** ジャストガードで弾かれ、よろける */
  reel (direction: Vec3): void
}

export interface EnemyHit {
  part: string
  damage: number
  stagger: number
  heavy: boolean
  /** 押し出す向き (単位ベクトル) と強さ */
  direction: Vec3
  knockback: number
}

/** 盾で防いだら guarded、ジャストガードで弾き返したら deflected */
export type EnemyHitResult = 'hurt' | 'guarded' | 'deflected'

export interface EnemyPose {
  position: Vec3
  yaw: number
  speed: number
  state: EnemyState
  stateTime: number
  /** 状態を抜けるまでの時間。ひるみの演技の長さを合わせるために使う */
  stateLimit: number
  /** 演じている技の名前。状態だけで決まる敵では空 */
  move: string
  sinceHit: number
  /** 目で追っている相手の方角。追っていなければ null */
  lookYaw: number | null
  /** 左から打たれたか */
  hitFromLeft: boolean
  /** 体の向きから見た、進む向き (rad)。左が正 */
  moveAngle: number
}

/** 戦闘と進行の管理が敵に求める機能 */
export interface Enemy extends StrikeSource {
  readonly kind: EnemyKind
  readonly body: CharacterBody
  readonly health: number
  readonly alive: boolean
  /** この土地にいるか。均衡の傾きによっては現れない */
  readonly present: boolean
  readonly attacking: boolean
  readonly threatening: boolean
  /** 同じ種類の敵が同時に攻撃できる数 */
  readonly simultaneous: number
  /** 選択中の目印を出す高さ (m) */
  readonly markerHeight: number
  /** 体の重なりを解くための円。先頭から順に、世界座標で返す */
  footprint (): { x: number, z: number, radius: number }[]
  /** 他のキャラクターに押されて動くか。大きな獣や、倒れていく体は動かない */
  readonly movable: boolean
  /** 他のキャラクターの通り道をふさぐか。倒れ終えた体はまたいで通れる */
  readonly solid: boolean
  update (dt: number, context: EnemyContext): void
  hold (): void
  /** 遠くで止めている間の時間の経過。倒れてからの時間だけを進める */
  rest (dt: number): void
  hurtboxes (): Hurtbox[]
  receiveHit (hit: EnemyHit): EnemyHitResult
  readonly readyToRespawn: boolean
  respawn (): void
  /** 倒さずに、この土地から去らせる。respawn で戻る */
  banish (): void
  getPose (alpha: number): EnemyPose
  dispose (): void
}
