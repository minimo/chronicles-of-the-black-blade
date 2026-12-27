<script setup lang="ts">
import { computed, nextTick, ref, shallowRef, watch } from 'vue'
import { BAG_SLOTS, DISCARDABLE_KINDS, ITEMS, STACK_LIMITS, USABLE_KINDS, type EquipSlot, type ItemId, type ItemKind } from '~~/data/items'
import type { JournalView } from '~~/game/types'
import { useGameStore } from '~/stores/game'
import { gamepadLabel } from '~/utils/gamepadLabel'

const props = defineProps<{ journal: JournalView }>()
const emit = defineEmits<{ equip: [id: ItemId], unequip: [id: ItemId], use: [id: ItemId], discard: [id: ItemId], menu: [open: boolean] }>()
const store = useGameStore()
const root = ref<HTMLElement | null>(null)

const KINDS: Record<ItemKind, string> = { sword: '剣', shield: '盾', armor: '鎧', potion: '道具', quest: '依頼の品', relic: '古代の遺物', spoil: '戦利品' }
/** 品物の後ろに差す光の色 */
const TINTS: Record<ItemKind, string> = { sword: '#343a41', shield: '#3b332a', armor: '#383532', potion: '#3f1d18', quest: '#3f3623', relic: '#23382f', spoil: '#3b2a1e' }
/** 外している間にできなくなること */
const UNWORN: Record<EquipSlot, string> = {
  sword: '剣を外している間は、斬れない。', shield: '盾を外している間は、構えて受けられない。', armor: '鎧を外している間は、受ける傷が深くなる。'
}

const selectedKey = ref(props.journal.items[0]?.key)
/** 操作の一覧を開いている品物の枠。閉じている間は null */
const opened = shallowRef<HTMLElement | null>(null)
const empty = computed(() => Math.max(0, BAG_SLOTS - props.journal.items.length))
const confirmKey = computed(() => store.device === 'keyboardMouse' ? 'Space' : gamepadLabel(store.device, 'confirm'))

const selected = computed(() => {
  const entry = props.journal.items.find(({ key }) => key === selectedKey.value)
  if (!entry) return null
  const { kind, power, ...item } = ITEMS[entry.id]
  const slot: EquipSlot | null = kind === 'sword' || kind === 'shield' || kind === 'armor' ? kind : null
  return {
    ...entry, ...item, kind, slot, limit: STACK_LIMITS[kind],
    wearable: slot !== null && (entry.equipped || props.journal.equipment[slot] !== entry.id),
    usable: USABLE_KINDS.includes(kind), discardable: DISCARDABLE_KINDS.includes(kind) && !entry.equipped,
    gear: slot && power !== undefined ? { label: slot === 'sword' ? '攻撃力' : '防御力', power, change: changeOf(slot, entry.equipped ? 0 : power) } : null
  }
})
const healthy = computed(() => props.journal.health >= props.journal.maxHealth)
/** 装備する、外す、使う、捨てるのどれかができる。依頼の品には、できる操作がない */
const operable = computed(() => selected.value !== null && (selected.value.wearable || selected.value.usable || selected.value.discardable))
const note = computed(() => {
  const item = selected.value
  if (item?.slot && item.equipped) return UNWORN[item.slot]
  if (item?.slot && !item.wearable) return '同じ物を、もう身に着けている。'
  if (item?.usable) return healthy.value ? '傷がないので、今は使えない。' : '使うと手帳を閉じ、その場で飲む。'
  return null
})

/** その部位の値が next になったときの、全体の攻撃力か防御力の変化 */
function changeOf (slot: EquipSlot, next: number): { from: number, to: number } {
  const { equipment, attack, defense } = props.journal
  const worn = equipment[slot]
  const from = slot === 'sword' ? attack : defense
  return { from, to: from - (worn ? ITEMS[worn].power ?? 0 : 0) + next }
}

function select (key: string): void {
  if (key === selectedKey.value) return
  selectedKey.value = key
  opened.value = null
}

/** 決定かクリックで選ぶと、その枠の右に操作の一覧を開く。同じ物をもう一度選ぶと閉じる */
function choose (event: MouseEvent, key: string): void {
  select(key)
  if (opened.value) closeMenu()
  else if (operable.value) opened.value = event.currentTarget as HTMLElement
}

/** 操作の一覧を閉じ、品物の選択へ戻る */
function closeMenu (): void {
  opened.value = null
  void nextTick(() => root.value?.querySelector<HTMLElement>('[data-default]')?.focus())
}

/** 操作を決めたら、一覧を閉じてから伝える */
function act (action: 'equip' | 'unequip' | 'use' | 'discard', id: ItemId): void {
  closeMenu()
  // 身に着けた物は、同じ武具の先頭の枠に出るので、選択もそこへ移す
  if (action === 'equip') {
    selectedKey.value = props.journal.items.find((item) => item.id === id)?.key
    emit('equip', id)
  } else if (action === 'unequip') emit('unequip', id)
  else if (action === 'use') emit('use', id)
  else emit('discard', id)
}

watch(opened, (slot) => emit('menu', slot !== null))

// 最後の1つを捨てたら、空いた所へ詰まってきた隣の物を選ぶ
watch(() => props.journal.items, (items, before) => {
  if (items.some(({ key }) => key === selectedKey.value)) return
  const index = before.findIndex(({ key }) => key === selectedKey.value)
  selectedKey.value = items[Math.min(index, items.length - 1)]?.key
  closeMenu()
})
</script>

<template>
  <div ref="root" data-spatial class="bag-page relative grid min-h-full gap-x-9 gap-y-6">
    <section data-group aria-label="荷物" class="grid content-start gap-3">
      <h2 class="flex items-baseline gap-4 text-sm tracking-widest text-[#6b2412]">
        荷物
        <span v-if="operable" data-testid="action-hint" class="text-xs tracking-normal"><span class="mr-2 font-bold">{{ confirmKey }}</span>操作を選ぶ</span>
        <span data-testid="bag" class="ml-auto tabular-nums" :class="{ 'font-bold': empty === 0 }">{{ journal.items.length }} / {{ BAG_SLOTS }}</span>
      </h2>
      <ul class="bag-tray grid grid-cols-6 gap-1.5 p-2.5">
        <li v-for="{ key, id, count, equipped } in journal.items" :key="key">
          <button
            type="button" :data-testid="`item-${key}`" :data-default="key === selectedKey || undefined" :aria-current="key === selectedKey || undefined" :aria-expanded="key === selectedKey && opened !== null"
            :data-equipped="equipped" :aria-label="`${ITEMS[id].name}${count > 1 ? ` ${count}個` : ''}${equipped ? ' 装備中' : ''}`"
            class="slot-well grid aspect-square w-full cursor-pointer place-items-center outline-offset-1! focus-visible:outline-2 focus-visible:outline-ember"
            :class="{ 'slot-chosen': key === selectedKey }" :style="{ '--tint': TINTS[ITEMS[id].kind] }"
            @focus="select(key)" @click="choose($event, key)"
          >
            <ItemIcon :id="id" class="size-[84%]" />
            <span v-if="equipped" class="equip-plate absolute inset-x-0 bottom-0 z-1 mx-auto w-fit px-2 py-0.75 text-[10px] max-sm:px-1.5 max-sm:py-0.5 max-sm:text-[8px]">装備</span>
            <span
              v-if="count > 1"
              class="absolute right-1 bottom-1 z-1 min-w-4 border border-[#4d463d] bg-[#0c0a09]/90 px-0.5 text-center text-[11px] leading-3.5 tabular-nums text-[#d9c8a4]"
            >{{ count }}</span>
          </button>
        </li>
        <li v-for="i in empty" :key="i" data-testid="empty-slot" class="slot-empty aspect-square" />
      </ul>
    </section>

    <section
      v-if="selected" data-testid="item-detail" :data-item="selected.id" aria-label="選んだ物" aria-live="polite"
      class="grid content-start gap-4"
    >
      <div class="flex items-center gap-5">
        <span class="slot-well grid size-36 shrink-0 place-items-center text-[#7d705c] [--corner:2.1rem] [--frame-width:12px]" :style="{ '--tint': TINTS[selected.kind] }">
          <OrnateCorners class="m-2 opacity-70" />
          <ItemIcon :id="selected.id" class="relative size-26" />
        </span>
        <div class="grid justify-items-start gap-1.5">
          <span class="text-xs tracking-widest text-[#6b2412]">{{ KINDS[selected.kind] }}</span>
          <h3 class="text-xl tracking-wide">{{ selected.name }}</h3>
          <span v-if="selected.equipped" class="equip-plate relative px-3.5 py-1.25 text-xs">装備中</span>
        </div>
      </div>
      <div class="ornate-rule" />
      <!-- 選び直しても下の線が動かないよう、説明は3行分、数値は2行分の高さをいつも取る -->
      <p data-testid="item-description" class="min-h-[3lh] leading-relaxed">{{ selected.description }}</p>
      <dl class="grid min-h-11.5 grid-cols-[1fr_auto] content-start gap-y-1.5 text-sm">
        <template v-if="selected.gear">
          <dt>{{ selected.gear.label }}</dt><dd class="text-right tabular-nums">{{ selected.gear.power }}</dd>
          <dt>{{ selected.equipped ? '外すと' : '装備すると' }}</dt>
          <dd data-testid="gear-change" class="text-right tabular-nums">全体の{{ selected.gear.label }} {{ selected.gear.change.from }} → {{ selected.gear.change.to }}</dd>
        </template>
        <template v-if="selected.limit > 1">
          <dt>持っている数</dt><dd data-testid="item-count" class="text-right tabular-nums">{{ selected.count }} / {{ selected.limit }}</dd>
        </template>
        <template v-if="selected.kind === 'quest'">
          <dt>依頼に関わる物</dt><dd class="text-right">捨てられない</dd>
        </template>
      </dl>
      <template v-if="note">
        <div class="ornate-rule" />
        <p data-testid="item-note" class="text-xs opacity-80">{{ note }}</p>
      </template>
    </section>

    <JournalItemMenu
      v-if="selected && opened" :key="selected.id" :item="selected" :healthy="healthy" :anchor="opened"
      @equip="act('equip', selected.id)" @unequip="act('unequip', selected.id)" @use="act('use', selected.id)" @discard="act('discard', selected.id)"
      @close="closeMenu"
    />
  </div>
</template>
