import { Group, Matrix4, Mesh, Quaternion, Vector3, type Object3D } from 'three'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import type { MotionSet } from './MotionSet'
import type { Pose } from './Pose'

/** 骨の入ったモデルを複製し、姿勢を骨へ書き込む */
export class SkinnedModel {
  readonly object: Group
  private readonly nodes: Object3D[]
  /** モデルの原点から見た、根元の骨の親の逆変換 */
  private readonly toParent = new Matrix4()
  private readonly toParentRotation = new Quaternion()

  constructor (source: Group, motions: MotionSet) {
    this.object = clone(source) as Group
    this.object.updateMatrixWorld(true)
    const found = new Map<string, Object3D>()
    this.object.traverse((node) => {
      if (node instanceof Mesh) {
        node.castShadow = true
        node.receiveShadow = true
        // 骨の動きで範囲が変わるため、画面外の判定に任せない
        node.frustumCulled = false
      }
      if ((node as { isBone?: boolean }).isBone) found.set(node.name, node)
    })
    this.nodes = motions.bones.map(({ name }) => {
      const node = found.get(name)
      if (!node) throw new Error(`モデルに骨がありません: ${name}`)
      return node
    })
    const parent = this.nodes[0]!.parent!.matrixWorld.clone().premultiply(this.object.matrixWorld.clone().invert())
    this.toParent.copy(parent).invert()
    parent.decompose(new Vector3(), this.toParentRotation, new Vector3())
    this.toParentRotation.invert()
  }

  apply (pose: Pose): void {
    this.nodes.forEach((node, i) => node.quaternion.fromArray(pose.rotations, i * 4))
    const root = this.nodes[0]!
    root.quaternion.premultiply(this.toParentRotation)
    root.position.copy(pose.root).applyMatrix4(this.toParent)
  }
}
