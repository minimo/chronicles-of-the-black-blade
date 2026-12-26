import { GRAUEN } from '../../data/counties/grauen'
import { gatherHomesteads } from '../../data/homesteads'
import type { Stop } from '../../data/routines'
import { SIMULATION } from '../../data/simulation'
import { PathFinder } from '../../game/ai/PathFinder'
import { createRandom } from '../../game/core/math'
import { Door } from '../../game/entities/Door'
import { createVillagers, type Villager } from '../../game/entities/Villager'
import { Clock } from '../../game/systems/Clock'
import { PhysicsWorld } from '../../game/systems/PhysicsWorld'
import type { Vec3 } from '../../game/types'
import { Terrain } from '../../game/world/Terrain'
import { buildWorldColliders, createWorldLayout } from '../../game/world/worldLayout'

const DT = SIMULATION.fixedStep
const NOWHERE: Vec3 = { x: 0, y: -1000, z: 0 }

export interface Settlement {
  physics: PhysicsWorld
  layout: ReturnType<typeof createWorldLayout>
  finder: PathFinder
  villagers: Villager[]
  doors: Door[]
  clock: Clock
  /** 住人が餌や水を置いた記録 */
  fed: Stop[]
  /** seconds だけ進める。player を渡さなければ、主人公はどこにもいない。onStep が true を返せば、そこで止める */
  run: (seconds: number, onStep?: () => boolean | void, player?: Vec3) => void
}

/** 住人と戸だけを動かす世界。3つの集落を一度に、敵や主人公なしで確かめる */
export async function createSettlement (): Promise<Settlement> {
  const physics = await PhysicsWorld.create(DT)
  const terrain = new Terrain(GRAUEN)
  const layout = createWorldLayout(terrain)
  buildWorldColliders(physics, terrain, layout)
  const doors = layout.doorways.map((doorway) => new Door(physics, doorway, () => {}))
  physics.step()
  const finder = new PathFinder(physics, (x, z) => terrain.heightAt(x, z), gatherHomesteads(GRAUEN.homesteads).plots)
  const fed: Stop[] = []
  const villagers = createVillagers(physics, finder, GRAUEN.residents, layout.rooms, createRandom(5), (stop) => { if (stop.herd) fed.push(stop) })
  const clock = new Clock()
  villagers.forEach((villager) => villager.reset(clock.hour))
  physics.step()
  const near = doors.filter(({ doorway: { center } }) => villagers.some(({ body: { position } }) => Math.hypot(position.x - center.x, position.z - center.z) < 80))
  return {
    physics, layout, finder, villagers, doors, clock, fed,
    run: (seconds, onStep, player = NOWHERE) => {
      for (let i = 0; i < seconds / DT; i++) {
        clock.advance(DT)
        finder.update()
        villagers.forEach((villager) => villager.update(DT, clock.hour, player))
        const walkers = [player, ...villagers.filter(({ moving }) => moving).map(({ body }) => body.position)]
        near.forEach((door) => door.update(DT, walkers))
        physics.step()
        if (onStep?.()) return
      }
    }
  }
}
