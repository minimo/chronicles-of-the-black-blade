import { PLAYER_COMBAT } from '../../data/combat'
import { closestSegmentPoints, lerp } from '../core/math'
import type { Enemy } from '../entities/Enemy'
import type { Player } from '../entities/Player'
import type { Vec3 } from '../types'
import type { BladeSegment } from './attackMotion'
import type { CombatEvent } from './combatEvents'

const between = (a: Vec3, b: Vec3, t: number): Vec3 => ({
  x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t)
})

function horizontalDirection (from: Vec3, to: Vec3): Vec3 {
  const dx = to.x - from.x
  const dz = to.z - from.z
  const length = Math.hypot(dx, dz) || 1
  return { x: dx / length, y: 0, z: dz / length }
}

/** 刃の軌跡と敵の部位が接した点を探す。触れた部位のうち倍率の最も高いものを返す */
function findContact (sweep: BladeSegment[], enemy: Enemy): { point: Vec3, multiplier: number } | null {
  const { samples, radius: bladeRadius } = PLAYER_COMBAT.sword
  let best: { point: Vec3, multiplier: number } | null = null
  for (const box of enemy.hurtboxes()) {
    if (best && best.multiplier >= box.multiplier) continue
    for (let i = 1; i < sweep.length; i++) {
      const before = sweep[i - 1]!
      const after = sweep[i]!
      for (let k = 0; k < samples; k++) {
        const t = k / (samples - 1)
        const { distance, onA } = closestSegmentPoints(
          between(before.base, before.tip, t), between(after.base, after.tip, t), box.from, box.to
        )
        if (distance <= box.radius + bladeRadius) best = { point: onA, multiplier: box.multiplier }
      }
    }
  }
  return best
}

/** 攻撃の命中を判定し、結果を双方へ伝える。戻り値はヒットストップの長さ (秒) */
export function resolveCombat (player: Player, enemies: readonly Enemy[], emit: (event: CombatEvent) => void): number {
  let hitStop = 0

  const sweep = player.bladeSweep()
  if (sweep.length > 0) {
    const attack = player.currentAttack
    for (const enemy of enemies) {
      if (!enemy.alive || player.struck.has(enemy)) continue
      const contact = findContact(sweep, enemy)
      if (!contact) continue
      player.struck.add(enemy)
      const direction = horizontalDirection(player.body.position, enemy.body.position)
      enemy.receiveHit({
        damage: attack.damage * contact.multiplier, stagger: attack.stagger, direction, knockback: attack.knockback
      })
      emit({ type: 'hit', position: contact.point, direction, heavy: attack.hitStop > 0.08 })
      hitStop = Math.max(hitStop, attack.hitStop)
    }
  }

  const { from, to, radius } = PLAYER_COMBAT.hurtbox
  const { x, z } = player.body.position
  const y = player.body.position.y + player.leapHeight
  for (const enemy of enemies) {
    const strike = enemy.strike()
    if (!strike) continue
    const { distance } = closestSegmentPoints(
      { x, y: y + from, z }, { x, y: y + to, z }, strike.center, strike.center
    )
    if (distance > radius + strike.radius) continue

    const result = player.receiveHit(strike.damage, enemy.body.position)
    // 回避の無敵中は攻撃を打ち切らない。無敵が切れた後に重なっていれば当たる
    if (result === 'evaded' || result === 'ignored') continue
    enemy.consumeStrike()
    const direction = horizontalDirection(enemy.body.position, player.body.position)
    if (result === 'guarded') {
      emit({ type: 'guard', position: strike.center, direction })
      enemy.body.addImpulse(-direction.x * 4, -direction.z * 4)
      hitStop = Math.max(hitStop, PLAYER_COMBAT.guard.hitStop)
      continue
    }
    emit({ type: result === 'broken' ? 'guardBreak' : 'hurt', position: strike.center, direction })
    if (result === 'dead') emit({ type: 'death', position: player.body.position })
    hitStop = Math.max(hitStop, PLAYER_COMBAT.hurt.hitStop)
  }
  return hitStop
}
