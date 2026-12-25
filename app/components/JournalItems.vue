<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { BAG_SLOTS, DISCARDABLE_KINDS, ITEMS, STACK_LIMITS, USABLE_KINDS, type EquipSlot, type ItemId, type ItemKind } from '~~/data/items'
import type { JournalView } from '~~/game/types'
import { useGameStore } from '~/stores/game'
import { gamepadLabel } from '~/utils/gamepadLabel'

const props = defineProps<{ journal: JournalView }>()
const emit = defineEmits<{ equip: [id: ItemId], unequip: [id: ItemId], use: [id: ItemId], discard: [id: ItemId] }>()
const store = useGameStore()
const root = ref<HTMLElement | null>(null)

const KINDS: Record<ItemKind, string> = { sword: '剣', shield: '盾', armor: '鎧', potion: '道具', quest: '依頼の品', relic: '古代の遺物' }
/** 品物の後ろに差す光の色 */
const TINTS: Record<ItemKind, string> = { sword: '#343a41', shield: '#3b332a', armor: '#383532', potion: '#3f1d18', quest: '#3f3623', relic: '#23382f' }
/** 外している間にできなくなること */
const UNWORN: Record<EquipSlot, string> = {
  sword: '剣を外している間は、斬れない。', shield: '盾を外している間は、構えて受けられない。', armor: '鎧を外している間は、受ける傷が深くなる。'
}

const selectedId = ref(props.journal.items[0]?.id)
/** 捨ててよいかを確かめている間 */
const discarding = ref(false)
const empty = computed(() => Math.max(0, BAG_SLOTS - props.journal.items.length))
const confirmKey = computed(() => store.device === 'keyboardMouse' ? null : gamepadLabel(store.device, 'confirm'))

const selected = computed(() => {
  const entry = props.journal.items.find(({ id }) => id === selectedId.value)
  if (!entry) return null
  const { kind, power, ...item } = ITEMS[entry.id]
  const slot: EquipSlot | null = kind === 'sword' || kind === 'shield' || kind === 'armor' ? kind : null
  return {
    ...entry, ...item, kind, slot, limit: STACK_LIMITS[kind], usable: USABLE_KINDS.includes(kind), discardable: DISCARDABLE_KINDS.includes(kind),
    gear: slot && power !== undefined ? { label: slot === 'sword' ? '攻撃力' : '防御力', power, change: changeOf(slot, entry.equipped ? 0 : power) } : null
  }
})
const healthy = computed(() => props.journal.health >= props.journal.maxHealth)

/** その部位の値が next になったときの、全体の攻撃力か防御力の変化 */
function changeOf (slot: EquipSlot, next: number): { from: number, to: number } {
  const { equipment, attack, defense } = props.journal
  const worn = equipment[slot]
  const from = slot === 'sword' ? attack : defense
  return { from, to: from - (worn ? ITEMS[worn].power ?? 0 : 0) + next }
}

function select (id: ItemId): void {
  if (id === selectedId.value) return
  selectedId.value = id
  discarding.value = false
}

async function focusOn (selector: string): Promise<void> {
  await nextTick()
  root.value?.querySelector<HTMLElement>(selector)?.focus()
}

/** キーボードとコントローラーで決定したら、右側の操作へ移る。マウスのクリックでは、選ぶだけ */
function choose (event: MouseEvent, id: ItemId): void {
  select(id)
  if (event.detail === 0) void focusOn('[data-action]:enabled')
}

function toggle ({ id, equipped }: { id: ItemId, equipped: boolean }): void {
  if (equipped) emit('unequip', id)
  else emit('equip', id)
}

function askDiscard (asking: boolean): void {
  discarding.value = asking
  void focusOn(asking ? '[data-testid="cancel-discard"]' : '[data-testid="discard"]')
}

function discard (id: ItemId): void {
  emit('discard', id)
  askDiscard(false)
}

// 最後の1つを捨てたら、空いた所へ詰まってきた隣の物を選ぶ
watch(() => props.journal.items, (items, before) => {
  if (items.some(({ id }) => id === selectedId.value)) return
  const index = before.findIndex(({ id }) => id === selectedId.value)
  selectedId.value = items[Math.min(index, items.length - 1)]?.id
  void focusOn('[data-default]')
})
</script>

<template>
  <div ref="root" data-spatial class="grid min-h-full gap-x-9 gap-y-6 md:grid-cols-2">
    <section data-group aria-label="荷物" class="grid content-start gap-3">
      <h2 class="flex items-baseline gap-4 text-sm tracking-widest text-[#6b2412]">
        荷物
        <span v-if="confirmKey" data-testid="action-hint" class="text-xs tracking-normal"><span class="mr-2 font-bold">{{ confirmKey }}</span>操作を選ぶ</span>
        <span data-testid="bag" class="ml-auto tabular-nums" :class="{ 'font-bold': empty === 0 }">{{ journal.items.length }} / {{ BAG_SLOTS }}</span>
      </h2>
      <ul class="bag-tray grid grid-cols-6 gap-1.5 p-2.5">
        <li v-for="{ id, count, equipped } in journal.items" :key="id">
          <button
            type="button" :data-testid="`item-${id}`" :data-default="id === selectedId || undefined" :aria-current="id === selectedId || undefined"
            :data-equipped="equipped" :aria-label="`${ITEMS[id].name}${count > 1 ? ` ${count}個` : ''}${equipped ? ' 装備中' : ''}`"
            class="slot-well grid aspect-square w-full cursor-pointer place-items-center outline-offset-1! focus-visible:outline-2 focus-visible:outline-ember"
            :class="{ 'slot-chosen': id === selectedId }" :style="{ '--tint': TINTS[ITEMS[id].kind] }"
            @focus="select(id)" @click="choose($event, id)"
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
      v-if="selected" data-group data-testid="item-detail" :data-item="selected.id" aria-label="選んだ物" aria-live="polite"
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
      <p class="leading-relaxed">{{ selected.description }}</p>
      <dl class="grid grid-cols-[1fr_auto] gap-y-1.5 text-sm">
        <template v-if="selected.gear">
          <dt>{{ selected.gear.label }}</dt><dd class="text-right tabular-nums">{{ selected.gear.power }}</dd>
          <dt>{{ selected.equipped ? '外すと' : '装備すると' }}</dt>
          <dd data-testid="gear-change" class="text-right tabular-nums">全体の{{ selected.gear.label }} {{ selected.gear.change.from }} → {{ selected.gear.change.to }}</dd>
        </template>
        <template v-if="selected.limit > 1">
          <dt>持っている数</dt><dd data-testid="item-count" class="text-right tabular-nums">{{ selected.count }} / {{ selected.limit }}</dd>
        </template>
        <template v-if="selected.value">
          <dt>売値</dt><dd class="text-right tabular-nums">金貨 {{ selected.value }}</dd>
        </template>
        <template v-if="selected.kind === 'quest'">
          <dt>依頼に関わる物</dt><dd class="text-right">捨てられない</dd>
        </template>
      </dl>
      <div class="ornate-rule" />

      <div v-if="discarding" role="group" aria-label="捨てる前の確かめ" class="grid gap-3">
        <p class="text-sm">{{ selected.name }}を1つ捨てる。捨てた物は戻らない。</p>
        <div class="flex gap-3">
          <button type="button" data-testid="confirm-discard" class="button-ink" @click="discard(selected.id)">捨てる</button>
          <button type="button" data-testid="cancel-discard" class="button-ink" @click="askDiscard(false)">やめる</button>
        </div>
      </div>
      <div v-else class="grid gap-3">
        <div class="flex gap-3">
          <!-- 押しても選択が外れないよう、装備と取り外しは同じボタンで表す -->
          <button v-if="selected.slot" type="button" data-action :data-testid="selected.equipped ? 'unequip' : 'equip'" class="button-ink" @click="toggle(selected)">
            {{ selected.equipped ? '外す' : '装備する' }}
          </button>
          <button v-if="selected.usable" type="button" data-action data-testid="use" :disabled="healthy" class="button-ink" @click="emit('use', selected.id)">使う</button>
          <button v-if="selected.discardable" type="button" data-action data-testid="discard" class="button-ink" @click="askDiscard(true)">捨てる</button>
        </div>
        <p v-if="selected.slot && selected.equipped" class="text-xs opacity-80">{{ UNWORN[selected.slot] }}</p>
        <p v-if="selected.usable" class="text-xs opacity-80">{{ healthy ? '傷がないので、今は使えない。' : '手帳を閉じて、その場で飲む。' }}</p>
      </div>
    </section>
  </div>
</template>
