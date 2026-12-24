import type { Object3D } from 'three'
import type { PlayerPose } from './Player'

/** 主人公の見た目の境界。エンジンはこのインターフェースだけに依存する */
export interface CharacterView {
  readonly object: Object3D
  update (dt: number, pose: PlayerPose): void
  dispose (): void
}
