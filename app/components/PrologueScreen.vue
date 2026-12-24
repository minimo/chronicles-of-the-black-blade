<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { HERO_NAME_MARK, PROLOGUE } from '~~/data/prologue'
import { DEFAULT_NAME } from '~~/game/systems/saveData'
import { useGameStore } from '~/stores/game'
import { parchmentImage } from '~/utils/parchmentImage'

const store = useGameStore()
const emit = defineEmits<{ close: [] }>()
const root = ref<HTMLElement | null>(null)
const { baseURL } = useRuntimeConfig().app

interface Letter {
  char: string
  isName: boolean
  /** 書き出す順番 */
  order: number
}

const letters: Letter[] = []
function compose (text: string, isName = false): Letter[] {
  const added = [...text].map((char, index) => ({ char, isName, order: letters.length + index }))
  letters.push(...added)
  return added
}

const name = store.save?.name ?? DEFAULT_NAME
const paragraphs = PROLOGUE.paragraphs.map((paragraph) =>
  paragraph.split(HERO_NAME_MARK).flatMap((part, index) => [...(index > 0 ? compose(name, true) : []), ...compose(part)]))
const signature = compose(PROLOGUE.signature)

/** 書き終えた文字の数 */
const written = ref(0)
const finished = computed(() => written.value >= letters.length)
let timer = 0

function pauseAfter ({ char }: Letter): number {
  const { letter, comma, period } = PROLOGUE.pace
  return char === '。' ? period : char === '、' ? comma : letter
}

function writeNext (): void {
  const letter = letters[written.value]
  if (!letter) return
  written.value++
  timer = window.setTimeout(writeNext, pauseAfter(letter))
}

/** 書いている途中なら残りをすべて出し、書き終えていれば旅に出る */
function advance (): void {
  if (finished.value) return emit('close')
  revealAll()
}

function revealAll (): void {
  window.clearTimeout(timer)
  written.value = letters.length
}

onMounted(() => {
  timer = window.setTimeout(writeNext, PROLOGUE.pace.start)
  root.value?.querySelector<HTMLElement>('[data-default]')?.focus()
})
onBeforeUnmount(() => window.clearTimeout(timer))
</script>

<template>
  <!-- 名前の入力で押した Enter を離すのが遅れても、序文を飛ばさない -->
  <section
    ref="root" role="dialog" aria-label="序文" data-testid="prologue"
    class="absolute inset-0 grid overflow-auto bg-iron-950/80 p-4 transition-opacity duration-700 starting:opacity-0"
    @click="revealAll" @keydown.enter="$event.repeat && $event.preventDefault()"
  >
    <!-- 紙は、ボタンと一緒に画面へ収まる大きさにする。文字も紙に合わせて縮め、行の分かれ方を保つ -->
    <div class="m-auto grid justify-items-center gap-5 [--sheet:min(100vw_-_2rem,58rem,(100dvh_-_8rem)*1.6)]">
      <!-- 書く前の文字も場所を取っておき、途中で行がずれないようにする -->
      <div
        data-testid="prologue-text" :data-finished="finished"
        class="relative isolate grid min-h-[calc(var(--sheet)/1.6)] w-(--sheet) content-center gap-[0.9em] px-[calc(var(--sheet)*0.13)] py-20 text-[max(1.05rem,calc(var(--sheet)*0.0242))] leading-[2.1] text-[#2e1f12]"
      >
        <!-- 影も紙の縁の形に落とす -->
        <img :src="parchmentImage(baseURL)" alt="" draggable="false" class="absolute inset-0 -z-10 size-full drop-shadow-[0_18px_26px_rgb(0_0_0/0.75)]">
        <p v-for="(paragraph, index) in paragraphs" :key="index">
          <span
            v-for="{ char, isName, order } in paragraph" :key="order"
            class="transition-opacity duration-300" :class="{ 'opacity-0': order >= written, 'font-bold': isName }"
          >{{ char }}</span>
        </p>
        <p class="mt-2 text-center tracking-[0.2em] text-[#7a2c12]">
          <span
            v-for="{ char, order } in signature" :key="order"
            class="transition-opacity duration-300" :class="{ 'opacity-0': order >= written }"
          >{{ char }}</span>
        </p>
      </div>
      <MenuButton data-testid="prologue-next" data-default @click.stop="advance">{{ finished ? '旅に出る' : 'すべて表示' }}</MenuButton>
    </div>
  </section>
</template>
