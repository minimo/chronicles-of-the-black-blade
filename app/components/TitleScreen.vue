<script setup lang="ts">
import { nextTick, onMounted, ref } from 'vue'
import { DEFAULT_NAME, NAME_LENGTH } from '~~/game/systems/saveData'
import { useGameStore } from '~/stores/game'
import { parchmentImage } from '~/utils/parchmentImage'

const store = useGameStore()
const emit = defineEmits<{ start: [name: string], continue: [] }>()
const name = ref('')
const field = ref<HTMLInputElement | null>(null)
/** 記録があるときは、名前を尋ねる前に「はじめから」を選んでもらう */
const naming = ref(false)

// 旅を始めたときに羊皮紙がすぐ出るよう、ここで読み込んでおく
const { baseURL } = useRuntimeConfig().app
onMounted(() => { new Image().src = parchmentImage(baseURL) })

async function askName (): Promise<void> {
  naming.value = true
  await nextTick()
  field.value?.focus()
}
</script>

<template>
  <section
    data-testid="title-screen"
    class="absolute inset-0 flex flex-col justify-between bg-linear-to-r from-iron-950/95 via-iron-950/60 to-transparent p-[clamp(1.5rem,6vw,5rem)]"
  >
    <header>
      <h1 lang="en" class="text-[clamp(2.2rem,5.2vw,4.5rem)] leading-tight tracking-wide text-balance text-parchment">Chronicles of the Black Blade</h1>
      <p lang="en" class="mt-2 text-[clamp(1.1rem,2.2vw,1.7rem)] tracking-[0.2em] text-ember">The Cosmic Balance</p>
    </header>

    <div class="flex flex-col items-start gap-6">
      <p v-if="store.error" role="alert" class="max-w-md border-l-2 border-red-700 pl-4">{{ store.error }}</p>
      <MenuButton v-else-if="!store.ready" data-testid="start" disabled>読み込み中 {{ Math.round(store.progress * 100) }}%</MenuButton>
      <div v-else-if="store.save && !naming" class="grid justify-items-start gap-3">
        <div class="flex flex-wrap items-center gap-x-5 gap-y-2">
          <MenuButton data-testid="continue" data-default @click="emit('continue')">続きから</MenuButton>
          <p data-testid="save-summary" class="text-sm">
            {{ store.save.name }}<span class="ml-3 text-parchment-dim">{{ store.save.place }}付近　金貨 {{ store.save.gold }}</span>
          </p>
        </div>
        <MenuButton data-testid="new-game" @click="askName">はじめから</MenuButton>
      </div>
      <form v-else class="grid gap-3" @submit.prevent="emit('start', name)">
        <label class="grid gap-1.5 text-sm">
          <span class="text-parchment-dim">冒険者の名前</span>
          <input
            ref="field" v-model="name" data-testid="hero-name" type="text" :maxlength="NAME_LENGTH" :placeholder="DEFAULT_NAME"
            autocomplete="off" spellcheck="false"
            class="w-72 border border-iron-500/70 bg-iron-950/80 px-4 py-2 text-lg select-text placeholder:text-parchment-dim/50 focus:border-ember focus:outline-none"
          >
        </label>
        <p v-if="store.save" class="text-xs text-ember">始めると、{{ store.save.name }}の記録は消えます</p>
        <div class="flex flex-wrap gap-3">
          <MenuButton data-testid="start" data-default @click="emit('start', name)">旅を始める</MenuButton>
          <MenuButton v-if="store.save" data-testid="cancel-new" @click="naming = false">やめる</MenuButton>
        </div>
      </form>
      <p v-if="store.ready && store.device === 'keyboardMouse'" class="text-xs text-parchment-dim">
        PS4 / Xbox のコントローラーは、つないでボタンを押すと使えます
      </p>
      <ControlGuide class="sm:grid-cols-[auto_1fr_auto_1fr] [@media(max-height:46rem)]:text-xs" />
    </div>
  </section>
</template>
