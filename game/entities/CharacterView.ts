import type { Object3D } from 'three'
import type { Equipment } from '../systems/Inventory'
import type { Vec3 } from '../types'
import type { PlayerPose } from './Player'

/** 主人公の見た目の境界。エンジンはこのインターフェースだけに依存する */
export interface CharacterView {
  readonly object: Object3D
  /** 左手のひらの、ワールド座標での位置 */
  readonly palm: Vec3
  /** 身に着けている物の見た目に替える */
  wear (equipment: Equipment): void
  update (dt: number, pose: PlayerPose): void
  dispose (): void
}
