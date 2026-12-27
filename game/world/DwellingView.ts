import { Group, type IUniform, type Material, type Mesh } from 'three'
import { AUDIO } from '../../data/audio'
import { ABANDONED, ROOM } from '../../data/dwellings'
import type { FireSound } from '../audio/Ambience'
import { localToWorld } from '../core/math'
import type { Door } from '../entities/Door'
import type { ModelPart } from '../rendering/AssetLibrary'
import type { Vec3 } from '../types'
import { Fire, type LightSource } from './fire'
import { mergeParts } from './buildingMaterials'
import { transform } from './instancing'
import type { Room, WorldLayout } from './worldLayout'

interface Interior {
  room: Room
  doors: readonly Door[]
  object: Group
  fires: LightSource[]
}

/** 建物の中の家具と火、戸。窓は油紙で塞がっているため、家具は中にいる間と、戸の開いている間だけ描く。戸のない建物は、近くにいれば描く */
export class DwellingView {
  readonly object = new Group()
  /** 炉の燃える音 */
  readonly fireSounds: FireSound[] = []
  private readonly interiors: Interior[]
  private readonly leaves: { door: Door, mesh: Group, yaw: number, swing: number }[]
  private readonly models = new Map<string, Mesh[]>()

  constructor (
    layout: WorldLayout, private readonly doors: readonly Door[], private readonly structures: Record<string, ModelPart[]>,
    private readonly materials: Record<string, Material>, private readonly time: IUniform<number>
  ) {
    this.interiors = layout.rooms.map((room, i) => this.furnish(room, i))
    this.leaves = doors.flatMap((door) => door.doorway.leaves.map(({ model, position, yaw, swing }) => {
      const mesh = this.copyModel(model)
      mesh.position.set(position.x, position.y, position.z)
      this.object.add(mesh)
      return { door, mesh, yaw, swing }
    }))
    for (const { object } of this.interiors) this.object.add(object)
    this.update(0, { x: 0, y: 0, z: 0 }, null)
  }

  update (alpha: number, eye: Vec3, inside: Room | null): void {
    for (const { door, mesh, yaw, swing } of this.leaves) mesh.rotation.y = yaw + door.angleAt(alpha) * swing
    for (const { room, doors, object } of this.interiors) {
      const near = Math.hypot(room.center.x - eye.x, room.center.z - eye.z) < ROOM.drawDistance
      object.visible = room === inside || (near && (doors.length === 0 || doors.some(({ closed }) => !closed)))
    }
  }

  /** 炉と松明の光。壁を通り抜けて外の地面を照らさないよう、中にいる間だけ灯す。share は屋内になじんだ割合 */
  lights (inside: Room | null, share: number): LightSource[] {
    const fires = this.interiors.find(({ room }) => room === inside)?.fires ?? []
    return fires.map((fire) => ({ ...fire, intensity: fire.intensity * share }))
  }

  /** 戸の開き具合と室内の表示は1軒ずつ変え、同じ型の頂点と材質は共有する */
  private copyModel (model: string): Group {
    let meshes = this.models.get(model)
    if (!meshes) {
      const parts = this.structures[model]
      if (!parts) throw new Error(`素材がありません: ${model}`)
      meshes = mergeParts(parts.map(({ geometry, material }) => ({ name: material.name, geometry: geometry.clone() })), this.materials)
      this.models.set(model, meshes)
    }
    const group = new Group()
    for (const mesh of meshes) group.add(mesh.clone())
    return group
  }

  private furnish (room: Room, index: number): Interior {
    const object = new Group()
    if (room.furniture) {
      const { model, position, yaw, scale } = room.furniture
      const furniture = this.copyModel(model)
      furniture.applyMatrix4(transform(position, yaw, scale))
      // 屋根と壁の影の中にあるため、家具の影は描かない
      for (const mesh of furniture.children) mesh.castShadow = false
      object.add(furniture)
    }
    const span = Math.hypot(room.width, room.depth) / 2 + 1
    const doors = this.doors.filter(({ doorway: { center } }) => Math.hypot(center.x - room.center.x, center.z - room.center.z) < span)
    const fires = ABANDONED.includes(room.house) ? [] : [...this.lightHearth(room, index, object), ...this.lightLamps(room, index, object)]
    return { room, doors, object, fires }
  }

  private lightHearth ({ hearth, yaw }: Room, index: number, object: Group): LightSource[] {
    if (!hearth) return []
    const { size, forward, color, intensity, distance, flicker, reach, up } = ROOM.hearth
    this.addFire(object, localToWorld([0, 0, forward], hearth, yaw), 200 + index * 11.3, size)
    this.fireSounds.push({ position: hearth, gain: AUDIO.fire.hearth })
    return [{ position: localToWorld([0, up, reach], hearth, yaw), color, intensity, distance, flicker }]
  }

  private lightLamps ({ lamps, center }: Room, index: number, object: Group): LightSource[] {
    const { size, inward, up, ...light } = ROOM.lamp
    return lamps.map((lamp, i) => {
      this.addFire(object, lamp, 300 + index * 11.3 + i * 3.7, size)
      const away = Math.hypot(center.x - lamp.x, center.z - lamp.z)
      const share = inward / away
      return { ...light, position: { x: lamp.x + (center.x - lamp.x) * share, y: lamp.y + up, z: lamp.z + (center.z - lamp.z) * share } }
    })
  }

  private addFire (object: Group, { x, y, z }: Vec3, seed: number, size: number): void {
    const fire = new Fire(this.time, seed, size)
    fire.object.position.set(x, y, z)
    object.add(fire.object)
  }
}
