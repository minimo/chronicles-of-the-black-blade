import type { Vec3 } from '../types'
import type { CharacterBody } from './CharacterBody'

export interface EnemyContext {
  /** 主人公の位置。気付かれない状況では null */
  player: Vec3 | null
  /** 攻撃を始めてよいか (同時に襲う数の制限) */
  mayAttack: boolean
}

export interface Hurtbox {
  part: string
  from: Vec3
  to: Vec3
  radius: number
  multiplier: number
}

export interface Strike {
  center: Vec3
  radius: number
  damage: number
}

export interface EnemyHit {
  damage: number
  stagger: number
  /** 押し出す向き (単位ベクトル) と強さ */
  direction: Vec3
  knockback: number
}

/** 戦闘と進行の管理が敵に求める機能 */
export interface Enemy {
  readonly body: CharacterBody
  readonly alive: boolean
  readonly attacking: boolean
  readonly threatening: boolean
  update (dt: number, context: EnemyContext): void
  hold (): void
  hurtboxes (): Hurtbox[]
  /** 判定が出ている攻撃。当たった後は consumeStrike で打ち切る */
  strike (): Strike | null
  consumeStrike (): void
  receiveHit (hit: EnemyHit): void
  respawn (): void
  dispose (): void
}
