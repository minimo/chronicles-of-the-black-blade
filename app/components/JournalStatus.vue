<script setup lang="ts">
import { computed } from 'vue'
import type { EquipSlot } from '~~/data/items'
import { idOf, nameOf } from '~~/game/systems/gear'
import type { JournalView } from '~~/game/types'

const props = defineProps<{ journal: JournalView }>()

const SLOTS: { slot: EquipSlot, label: string }[] = [{ slot: 'sword', label: '剣' }, { slot: 'shield', label: '盾' }, { slot: 'armor', label: '鎧' }]
const gauges = computed(() => {
  const { health, maxHealth, stamina, maxStamina, mana, maxMana } = props.journal
  return [['体力', health, maxHealth], ['スタミナ', stamina, maxStamina], ...(mana === null ? [] : [['魔力', mana, maxMana] as const])] as const
})
const balanceText = computed(() => {
  const value = Math.round(props.journal.balance ?? 0)
  return value === 0 ? '釣り合っている' : `${value < 0 ? '法' : '混沌'}へ ${Math.abs(value)} 傾いている`
})
</script>

<template>
  <div data-testid="status" class="grid gap-x-12 gap-y-7 md:grid-cols-2">
    <div class="grid content-start gap-4">
      <h2 data-testid="journal-name" class="text-xl tracking-widest">{{ journal.name }}</h2>
      <div class="ornate-rule" />
      <dl class="grid grid-cols-[1fr_auto] gap-y-2">
        <template v-for="[label, value, max] in gauges" :key="label">
          <dt>{{ label }}</dt><dd class="text-right tabular-nums">{{ Math.ceil(value) }} / {{ max }}</dd>
        </template>
        <dt>金貨</dt><dd data-testid="gold" class="text-right tabular-nums">{{ journal.gold }}</dd>
        <dt>時刻</dt><dd data-testid="time" class="text-right tabular-nums">{{ journal.time }}</dd>
      </dl>
      <p v-if="journal.balance !== null" data-testid="journal-balance" class="border-t border-[#7d6138]/50 pt-3 text-sm leading-relaxed">宇宙の均衡は{{ balanceText }}。</p>
    </div>
    <div class="grid content-start gap-4">
      <h2 class="text-xl tracking-widest">装備</h2>
      <div class="ornate-rule" />
      <ul class="grid gap-2">
        <li v-for="{ slot, label } in SLOTS" :key="slot" :data-testid="`worn-${slot}`" class="grid grid-cols-[auto_2rem_1fr] items-center gap-x-4">
          <span class="slot-well grid size-14 place-items-center"><ItemIcon v-if="journal.equipment[slot]" :id="idOf(journal.equipment[slot])" class="size-11" /></span>
          <span class="text-sm text-[#6b2412]">{{ label }}</span>
          <span :class="{ 'opacity-60': !journal.equipment[slot] }">{{ journal.equipment[slot] ? nameOf(journal.equipment[slot]) : 'なし' }}</span>
        </li>
      </ul>
      <dl class="grid grid-cols-[1fr_auto] gap-y-2 border-t border-[#7d6138]/50 pt-3">
        <dt>攻撃力</dt><dd data-testid="attack" class="text-right tabular-nums">{{ journal.attack }}</dd>
        <dt>防御力</dt><dd data-testid="defense" class="text-right tabular-nums">{{ journal.defense }}</dd>
      </dl>
    </div>
  </div>
</template>
