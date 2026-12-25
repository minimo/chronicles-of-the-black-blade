<script setup lang="ts">
import { computed, nextTick, onMounted, watch, ref } from 'vue'
import type { ItemId } from '~~/data/items'
import type { JournalPage } from '~~/game/types'
import { useGameStore } from '~/stores/game'
import { gamepadLabel } from '~/utils/gamepadLabel'

const props = defineProps<{ drawMap: (canvas: HTMLCanvasElement) => void }>()
const emit = defineEmits<{
  close: [], page: [page: JournalPage], equip: [id: ItemId], unequip: [id: ItemId], use: [id: ItemId], discard: [id: ItemId]
}>()
const store = useGameStore()
const root = ref<HTMLElement | null>(null)

const PAGES: { id: JournalPage, label: string }[] = [
  { id: 'items', label: '所持品' }, { id: 'status', label: 'ステータス' }, { id: 'quests', label: '依頼' }, { id: 'map', label: '地図' }
]
const closeLabel = computed(() => store.device === 'keyboardMouse' ? 'Esc' : gamepadLabel(store.device, 'back'))
const tabHint = computed(() => store.device === 'keyboardMouse'
  ? null
  : `${gamepadLabel(store.device, 'previousTab')} / ${gamepadLabel(store.device, 'nextTab')}`)

async function focusFirst (): Promise<void> {
  await nextTick()
  root.value?.querySelector<HTMLElement>('[data-default]')?.focus()
}
onMounted(focusFirst)
// 頁をめくったら、選択も新しい頁へ移す。所持品では選んでいる物、ほかの頁では見出しを選ぶ
watch(() => store.journal?.page, focusFirst)
</script>

<template>
  <section
    v-if="store.journal" ref="root" role="dialog" aria-label="手帳" data-testid="journal"
    class="absolute inset-0 grid grid-rows-[minmax(0,1fr)] place-items-center bg-iron-950/65 p-3 sm:p-6"
  >
    <div class="panel-leather grid h-full max-h-[52rem] w-full max-w-5xl grid-rows-[auto_minmax(0,1fr)] gap-4 p-5 sm:p-7">
      <header class="flex flex-wrap items-center gap-x-2 gap-y-3">
        <nav class="flex gap-1" aria-label="頁">
          <button
            v-for="{ id, label } in PAGES" :key="id" type="button" :data-testid="`tab-${id}`" :aria-current="id === store.journal.page ? 'page' : undefined"
            :data-default="(id === store.journal.page && id !== 'items') || undefined"
            class="cursor-pointer border-b-2 px-2.5 py-2 tracking-widest whitespace-nowrap transition-colors sm:px-5 hover:text-white focus-visible:outline-1 focus-visible:outline-ember"
            :class="id === store.journal.page ? 'border-ember text-parchment' : 'border-transparent text-parchment-dim'"
            @click="emit('page', id)"
          >
            {{ label }}
          </button>
        </nav>
        <span v-if="tabHint" class="text-xs text-ember">{{ tabHint }}</span>
        <button
          type="button" data-testid="close-journal" class="ml-auto cursor-pointer px-3 py-2 text-sm text-parchment-dim hover:text-white focus-visible:outline-1 focus-visible:outline-ember"
          @click="emit('close')"
        >
          <span class="mr-2 text-xs text-ember">{{ closeLabel }}</span>閉じる
        </button>
      </header>

      <div class="panel-parchment relative grid min-h-0 grid-rows-[minmax(0,1fr)]">
        <OrnateCorners class="m-1 text-[#2c160b]/80 [--corner:1.75rem] max-sm:hidden" />
        <div class="relative overflow-auto p-5 sm:p-8">
          <JournalItems
            v-if="store.journal.page === 'items'" :journal="store.journal"
            @equip="emit('equip', $event)" @unequip="emit('unequip', $event)" @use="emit('use', $event)" @discard="emit('discard', $event)"
          />
          <JournalStatus v-else-if="store.journal.page === 'status'" :journal="store.journal" />
          <JournalQuests v-else-if="store.journal.page === 'quests'" :quests="store.journal.quests" />
          <JournalMap v-else :journal="store.journal" :draw-map="props.drawMap" />
        </div>
      </div>
    </div>
  </section>
</template>
