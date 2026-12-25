import { Vector3 } from 'three'
import { beforeAll, describe, expect, it } from 'vitest'
import { CAMERA } from '../../data/camera'
import { PEOPLE, type PersonId } from '../../data/people'
import { INTERACTION } from '../../data/places'
import { PLAYER } from '../../data/player'
import { ROUTINES } from '../../data/routines'
import { SIMULATION } from '../../data/simulation'
import { Pose } from '../../game/animation/Pose'
import { Skeleton } from '../../game/animation/Skeleton'
import { closestSegmentPoints, wrapAngle } from '../../game/core/math'
import type { Villager } from '../../game/entities/Villager'
import { VillagerView } from '../../game/entities/VillagerView'
import { TalkCamera, type CameraView } from '../../game/systems/TalkCamera'
import type { Vec3 } from '../../game/types'
import { loadMotions } from './loadMotions'
import { createSettlement, type Settlement } from './settlement'

const DT = SIMULATION.fixedStep
const ASPECT = 16 / 9
const FAR: CameraView = { position: { x: 0, y: 50, z: 0 }, yaw: 1, pitch: 0.3 }

let place: Settlement
let views: Map<PersonId, VillagerView>
beforeAll(async () => {
  place = await createSettlement()
  const motions = { merchant: loadMotions('merchant'), smith: loadMotions('smith'), keeper: loadMotions('keeper'), herbalist: loadMotions('herbalist') }
  views = new Map(place.villagers.map(({ id }) => [id, new VillagerView(motions[PEOPLE[id].model], undefined, undefined, PEOPLE[id].size)]))
})

const flat = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.z - b.z)
const faceOf = (villager: Villager): Vec3 => {
  const head = views.get(villager.id)!.headAt(villager.getPose(1))
  return { ...head, y: head.y + CAMERA.talk.faceHeight }
}
const facingOf = (villager: Villager): number | null => {
  const { bedside, yaw } = villager.getPose(1)
  return bedside && yaw
}
/** 相手の周りで、主人公が立って話しかけられる位置 */
const listeners = ({ body: { position } }: Villager): Vec3[] => [1.1, 1.7, INTERACTION.reach.person - 0.2].flatMap((distance) =>
  Array.from({ length: 8 }, (_, i) => {
    const angle = i * Math.PI / 4
    const [x, z] = [position.x + Math.sin(angle) * distance, position.z + Math.cos(angle) * distance]
    const y = place.physics.floorHeight(x, z, position.y + 1.2)
    return { x, y: (y ?? Infinity) + PLAYER.controller.offset, z }
  }).filter((foot) => Math.abs(foot.y - position.y) < 0.8 && place.physics.isRoomFor(foot, PLAYER.capsule.radius, PLAYER.capsule.height) &&
    // 壁越しには話しかけない
    place.physics.sweepSphere({ ...foot, y: foot.y + 1.5 }, { ...position, y: foot.y + 1.5 }, 0.05) === 1))

/** 寄りきるまで進めたカメラ */
function settle (villager: Villager, from: Vec3): TalkCamera {
  const camera = new TalkCamera(place.physics)
  const others = place.villagers.filter((other) => other !== villager).map(({ body }) => body.position)
  for (let time = 0; time < CAMERA.talk.enter + 0.1; time += DT * 6) camera.update(DT * 6, FAR, { face: faceOf(villager), facing: facingOf(villager), from, others }, ASPECT)
  return camera
}

describe('会話のカメラ', () => {
  /** 今いる所の周りのどこから話しかけても、寄りきった所が壁や人に埋まらないことを確かめ、確かめた数を返す */
  function check (villager: Villager): number {
    villager.setTalking(true)
    const spots = listeners(villager)
    const { x, z } = villager.body.position
    expect(spots.length, `${villager.id} ${x},${z}`).toBeGreaterThan(0)
    for (const from of spots) {
      const camera = settle(villager, from)
      const face = faceOf(villager)
      const label = `${villager.id} ${from.x.toFixed(1)},${from.z.toFixed(1)}`
      const away = Math.hypot(camera.position.x - face.x, camera.position.y - face.y, camera.position.z - face.z)
      expect(away, label).toBeGreaterThan(CAMERA.talk.distance - 0.15)
      expect(away, label).toBeLessThan(CAMERA.talk.distance + 0.01)
      for (const other of place.villagers) {
        if (other === villager || flat(other.body.position, face) > 4) continue
        const { position } = other.body
        const { distance } = closestSegmentPoints(camera.position, face, position, { ...position, y: position.y + 1.7 })
        expect(distance, `${label} ${other.id}`).toBeGreaterThan(0.3)
      }
    }
    villager.setTalking(false)
    return spots.length
  }

  it.each([['夕方の食卓', 19.8], ['夜の寝床の脇', 1]])('%sで、どこから話しかけても、壁や人に埋まらずに顔へ寄る', (_, hour) => {
    place.clock.reset(hour)
    place.villagers.forEach((villager) => villager.reset(hour))
    place.run(DT)
    expect(place.villagers.reduce((sum, villager) => sum + check(villager), 0)).toBeGreaterThan(150)
  })

  it('昼のどの仕事場でも、どこから話しかけても、壁や人に埋まらずに顔へ寄る', () => {
    place.clock.reset(12)
    place.villagers.forEach((villager) => villager.reset(12))
    let checked = 0
    for (const villager of place.villagers) {
      for (const { x, z, yaw } of ROUTINES[villager.id].stops) {
        villager.body.teleport({ x, y: place.finder.floorAt(x, z) + PLAYER.controller.offset, z }, yaw)
        place.physics.step()
        checked += check(villager)
      }
      villager.reset(12)
    }
    expect(checked).toBeGreaterThan(600)
  })

  it('腰掛けた相手は、体の正面に近い側から映す', () => {
    const from = { x: 0, y: 200, z: 0 }
    const face = { x: 0, y: 201.2, z: 2 }
    const sideOf = (facing: number | null) => {
      const camera = new TalkCamera(place.physics)
      for (let time = 0; time < CAMERA.talk.enter + 0.1; time += DT) camera.update(DT, FAR, { face, facing, from, others: [] }, ASPECT)
      return Math.sign(camera.position.x)
    }
    // 主人公から見て、+X が左
    expect(sideOf(null)).toBe(1)
    expect(sideOf(Math.PI / 2)).toBe(1)
    expect(sideOf(-Math.PI / 2)).toBe(-1)
  })

  it('腰掛けたままでも、立っていても、顔は主人公のほうを向く', () => {
    const motions = loadMotions('keeper')
    const head = motions.indexOf('Head')
    const upright = new Skeleton(motions)
    upright.update(motions.sample('idle', 0, new Pose(motions.bones.length)))
    const rest = upright.rotations[head]!.clone().invert()
    const position = { x: 0, y: 0, z: 0 }
    for (const [activity, bedside] of [['chat', position], ['talk', null]] as const) {
      for (const angle of [-0.6, 0, 0.6]) {
        const view = new VillagerView(motions)
        const look = { x: Math.sin(angle) * 1.6, y: 0, z: Math.cos(angle) * 1.6 }
        for (let time = 0; time < 2; time += DT) view.update(DT, { position, yaw: 0, speed: 0, activity, time, tool: null, errand: 'idle', bedside, look })
        const gaze = new Vector3(0, 0, 1).applyQuaternion(rest.clone().premultiply(view.skeleton.rotations[head]!))
        expect(Math.abs(Math.atan2(gaze.x, gaze.z) - angle), `${activity} ${angle}`).toBeLessThan(0.15)
      }
    }
  })

  it('顔を画面の中央から左上へ寄せて映す', () => {
    const villager = place.villagers.find(({ id }) => id === 'keeper')!
    const from = listeners(villager)[0]!
    const { position, yaw, pitch } = settle(villager, from)
    const face = faceOf(villager)
    // 正の角度は左
    const left = wrapAngle(Math.atan2(face.x - position.x, face.z - position.z) - yaw)
    const half = Math.tan(CAMERA.fov * Math.PI / 360)
    expect(Math.tan(left) / (half * ASPECT)).toBeCloseTo(CAMERA.talk.aside, 2)
    expect(Math.tan(pitch) / half).toBeCloseTo(CAMERA.talk.above, 2)
  })

  it('滑らかに寄り、話し終えると追従カメラへ戻る', () => {
    const villager = place.villagers.find(({ id }) => id === 'keeper')!
    const { position } = villager.body
    const from = listeners(villager)[0]!
    const direction = Math.atan2(position.x - from.x, position.z - from.z)
    const follow: CameraView = {
      position: { x: from.x - Math.sin(direction) * 5, y: from.y + 2.6, z: from.z - Math.cos(direction) * 5 }, yaw: direction, pitch: 0.3
    }
    const camera = new TalkCamera(place.physics)
    camera.update(DT, follow, null, ASPECT)
    expect(camera.position).toEqual(follow.position)
    expect(camera.isBlockedBy(from)).toBe(false)
    const move = (talking: boolean, seconds: number) => {
      for (let time = 0; time < seconds; time += DT) {
        const { x, y, z } = camera.position
        const { yaw } = camera
        camera.update(DT, follow, talking ? { face: faceOf(villager), facing: null, from, others: [] } : null, ASPECT)
        expect(Math.hypot(camera.position.x - x, camera.position.y - y, camera.position.z - z) / DT).toBeLessThan(18)
        expect(Math.abs(wrapAngle(camera.yaw - yaw)) / DT).toBeLessThan(4)
      }
    }
    move(true, CAMERA.talk.enter + 0.1)
    expect(flat(camera.position, faceOf(villager))).toBeLessThan(CAMERA.talk.distance + 0.01)
    move(false, CAMERA.talk.leave + 0.1)
    expect(camera.position).toEqual(follow.position)
    expect(camera.yaw).toBeCloseTo(follow.yaw)
  })
})
