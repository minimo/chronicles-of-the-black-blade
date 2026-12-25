<script setup lang="ts">
import { computed, nextTick, onMounted, watch, ref } from 'vue'
import { ITEMS, type ItemId, type ItemKind } from '~~/data/items'
import type { JournalPage } from '~~/game/types'
import { useGameStore } from '~/stores/game'
import { gamepadLabel } from '~/utils/gamepadLabel'

const props = defineProps<{ drawMap: (canvas: HTMLCanvasElement) => void }>()
const emit = defineEmits<{ close: [], page: [page: JournalPage], equip: [id: ItemId] }>()
const store = useGameStore()
const root = ref<HTMLElement | null>(null)

const PAGES: { id: JournalPage, label: string }[] = [{ id: 'items', label: '所持品' }, { id: 'quests', label: '依頼' }, { id: 'map', label: '地図' }]
const closeLabel = computed(() => store.device === 'keyboardMouse' ? 'Esc' : gamepadLabel(store.device, 'back'))
const tabHint = computed(() => store.device === 'keyboardMouse'
  ? null
  : `${gamepadLabel(store.device, 'previousTab')} / ${gamepadLabel(store.device, 'nextTab')}`)

const equipKey = computed(() => store.device === 'keyboardMouse' ? null : gamepadLabel(store.device, 'confirm'))

const GROUPS: { label: string, kinds: ItemKind[] }[] = [
  { label: '武具', kinds: ['sword', 'shield', 'armor'] }, { label: '道具', kinds: ['potion', 'quest'] }, { label: '古代の遺物', kinds: ['relic'] }
]
const groups = computed(() => GROUPS.map(({ label, kinds }) => ({
  label, items: (store.journal?.items ?? []).filter(({ id }) => kinds.includes(ITEMS[id].kind))
})).filter(({ items }) => items.length > 0))
const balanceText = computed(() => {
  const value = Math.round(store.journal?.balance ?? 0)
  return value === 0 ? '釣り合っている' : `${value < 0 ? '法' : '混沌'}へ ${Math.abs(value)} 傾いている`
})

async function focusFirst (): Promise<void> {
  await nextTick()
  root.value?.querySelector<HTMLElement>('[data-default]')?.focus()
}
onMounted(focusFirst)
// 頁をめくったら、見出しの選択も新しい頁へ移す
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
            :data-default="id === store.journal.page || undefined"
            class="cursor-pointer border-b-2 px-5 py-2 tracking-widest transition-colors hover:text-white focus-visible:outline-1 focus-visible:outline-ember"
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

      <div class="panel-parchment min-h-0 overflow-auto p-5 sm:p-7">
        <div v-if="store.journal.page === 'items'" class="grid gap-7 md:grid-cols-[15rem_1fr]">
          <div class="grid content-start gap-4">
            <h2 data-testid="journal-name" class="border-b border-[#7d6138]/50 pb-2 text-xl tracking-widest">{{ store.journal.name }}</h2>
            <dl class="grid grid-cols-[1fr_auto] gap-y-2">
              <dt>時刻</dt><dd data-testid="time" class="text-right tabular-nums">{{ store.journal.time }}</dd>
              <dt>攻撃力</dt><dd data-testid="attack" class="text-right tabular-nums">{{ store.journal.attack }}</dd>
              <dt>防御力</dt><dd data-testid="defense" class="text-right tabular-nums">{{ store.journal.defense }}</dd>
              <dt>金貨</dt><dd data-testid="gold" class="text-right tabular-nums">{{ store.journal.gold }}</dd>
            </dl>
            <p v-if="store.journal.balance !== null" data-testid="journal-balance" class="border-t border-[#7d6138]/50 pt-3 text-sm leading-relaxed">宇宙の均衡は{{ balanceText }}。</p>
          </div>
          <div class="grid content-start gap-5">
            <section v-for="{ label, items } in groups" :key="label" class="grid gap-1.5">
              <h3 class="flex items-baseline justify-between text-sm tracking-widest text-[#8a3f1c]">
                {{ label }}
                <span v-if="equipKey && label === '武具'" data-testid="equip-hint" class="text-xs tracking-normal">
                  <span class="mr-2 font-bold">{{ equipKey }}</span>装備する
                </span>
              </h3>
              <component
                :is="ITEMS[id].power ? 'button' : 'div'" v-for="{ id, count, equipped } in items" :key="id" :data-testid="`item-${id}`"
                :type="ITEMS[id].power ? 'button' : undefined" :tabindex="ITEMS[id].power ? undefined : 0" :aria-pressed="ITEMS[id].power ? equipped : undefined"
                class="grid grid-cols-[auto_1fr_auto] items-center gap-x-4 border px-3 py-2 text-left focus-visible:border-[#8a3f1c] focus-visible:outline-none"
                :class="[
                  equipped ? 'border-[#8a3f1c]/70 bg-[#6b4a22]/20' : 'border-transparent bg-[#6b4a22]/8',
                  { 'cursor-pointer hover:border-[#8a3f1c]': ITEMS[id].power }
                ]"
                @click="ITEMS[id].power && emit('equip', id)"
              >
                <ItemIcon :kind="ITEMS[id].kind" class="size-8" :class="id === 'blackSword' ? 'text-[#8c1626]' : 'text-[#4c3820]'" />
                <span>
                  {{ ITEMS[id].name }}<span v-if="count > 1" class="ml-2 text-sm tabular-nums">×{{ count }}</span>
                  <span class="block text-xs leading-relaxed opacity-80">{{ ITEMS[id].description }}</span>
                </span>
                <span class="text-right text-sm">
                  <span v-if="ITEMS[id].power" class="tabular-nums">{{ ITEMS[id].kind === 'sword' ? '攻撃力' : '防御力' }} {{ ITEMS[id].power }}</span>
                  <span v-else-if="ITEMS[id].value" class="tabular-nums">売値 {{ ITEMS[id].value }}</span>
                  <span v-if="equipped" class="block text-xs text-[#8a3f1c]">装備中</span>
                </span>
              </component>
            </section>
          </div>
        </div>
        <JournalQuests v-else-if="store.journal.page === 'quests'" :quests="store.journal.quests" />
        <JournalMap v-else :journal="store.journal" :draw-map="props.drawMap" />
      </div>
    </div>
  </section>
</template>
