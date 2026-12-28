import type { Quaternion, Vector3 } from 'three'
import type { Pose } from './Pose'
import type { Chain, Skeleton } from './Skeleton'

interface PlantedLeg {
  chain: Chain
  ankle: Vector3
  thigh: Quaternion
  shin: Quaternion
  foot: Quaternion
}

/** 立ち姿の足裏を定位置に残し、腰の移動を膝の曲げ伸ばしで吸収する */
export class PlantedStance {
  private readonly legs: PlantedLeg[]

  constructor (private readonly skeleton: Skeleton, legs: readonly Chain[], rest: Pose, offsets: readonly number[]) {
    skeleton.update(rest)
    this.legs = legs.map((chain, i) => {
      const { upper, lower, end } = chain
      const ankle = skeleton.positions[end]!.clone()
      ankle.z += offsets[i]!
      return {
        chain, ankle, thigh: skeleton.rotations[upper]!.clone(),
        shin: skeleton.rotations[lower]!.clone(), foot: skeleton.rotations[end]!.clone()
      }
    })
  }

  apply (pose: Pose): void {
    const { skeleton, legs } = this
    // 伸びきったコマから膝の曲がる側を推定すると、腰をひねったときに膝が反転する。
    // 腰と上体は演技のまま、脚だけ静かな構えの向きに戻してから足首を合わせる。
    skeleton.update(pose)
    for (const { chain, thigh, shin, foot } of legs) {
      skeleton.setRotation(pose, chain.upper, thigh)
      skeleton.setRotation(pose, chain.lower, shin)
      skeleton.setRotation(pose, chain.end, foot)
    }
    skeleton.update(pose)
    for (const { chain, ankle } of legs) skeleton.reach(pose, chain, ankle)
  }
}
