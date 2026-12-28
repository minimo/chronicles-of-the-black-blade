<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import { DEFAULT_NAME, NAME_LENGTH, SAVE_SLOTS, type SaveSlot } from '~~/game/systems/saveData'
import { useGameStore } from '~/stores/game'
import { parchmentImage } from '~/utils/parchmentImage'

const store = useGameStore()
const emit = defineEmits<{ start: [name: string, slot: SaveSlot], continue: [slot: SaveSlot] }>()
const name = ref('')
const field = ref<HTMLInputElement | null>(null)
/** 記録があるときは、名前を尋ねる前に「はじめから」を選んでもらう */
const naming = ref(false)

const slots = computed(() => SAVE_SLOTS.map((slot) => ({ slot, record: store.saves.records[slot] })))
const recorded = computed(() => slots.value.flatMap(({ slot, record }) => record ? [{ slot, record }] : []))
/** 新しい旅を記録する番号 */
const chosen = ref<SaveSlot>(1)
const overwritten = computed(() => store.saves.records[chosen.value])

// 旅を始めたときに羊皮紙がすぐ出るよう、ここで読み込んでおく
const { baseURL } = useRuntimeConfig().app
onMounted(() => { new Image().src = parchmentImage(baseURL) })

async function askName (): Promise<void> {
  // 前の旅を消さずに済むよう、空いている番号を先に勧める
  chosen.value = slots.value.find(({ record }) => !record)?.slot ?? store.saves.current
  naming.value = true
  await nextTick()
  field.value?.focus()
}
</script>

<template>
  <section
    data-testid="title-screen"
    class="absolute inset-0 flex flex-col justify-between gap-6 overflow-y-auto bg-linear-to-r from-iron-950/95 via-iron-950/60 to-transparent p-[clamp(1.5rem,6vw,5rem)] [@media(max-height:46rem)]:gap-4 [@media(max-height:46rem)]:py-7"
  >
    <header>
      <h1 lang="en" class="text-[clamp(2.2rem,5.2vw,4.5rem)] leading-tight tracking-wide text-balance text-parchment">Chronicles of the Black Blade</h1>
      <p lang="en" class="mt-2 text-[clamp(1.1rem,2.2vw,1.7rem)] tracking-[0.2em] text-ember">The Cosmic Balance</p>
    </header>

    <div class="flex flex-col items-start gap-6 [@media(max-height:46rem)]:gap-4">
      <p v-if="store.error" role="alert" class="max-w-md border-l-2 border-red-700 pl-4">{{ store.error }}</p>
      <MenuButton v-else-if="!store.ready" data-testid="start" disabled>読み込み中 {{ Math.round(store.progress * 100) }}%</MenuButton>
      <div v-else-if="recorded.length > 0 && !naming" class="grid justify-items-start gap-4">
        <section aria-labelledby="continue-heading" class="grid gap-2">
          <h2 id="continue-heading" class="text-sm tracking-widest text-parchment-dim">続きから</h2>
          <button
            v-for="{ slot, record } in recorded" :key="slot" type="button" :data-testid="`continue-${slot}`"
            :data-default="slot === store.saves.current || undefined"
            class="flex cursor-pointer flex-wrap items-baseline gap-x-4 gap-y-0.5 border border-iron-500/70 bg-linear-to-b from-iron-700 to-iron-900 px-5 py-2 text-left shadow-lg shadow-black/50 transition-colors hover:border-ember hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ember"
            @click="emit('continue', slot)"
          >
            <span class="text-sm tabular-nums text-ember">{{ slot }}</span>
            <span class="text-lg tracking-widest">{{ record.name }}</span>
            <span class="ml-auto text-sm text-parchment-dim">{{ record.place }}付近　金貨 {{ record.gold }}</span>
          </button>
        </section>
        <MenuButton data-testid="new-game" @click="askName">はじめから</MenuButton>
      </div>
      <form v-else class="grid gap-3" @submit.prevent="emit('start', name, chosen)">
        <label class="grid gap-1.5 text-sm">
          <span class="text-parchment-dim">旅人の名前</span>
          <input
            ref="field" v-model="name" data-testid="hero-name" type="text" :maxlength="NAME_LENGTH" :placeholder="DEFAULT_NAME"
            autocomplete="off" spellcheck="false"
            class="w-72 border border-iron-500/70 bg-iron-950/80 px-4 py-2 text-lg select-text placeholder:text-parchment-dim/50 focus:border-ember focus:outline-none"
          >
        </label>
        <fieldset v-if="recorded.length > 0" class="grid gap-1.5 text-sm">
          <legend class="mb-1.5 text-parchment-dim">記録する場所</legend>
          <div class="flex flex-wrap gap-2">
            <label
              v-for="{ slot, record } in slots" :key="slot"
              class="flex cursor-pointer items-center gap-2 border border-iron-500/70 bg-iron-950/80 px-4 py-2 transition-colors hover:border-ember has-checked:border-ember has-checked:bg-iron-700"
            >
              <input v-model="chosen" type="radio" name="slot" :value="slot" :data-testid="`slot-${slot}`" class="accent-ember">
              <span class="tabular-nums text-ember">{{ slot }}</span>
              <span :class="{ 'text-parchment-dim': !record }">{{ record?.name ?? '空き' }}</span>
            </label>
          </div>
        </fieldset>
        <p v-if="overwritten" data-testid="overwrite-warning" class="text-xs text-ember">始めると、{{ overwritten.name }}の記録は消えます</p>
        <div class="flex flex-wrap gap-3">
          <MenuButton data-testid="start" data-default @click="emit('start', name, chosen)">{{ overwritten ? '記録を消して旅を始める' : '旅を始める' }}</MenuButton>
          <MenuButton v-if="recorded.length > 0" data-testid="cancel-new" @click="naming = false">やめる</MenuButton>
        </div>
      </form>
      <p v-if="store.ready && store.device === 'keyboardMouse'" class="text-xs text-parchment-dim">
        PS4 / Xbox のコントローラーは、つないでボタンを押すと使えます
      </p>
      <!-- 低い画面では、一覧が下へはみ出さないよう、絵と行間を詰める -->
      <ControlGuide class="sm:grid-cols-[auto_1fr_auto_1fr] lg:grid-cols-[auto_1fr_auto_1fr_auto_1fr] [@media(max-height:46rem)]:text-xs [@media(max-height:42rem)]:gap-y-1 [@media(max-height:42rem)]:[&_[data-shape]]:[zoom:.8]" />
    </div>
  </section>
</template>
