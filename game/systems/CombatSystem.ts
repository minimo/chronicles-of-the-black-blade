import { PLAYER_COMBAT } from '../../data/combat'
import { clamp, closestSegmentPoints, lerp } from '../core/math'
import type { Enemy, StrikeSource } from '../entities/Enemy'
import type { Player } from '../entities/Player'
import type { Vec3 } from '../types'
import type { BladeContact, BladeSegment } from './attackMotion'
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

/** 弾いた側が構えている盾の位置。攻撃の線と体が接した点では、輪になって広がる衝撃や頭上から来る刃で盾から外れる */
function shieldPoint (holder: Vec3, toward: Vec3, height: number): Vec3 {
  const { reach, low, high } = PLAYER_COMBAT.deflect.shield
  return {
    x: holder.x + toward.x * reach, y: clamp(height, holder.y + low, holder.y + high), z: holder.z + toward.z * reach
  }
}

/**
 * 刃の軌跡と敵の部位が接した点を探す。触れた部位のうち倍率の最も高いものを返す。
 * どこにも触れていなければ、わずかに届かなかった部位のうち最も近いものを返す
 */
function findContact (sweep: BladeSegment[], enemy: Enemy): BladeContact | null {
  const { samples, radius: bladeRadius, grace } = PLAYER_COMBAT.sword
  let best: BladeContact | null = null
  let grazed: BladeContact | null = null
  let nearest: number = grace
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
        const gap = distance - box.radius - bladeRadius
        if (gap <= 0) {
          best = { point: onA, part: box.part, multiplier: box.multiplier, gap }
        } else if (!best && gap <= nearest) {
          nearest = gap
          // 火花が何もない所で散らないよう、体の表面まで寄せる
          const { onA: core } = closestSegmentPoints(box.from, box.to, onA, onA)
          grazed = { point: between(onA, core, gap / distance), part: box.part, multiplier: box.multiplier, gap }
        }
      }
    }
  }
  return best ?? grazed
}

/**
 * この更新で当たりにする接点。かすめただけなら、刃が離れ始めるか振り終えるまで待つ。
 * 待たずに当てると、この後で触れるはずだった部位とは別の部位に、刃が届く前から当たってしまう
 */
function settleContact (player: Player, enemy: Enemy, contact: BladeContact | null): BladeContact | null {
  if (contact && contact.gap <= 0) return contact
  const before = player.grazes.get(enemy) ?? null
  if (!contact || (before && before.gap <= contact.gap)) return before
  player.grazes.set(enemy, contact)
  return player.bladeSpent ? contact : null
}

/**
 * 攻撃の命中を判定し、結果を双方へ伝える。戻り値はヒットストップの長さ (秒)。
 * others は、敵の体から離れて飛んでいる攻撃
 */
export function resolveCombat (
  player: Player, enemies: readonly Enemy[], emit: (event: CombatEvent) => void, others: readonly StrikeSource[] = []
): number {
  let hitStop = 0

  const sweep = player.bladeSweep()
  if (sweep.length > 0) {
    const attack = player.currentAttack
    for (const enemy of enemies) {
      if (!enemy.alive || player.struck.has(enemy)) continue
      const contact = settleContact(player, enemy, findContact(sweep, enemy))
      if (!contact) continue
      player.struck.add(enemy)
      const direction = horizontalDirection(player.body.position, enemy.body.position)
      const heavy = attack.hitStop > 0.08
      const outcome = enemy.receiveHit({
        part: contact.part, damage: attack.damage * player.power * contact.multiplier, stagger: attack.stagger, heavy, direction, knockback: attack.knockback
      })
      // 弾き返されたら攻撃はそこで途切れ、ほかの敵にも届かない
      if (outcome === 'deflected') {
        const back = { x: -direction.x, y: 0, z: -direction.z }
        emit({ type: 'deflect', position: shieldPoint(enemy.body.position, back, contact.point.y), direction })
        player.reel(back)
        hitStop = Math.max(hitStop, PLAYER_COMBAT.deflect.hitStop)
        break
      }
      // 盾で受けられたら、火花は斬った側へ散る
      if (outcome === 'guarded') emit({ type: 'guard', position: contact.point, direction })
      else emit({ type: 'hit', kind: enemy.kind, position: contact.point, direction, heavy })
      hitStop = Math.max(hitStop, attack.hitStop)
    }
  }

  const { from, to, radius } = PLAYER_COMBAT.hurtbox
  const { x, z } = player.body.position
  const y = player.body.position.y + player.leapHeight
  for (const source of [...enemies, ...others]) {
    const strike = source.strikes().find((item) =>
      closestSegmentPoints({ x, y: y + from, z }, { x, y: y + to, z }, item.from, item.to).distance <= radius + item.radius)
    if (!strike) continue
    const { onA: point } = closestSegmentPoints(strike.from, strike.to, { x, y: y + from, z }, { x, y: y + to, z })

    const result = player.receiveHit(strike.damage, source.origin, strike.force)
    // 回避の無敵中は攻撃を打ち切らない。無敵が切れた後に重なっていれば当たる
    if (result === 'evaded' || result === 'ignored') continue
    source.consumeStrike()
    const direction = horizontalDirection(source.origin, player.body.position)
    const back = { x: -direction.x, y: 0, z: -direction.z }
    if (result === 'deflected') {
      emit({ type: 'deflect', position: shieldPoint(player.body.position, back, point.y), direction })
      source.reel(back)
      hitStop = Math.max(hitStop, PLAYER_COMBAT.deflect.hitStop)
      continue
    }
    if (result === 'guarded') {
      emit({ type: 'guard', position: point, direction })
      source.recoil(back)
      hitStop = Math.max(hitStop, PLAYER_COMBAT.guard.hitStop)
      continue
    }
    emit({ type: result === 'broken' ? 'guardBreak' : 'hurt', position: point, direction })
    if (result === 'dead') emit({ type: 'death', position: player.body.position })
    hitStop = Math.max(hitStop, PLAYER_COMBAT.hurt.hitStop)
  }
  return hitStop
}
