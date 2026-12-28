<script setup lang="ts">
import { computed, onMounted, watch, ref } from 'vue'
import type { ItemId } from '~~/data/items'
import type { Piece } from '~~/game/systems/gear'
import type { JournalPage } from '~~/game/types'
import { useGameStore } from '~/stores/game'
import { gamepadLabel } from '~/utils/gamepadLabel'

const props = defineProps<{ drawMap: (canvas: HTMLCanvasElement) => void }>()
const emit = defineEmits<{
  close: [], page: [page: JournalPage], equip: [piece: Piece], unequip: [piece: Piece], use: [id: ItemId], discard: [piece: Piece]
}>()
const store = useGameStore()
const body = ref<HTMLElement | null>(null)
/** 品物の操作の一覧を、頁の手前に開いている */
const nested = ref(false)

const PAGES: { id: JournalPage, label: string }[] = [
  { id: 'items', label: '所持品' }, { id: 'status', label: 'ステータス' }, { id: 'quests', label: '依頼' }, { id: 'map', label: '地図' }
]
const closeKey = computed(() => store.device === 'keyboardMouse' ? 'Esc' : gamepadLabel(store.device, 'back'))
const closeLabel = computed(() => nested.value ? '戻る' : '閉じる')
/** 頁をめくるボタン。マウスとキーボードでは隠すが、見出しの位置が変わらないよう、場所は空けておく */
const tabKeys = computed(() => {
  const { device } = store
  const kind = device === 'keyboardMouse' ? 'playstation' : device
  return { shown: kind === device, previous: gamepadLabel(kind, 'previousTab'), next: gamepadLabel(kind, 'nextTab') }
})

/** 見出しではなく、頁の中を選ぶ。選べる物がない頁では、頁の全体を選ぶ */
function enter (): void {
  const first = body.value?.querySelector<HTMLElement>('[data-default]') ?? body.value
  first?.focus()
}

/** 1つ手前へ戻る。手前に開いた一覧に「やめる」があればそれを押し、なければ手帳を閉じる */
function goBack (): void {
  const cancel = body.value?.querySelector<HTMLElement>('[data-cancel]')
  if (cancel) cancel.click()
  else emit('close')
}

onMounted(enter)
watch(() => store.journal?.page, () => {
  nested.value = false
  enter()
}, { flush: 'post' })
</script>

<template>
  <section
    v-if="store.journal" role="dialog" aria-label="手帳" data-testid="journal"
    class="absolute inset-0 grid grid-rows-[minmax(0,1fr)] place-items-center bg-iron-950/65 p-3 sm:p-6"
  >
    <div class="panel-leather grid h-full max-h-[52rem] w-full max-w-5xl grid-rows-[auto_minmax(0,1fr)] gap-4 p-5 sm:p-7">
      <header class="flex flex-wrap items-center gap-x-2 gap-y-3">
        <nav class="flex items-center gap-1" aria-label="頁">
          <ButtonGlyph :label="tabKeys.previous" shape="bumper" data-testid="tab-previous" class="sm:mr-1" :class="{ invisible: !tabKeys.shown }" />
          <button
            v-for="{ id, label } in PAGES" :key="id" type="button" :data-testid="`tab-${id}`" :aria-current="id === store.journal.page ? 'page' : undefined"
            class="cursor-pointer border-b-2 px-1 py-2 tracking-widest max-sm:text-sm whitespace-nowrap transition-colors sm:px-5 hover:text-white focus-visible:outline-1 focus-visible:outline-ember"
            :class="id === store.journal.page ? 'border-ember text-parchment' : 'border-transparent text-parchment-dim'"
            @click="id === store.journal.page ? enter() : emit('page', id)"
          >
            {{ label }}
          </button>
          <ButtonGlyph :label="tabKeys.next" shape="bumper" data-testid="tab-next" class="sm:ml-1" :class="{ invisible: !tabKeys.shown }" />
        </nav>
        <button
          type="button" data-close data-testid="close-journal" class="ml-auto cursor-pointer px-3 py-2 text-sm text-parchment-dim hover:text-white focus-visible:outline-1 focus-visible:outline-ember"
          @click="goBack"
        >
          <KeyLabel :text="closeKey" class="mr-2 text-xs text-ember" />{{ closeLabel }}
        </button>
      </header>

      <div class="panel-parchment relative grid min-h-0 grid-rows-[minmax(0,1fr)]">
        <OrnateCorners class="m-1 text-[#2c160b]/80 [--corner:1.75rem] max-sm:hidden" />
        <!-- コントローラーと矢印キーで移れるのは、この中だけ。選べる物がない頁では、頁の全体を選ぶ -->
        <div ref="body" data-layer tabindex="-1" class="relative overflow-auto p-5 outline-none! [container-type:size] sm:p-8">
          <JournalItems
            v-if="store.journal.page === 'items'" :journal="store.journal" @menu="nested = $event"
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
