import type { Vec3Tuple } from '../types'
import type { Pose } from './Pose'

export interface BoneData {
  name: string
  /** 親の番号。根元は -1。親は必ず子より前に並ぶ */
  parent: number
  /** 基準姿勢でのモデル座標と向き */
  position: Vec3Tuple
  rotation: [number, number, number, number]
}

export interface Clip {
  name: string
  loop: boolean
  duration: number
  frames: number
  /** 移動の動きが本来進む速さ (m/s)。接地した足が滑らない速さ */
  speed?: number
  /** 道具が当たる時刻 (秒) */
  beat?: number
}

/** 手首から見た、握りの中心 (m) と握る軸の向き。基準姿勢でのモデル座標 */
export interface HandGrip {
  grip: Vec3Tuple
  axis: Vec3Tuple
}

interface Header {
  rootRange: number
  bones: BoneData[]
  clips: (Clip & { offset: number })[]
  hands?: Record<'Left' | 'Right', HandGrip>
}

/** 1体分の骨格と動き。tools/assets/motion_file.py が書き出すファイルを読む */
export class MotionSet {
  readonly bones: readonly BoneData[]
  /** 道具を持つ体だけが持つ */
  readonly hands: Record<'Left' | 'Right', HandGrip> | null
  private readonly clips = new Map<string, Clip & { offset: number }>()
  private readonly data: Int16Array
  private readonly rootScale: number
  private readonly stride: number

  constructor (buffer: ArrayBuffer) {
    const length = new DataView(buffer).getUint32(0, true)
    const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, length))) as Header
    this.bones = header.bones
    this.hands = header.hands ?? null
    this.data = new Int16Array(buffer, 4 + length)
    this.rootScale = header.rootRange / 32767
    this.stride = 3 + header.bones.length * 4
    header.clips.forEach((clip) => this.clips.set(clip.name, clip))
  }

  clip (name: string): Clip {
    return this.find(name)
  }

  indexOf (bone: string): number {
    const index = this.bones.findIndex(({ name }) => name === bone)
    if (index < 0) throw new Error(`骨が見つかりません: ${bone}`)
    return index
  }

  /** 時刻 (秒) の姿勢を out に書き込む。繰り返さない動きは両端で止まる */
  sample (name: string, time: number, out: Pose): Pose {
    const clip = this.find(name)
    const last = clip.frames - 1
    const ratio = time / clip.duration
    const position = (clip.loop ? ratio - Math.floor(ratio) : Math.min(1, Math.max(0, ratio))) * last
    const frame = Math.min(last - 1, Math.floor(position))
    const t = position - frame
    const { data, stride } = this
    const a = clip.offset + frame * stride
    const b = a + stride
    const at = (k: number) => (data[a + k]! * (1 - t) + data[b + k]! * t) * this.rootScale
    out.root.set(at(0), at(1), at(2))
    const { rotations } = out
    for (let i = 0; i < rotations.length; i += 4) {
      const ia = a + 3 + i
      const ib = b + 3 + i
      // 隣り合うコマの符号は書き出すときにそろえてある
      const x = data[ia]! * (1 - t) + data[ib]! * t
      const y = data[ia + 1]! * (1 - t) + data[ib + 1]! * t
      const z = data[ia + 2]! * (1 - t) + data[ib + 2]! * t
      const w = data[ia + 3]! * (1 - t) + data[ib + 3]! * t
      const scale = 1 / Math.hypot(x, y, z, w)
      rotations[i] = x * scale
      rotations[i + 1] = y * scale
      rotations[i + 2] = z * scale
      rotations[i + 3] = w * scale
    }
    return out
  }

  private find (name: string): Clip & { offset: number } {
    const clip = this.clips.get(name)
    if (!clip) throw new Error(`動きが見つかりません: ${name}`)
    return clip
  }
}
