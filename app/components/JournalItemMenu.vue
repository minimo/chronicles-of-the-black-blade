<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import type { ItemId } from '~~/data/items'

/** 選んだ品物の枠の右に出す、操作の一覧 */
const props = defineProps<{
  /** wearable は、着けるか外せる武具 */
  item: { id: ItemId, name: string, wearable: boolean, equipped: boolean, usable: boolean, discardable: boolean }
  /** 傷がなく、薬を使えない */
  healthy: boolean
  /** 選んだ品物の枠 */
  anchor: HTMLElement
}>()
const emit = defineEmits<{ equip: [], unequip: [], use: [], discard: [], close: [] }>()

/** 品物の枠との間 (px) */
const GAP = 6

const root = ref<HTMLElement | null>(null)
const position = ref({ left: '0px', top: '0px' })
/** 捨ててよいかを確かめている間 */
const discarding = ref(false)
/** 開いたときに選んでおく操作 */
const first = computed(() => props.item.wearable ? 'wear' : props.item.usable && !props.healthy ? 'use' : 'discard')

/** 枠の右に置く。頁からはみ出すなら左に置き、下にはみ出す分は上へずらす */
function place (): void {
  const menu = root.value
  const page = menu?.parentElement?.closest('[data-layer]')?.getBoundingClientRect()
  const origin = menu?.offsetParent?.getBoundingClientRect()
  if (!menu || !page || !origin) return
  const slot = props.anchor.getBoundingClientRect()
  const right = slot.right + GAP
  const left = right + menu.offsetWidth <= page.right ? right : Math.max(page.left, slot.left - GAP - menu.offsetWidth)
  const top = Math.max(page.top, Math.min(slot.top, page.bottom - menu.offsetHeight))
  position.value = { left: `${left - origin.left}px`, top: `${top - origin.top}px` }
}

async function askDiscard (asking: boolean): Promise<void> {
  discarding.value = asking
  await nextTick()
  place()
  root.value?.querySelector<HTMLElement>(asking ? '[data-default]' : '[data-testid="discard"]')?.focus()
}

function back (): void {
  if (discarding.value) void askDiscard(false)
  else emit('close')
}

/** 一覧の外を押したら閉じる。品物の枠と「戻る」は、押した側で閉じるので除く */
function closeOutside ({ target }: PointerEvent): void {
  if (target instanceof Element && !root.value?.contains(target) && !props.anchor.contains(target) && !target.closest('[data-close]')) emit('close')
}

onMounted(() => {
  place()
  root.value?.querySelector<HTMLElement>('[data-default]')?.focus()
  document.addEventListener('pointerdown', closeOutside)
  window.addEventListener('resize', place)
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', closeOutside)
  window.removeEventListener('resize', place)
})
</script>

<template>
  <div
    ref="root" role="group" :aria-label="`${item.name}の操作`" data-layer data-group data-testid="item-menu"
    class="action-plate absolute z-10 grid w-max min-w-32" :style="position"
  >
    <template v-if="discarding">
      <p class="px-3 pt-1.5 pb-2 text-xs leading-relaxed text-parchment-dim">1つ捨てる。<br>捨てた物は戻らない。</p>
      <button type="button" data-testid="confirm-discard" class="outline-none!" @click="emit('discard')">捨てる</button>
      <button type="button" data-cancel data-default data-testid="cancel-discard" class="outline-none!" @click="back">やめる</button>
    </template>
    <template v-else>
      <button
        v-if="item.wearable" type="button" :data-default="first === 'wear' || undefined" :data-testid="item.equipped ? 'unequip' : 'equip'" class="outline-none!"
        @click="item.equipped ? emit('unequip') : emit('equip')"
      >{{ item.equipped ? '外す' : '装備する' }}</button>
      <button
        v-if="item.usable" type="button" :data-default="first === 'use' || undefined" data-testid="use" :disabled="healthy" class="outline-none!"
        @click="emit('use')"
      >使う</button>
      <button
        v-if="item.discardable" type="button" :data-default="first === 'discard' || undefined" data-testid="discard" class="outline-none!"
        @click="askDiscard(true)"
      >捨てる</button>
      <button type="button" data-cancel data-testid="close-menu" class="outline-none!" @click="back">やめる</button>
    </template>
  </div>
</template>
