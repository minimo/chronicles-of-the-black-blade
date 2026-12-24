import RAPIER from '@dimforge/rapier3d-compat'
import { beforeAll, describe, expect, it } from 'vitest'
import { CAMERA } from '../../data/camera'
import { PLAYER_COMBAT } from '../../data/combat'
import { HERO_ANIMATION } from '../../data/heroAnimation'
import { GAMEPAD } from '../../data/input'
import { PLAYER } from '../../data/player'
import { SIMULATION } from '../../data/simulation'
import { TEST_FIELD } from '../../data/testField'
import { createRandom, wrapAngle } from '../../game/core/math'
import { Player, type PlayerIntent } from '../../game/entities/Player'
import { FollowCamera } from '../../game/systems/FollowCamera'
import { PhysicsWorld, WORLD_ONLY } from '../../game/systems/PhysicsWorld'
import { buildFieldColliders, createFieldLayout } from '../../game/world/fieldLayout'
import { Terrain } from '../../game/world/Terrain'

const DT = SIMULATION.fixedStep
const { runSpeed, sprintSpeed } = PLAYER.movement
const NORTH = Math.PI
const EAST = Math.PI / 2

let physics: PhysicsWorld
let terrain: Terrain

beforeAll(async () => {
  physics = await PhysicsWorld.create(DT)
  terrain = new Terrain()
  buildFieldColliders(physics, terrain, createFieldLayout(terrain))
  physics.step()
})

function spawn (x: number, z: number, y = terrain.heightAt(x, z) + 0.02): Player {
  const player = new Player(physics, { x, y, z }, 0, () => {})
  physics.step()
  return player
}

/** yaw の向きをカメラの前方として、seconds 秒間入力し続ける */
function walk (player: Player, seconds: number, yaw: number, intent: Partial<PlayerIntent> = {}, onStep?: () => void): void {
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    player.update(DT, { x: 0, y: 1, sprint: false, guard: false, cameraYaw: yaw, assistYaw: null, ...intent })
    physics.step()
    onStep?.()
  }
}

const positionOf = (player: Player) => player.getPose(1).position

describe('地形', () => {
  it('描画に使う高さと物理コライダーの高さが一致する', () => {
    const random = createRandom(5)
    let compared = 0
    for (let i = 0; i < 400; i++) {
      const x = (random() - 0.5) * 90
      const z = (random() - 0.5) * 90
      const expected = terrain.heightAt(x, z)
      const actual = physics.groundHeight(x, z, 60)
      // 構造物や岩に当たった点は除く
      if (actual === null || actual > expected + 0.05) continue
      expect(actual).toBeCloseTo(expected, 2)
      compared++
    }
    expect(compared).toBeGreaterThan(280)
  })
})

describe('主人公の移動', () => {
  it('入力した最初のステップから動き始め、短時間で走行速度に達する', () => {
    const player = spawn(0, 14)
    walk(player, DT, 0)
    expect(player.getPose(1).speed).toBeGreaterThan(0.3)
    walk(player, 0.25, 0)
    expect(player.getPose(1).speed).toBeCloseTo(runSpeed, 1)
    player.dispose()
  })

  it.each([
    ['走り', false, runSpeed], ['全力疾走', true, sprintSpeed]
  ])('開けた平地の%sで、地面に引っかかって速さが落ちない', (_, sprint, speed) => {
    // 遺構も木もない一帯を、向きを変えながら何度も横切る
    for (let i = 0; i < 24; i++) {
      const yaw = (i / 24) * Math.PI * 2
      const player = spawn(0 - Math.sin(yaw) * 3, 14 - Math.cos(yaw) * 3)
      player.body.teleport(positionOf(player), yaw)
      walk(player, 0.45, yaw, { sprint })
      let slowest = Infinity
      walk(player, 0.35, yaw, { sprint }, () => { slowest = Math.min(slowest, player.body.speed) })
      expect(slowest).toBeGreaterThan(speed * 0.95)
      expect(player.body.grounded).toBe(true)
      player.dispose()
    }
  })

  it.each([
    ['前', 0, 1, 0, 1], ['後', 0, -1, 0, -1], ['右', 1, 0, -1, 0], ['左', -1, 0, 1, 0]
  ])('カメラを基準に%sへ進む', (_, x, y, dx, dz) => {
    const player = spawn(0, 16)
    walk(player, 0.8, 0, { x, y })
    const moved = positionOf(player)
    const length = Math.hypot(moved.x, moved.z - 16)
    expect((moved.x * dx + (moved.z - 16) * dz) / length).toBeGreaterThan(0.97)
    player.dispose()
  })

  it('全力疾走は走行より速く、入力をやめるとすぐ止まる', () => {
    const player = spawn(0, 14)
    walk(player, 0.9, 0, { sprint: true })
    expect(player.getPose(1).speed).toBeCloseTo(sprintSpeed, 1)
    // 走りの勢いを足で受け止める分だけ、わずかに進んでから止まる
    walk(player, 0.55, 0, { y: 0 })
    expect(player.getPose(1).speed).toBeLessThan(0.05)
    player.dispose()
  })

  it('スティックを浅く倒すと歩き、最も浅くても歩きの演技より遅くならない', () => {
    const player = spawn(0, 12)
    walk(player, 0.6, 0, { y: GAMEPAD.minMove })
    const { speed } = player.getPose(1)
    expect(speed).toBeCloseTo(runSpeed * GAMEPAD.minMove, 1)
    expect(speed).toBeGreaterThan(HERO_ANIMATION.gaits.free[1].speed)
    expect(PLAYER_COMBAT.armedRunSpeed * GAMEPAD.minMove).toBeGreaterThan(HERO_ANIMATION.gaits.armed[1].speed)
    player.dispose()
  })

  it('逆方向への入力では瞬時に反転せず、短時間で滑らかに振り向く', () => {
    const player = spawn(0, 12)
    walk(player, 0.5, 0)
    walk(player, DT, NORTH)
    expect(Math.abs(wrapAngle(player.getPose(1).yaw))).toBeLessThan(0.3)
    walk(player, 0.6, NORTH)
    expect(Math.abs(wrapAngle(player.getPose(1).yaw - NORTH))).toBeLessThan(0.05)
    player.dispose()
  })
})

describe('衝突判定', () => {
  it('壁を通り抜けない', () => {
    const player = spawn(-4.4, -5)
    walk(player, 3, NORTH, { sprint: true })
    expect(positionOf(player).z).toBeGreaterThan(-9 + 0.45 + PLAYER.capsule.radius - 0.02)
    player.dispose()
  })

  it('壁へ向かって跳躍攻撃をしても、通り抜けない', () => {
    const player = spawn(-4.4, -6)
    player.press('attack')
    walk(player, 1.6, NORTH)
    expect(player.armed).toBe(true)
    expect(positionOf(player).z).toBeGreaterThan(-9 + 0.45 + PLAYER.capsule.radius - 0.02)
    player.dispose()
  })

  it('入口は通り抜けられ、奥の壁で止まる', () => {
    const player = spawn(0, -5)
    walk(player, 4, NORTH, { sprint: true })
    expect(positionOf(player).z).toBeLessThan(-18)
    expect(positionOf(player).z).toBeGreaterThan(-21 + 0.45)
    player.dispose()
  })

  it('柱を通り抜けない', () => {
    const pillar = TEST_FIELD.pillars[0]!
    const player = spawn(pillar.x + 3, pillar.z)
    let closest = Infinity
    walk(player, 2, -EAST, { sprint: true }, () => {
      const p = positionOf(player)
      closest = Math.min(closest, Math.hypot(p.x - pillar.x, p.z - pillar.z))
    })
    expect(closest).toBeGreaterThan(pillar.radius + PLAYER.capsule.radius - 0.02)
    player.dispose()
  })

  it('階段と斜路から基壇へ上れる', () => {
    const { platform, ramp } = TEST_FIELD
    const byStairs = spawn(platform.x - 9, platform.z)
    walk(byStairs, 2, EAST)
    expect(positionOf(byStairs).y).toBeCloseTo(platform.height, 1)
    byStairs.dispose()

    const byRamp = spawn(ramp.x, ramp.z + 4)
    walk(byRamp, 2.2, NORTH)
    expect(positionOf(byRamp).y).toBeCloseTo(platform.height, 1)
    byRamp.dispose()
  })

  it('基壇から降りると落下して接地する', () => {
    const { platform } = TEST_FIELD
    const player = spawn(platform.x, platform.z, platform.height + 0.02)
    let airborne = false
    walk(player, 1.5, EAST, {}, () => { airborne ||= !player.getPose(1).grounded })
    expect(airborne).toBe(true)
    expect(player.getPose(1).grounded).toBe(true)
    expect(positionOf(player).y).toBeLessThan(0.6)
    player.dispose()
  })

  it('緩い丘には登れ、急斜面には登れない', () => {
    const [gentle, steep] = TEST_FIELD.terrain.hills
    const climb = (hill: { x: number, z: number }) => {
      const yaw = Math.atan2(hill.x, hill.z)
      const start = { x: hill.x - Math.sin(yaw) * 16, z: hill.z - Math.cos(yaw) * 16 }
      const player = spawn(start.x, start.z)
      let highest = 0
      walk(player, 6, yaw, {}, () => { highest = Math.max(highest, positionOf(player).y) })
      player.dispose()
      return highest / terrain.heightAt(hill.x, hill.z)
    }
    expect(climb(gentle)).toBeGreaterThan(0.8)
    expect(climb(steep)).toBeLessThan(0.6)
  })

  it('不規則に走り続けても地面に沈まず、フィールドの外へ出ない', () => {
    const random = createRandom(21)
    // 毎ステップの照合は最も悪い値だけを残し、最後にまとめて確かめる
    let lowest = Infinity
    let farthest = 0
    for (let run = 0; run < 6; run++) {
      const player = spawn(0, 14)
      for (let i = 0; i < 25; i++) {
        walk(player, 0.8, random() * Math.PI * 2, { sprint: true }, () => {
          const p = positionOf(player)
          lowest = Math.min(lowest, p.y - terrain.heightAt(p.x, p.z))
          farthest = Math.max(farthest, Math.abs(p.x), Math.abs(p.z))
        })
      }
      player.dispose()
    }
    expect(lowest).toBeGreaterThan(-0.1)
    expect(farthest).toBeLessThan(59)
  })
})

describe('細い物', () => {
  it('松明は通り抜けられないが、カメラは遮らない', () => {
    const torch = TEST_FIELD.torches[3]!
    const player = spawn(torch.x + 2, torch.z)
    walk(player, 0.35, -EAST)
    expect(positionOf(player).x).toBeGreaterThan(torch.x + 0.3)
    const from = { x: torch.x + 1, y: 1.2, z: torch.z }
    expect(physics.sweepSphere(from, { ...from, x: torch.x - 1 }, 0.2)).toBe(1)
    player.dispose()
  })
})

describe('カメラ', () => {
  const settings = { sensitivity: 1, invertY: false, volume: 0, quality: 'high' as const }

  it('主人公の向きを変えずに旋回し、上下角と距離は範囲内に収まる', () => {
    const player = spawn(0, 14)
    const camera = new FollowCamera(physics, (x, z) => terrain.heightAt(x, z))
    camera.snapTo(positionOf(player), 0)
    camera.look(200, 0, settings)
    expect(camera.yaw).toBeLessThan(0)
    expect(player.getPose(1).yaw).toBe(0)
    for (let i = 0; i < 40; i++) camera.look(0, 200, settings)
    expect(camera.pitch).toBe(CAMERA.pitch.max)
    for (let i = 0; i < 50; i++) camera.zoom(1)
    for (let i = 0; i < 120; i++) camera.update(DT, positionOf(player))
    expect(camera.distanceTo(positionOf(player))).toBeCloseTo(CAMERA.distance.max, 1)
    player.dispose()
  })

  it('選択した敵を、主人公の背に隠れない位置に映し続ける', () => {
    const player = spawn(0, 14)
    const camera = new FollowCamera(physics, (x, z) => terrain.heightAt(x, z))
    const position = positionOf(player)
    camera.snapTo(position, 0)
    for (const angle of [0, 1.5, 3, -2]) {
      const target = { x: position.x + Math.sin(angle) * 4, y: 0, z: position.z + Math.cos(angle) * 4 }
      for (let i = 0; i < 120; i++) camera.track(DT, position, target)
      expect(Math.abs(wrapAngle(angle - camera.yaw))).toBeCloseTo(CAMERA.target.offset, 1)
    }
    player.dispose()
  })

  it('走り回りながら旋回しても、壁、岩、地面の内部に入らない', () => {
    const random = createRandom(33)
    const starts = [[0, -13], [8.3, -12], [-17, 3], [12, -1], [-28, -20], [-5, 3]] as const
    let shortened = 0
    let buried = 0
    let clearance = Infinity
    for (const [x, z] of starts) {
      const player = spawn(x, z)
      const camera = new FollowCamera(physics, (x, z) => terrain.heightAt(x, z))
      camera.snapTo(positionOf(player), 0)
      for (let i = 0; i < 20; i++) {
        const turn = (random() - 0.5) * 60
        const tilt = (random() - 0.5) * 30
        walk(player, 0.4, random() * Math.PI * 2, { sprint: true }, () => {
          camera.look(turn, tilt, settings)
          camera.update(DT, positionOf(player))
          const inside = physics.raw.intersectionWithShape(
            camera.position, { x: 0, y: 0, z: 0, w: 1 },
            new RAPIER.Ball(CAMERA.near),
            undefined, WORLD_ONLY
          )
          if (inside !== null) buried++
          clearance = Math.min(clearance, camera.position.y - terrain.heightAt(camera.position.x, camera.position.z))
          if (camera.distanceTo(positionOf(player)) < CAMERA.distance.initial * 0.7) shortened++
        })
      }
      player.dispose()
    }
    expect(buried).toBe(0)
    expect(clearance).toBeGreaterThan(0)
    // 実際に障害物で縮む状況を通っていることも確かめる
    expect(shortened).toBeGreaterThan(50)
  })
})
