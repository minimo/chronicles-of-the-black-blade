import type { Point } from '../../data/county'
import type { ItemId } from '../../data/items'
import type { PersonId } from '../../data/people'
import type { InscriptionId } from '../../data/places'
import { QUEST_ORDER, QUESTS, type Delivery, type QuestGoal, type QuestId } from '../../data/quests'
import type { EnemyKind } from '../../data/world'

/** 依頼の段階。active は進行中、ready は報告を待っている状態 */
export type QuestStage = 'locked' | 'available' | 'active' | 'ready' | 'done'

export interface QuestRecord {
  stage: 'active' | 'ready' | 'done'
  /** 倒した数 */
  count: number
}

/** 達成の判定に使う、依頼の外にある状況 */
export interface QuestFacts {
  has: (item: ItemId) => boolean
  beastSlain: boolean
}

/** 果たすのに要る数。届け物と、持ち帰る物は1つ */
export const needOf = (goal: QuestGoal): number => 'count' in goal ? goal.count : 1

/** 依頼の受注、進み具合、達成、報告 */
export class QuestLog {
  readonly records = new Map<QuestId, QuestRecord>()
  /** 読んだ刻文。依頼を受ける前に読んだ分も数える */
  readonly inscriptions = new Set<InscriptionId>()

  stageOf (id: QuestId): QuestStage {
    const record = this.records.get(id)
    if (record) return record.stage
    return this.finished >= (QUESTS[id].after ?? 0) ? 'available' : 'locked'
  }

  /** 終えた依頼の数 */
  get finished (): number {
    return [...this.records.values()].filter(({ stage }) => stage === 'done').length
  }

  /** 進み具合。[今の数, 必要な数] */
  progressOf (id: QuestId, facts: QuestFacts): [number, number] {
    const { goal } = QUESTS[id]
    const record = this.records.get(id)
    const need = needOf(goal)
    if (record && record.stage !== 'active') return [need, need]
    if (goal.type === 'inspect') return [Math.min(need, this.inscriptions.size), need]
    if (goal.type === 'bring') return [facts.has(goal.item) ? 1 : 0, need]
    // 相手に渡したときに、進行中ではなくなる
    if (goal.type === 'deliver') return [0, need]
    if (goal.kind === 'beast') return [facts.beastSlain ? 1 : 0, need]
    return [Math.min(need, record?.count ?? 0), need]
  }

  /** この人物から受けられる依頼、または報告できる依頼 */
  offeredBy (person: PersonId): { id: QuestId, stage: QuestStage }[] {
    return QUEST_ORDER.filter((id) => QUESTS[id].giver === person).map((id) => ({ id, stage: this.stageOf(id) }))
      .filter(({ stage }) => stage !== 'locked' && stage !== 'done')
  }

  /** この人物に渡す、進行中の届け物 */
  deliveriesTo (person: PersonId): { id: QuestId, goal: Delivery }[] {
    return QUEST_ORDER.flatMap((id) => {
      const { goal } = QUESTS[id]
      return goal.type === 'deliver' && goal.to === person && this.stageOf(id) === 'active' ? [{ id, goal }] : []
    })
  }

  accept (id: QuestId): boolean {
    if (this.stageOf(id) !== 'available') return false
    this.records.set(id, { stage: 'active', count: 0 })
    return true
  }

  /** home は、倒した敵が居着いていた所 */
  countSlain (kind: EnemyKind, home?: Point): void {
    for (const [id, record] of this.records) {
      const { goal } = QUESTS[id]
      if (record.stage !== 'active' || goal.type !== 'slay' || goal.kind !== kind) continue
      const { at } = goal
      if (!at || (home && Math.hypot(home.x - at.x, home.z - at.z) < at.radius)) record.count++
    }
  }

  /** 条件のそろった依頼を、報告を待つ状態にする。新しくそろったものを返す */
  settle (facts: QuestFacts): QuestId[] {
    const reached: QuestId[] = []
    for (const [id, record] of this.records) {
      if (record.stage !== 'active') continue
      const [count, need] = this.progressOf(id, facts)
      if (count < need) continue
      record.stage = 'ready'
      reached.push(id)
    }
    return reached
  }

  /** 届け物を相手に渡した。報告を待つ状態にする */
  deliver (id: QuestId): void {
    const record = this.records.get(id)
    if (record?.stage === 'active') record.stage = 'ready'
  }

  complete (id: QuestId): boolean {
    const record = this.records.get(id)
    if (record?.stage !== 'ready') return false
    record.stage = 'done'
    return true
  }

  reset (): void {
    this.records.clear()
    this.inscriptions.clear()
  }
}
