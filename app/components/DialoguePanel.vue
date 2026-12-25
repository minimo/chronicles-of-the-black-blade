<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { DIALOGUE } from '~~/data/dialogue'
import type { ItemId } from '~~/data/items'
import { useTypewriter } from '~/composables/useTypewriter'
import { useGameStore } from '~/stores/game'
import { gamepadLabel } from '~/utils/gamepadLabel'

const store = useGameStore()
const emit = defineEmits<{ choose: [index: number], buy: [id: ItemId], sell: [id: ItemId] }>()
const root = ref<HTMLElement | null>(null)
const { letters, written, finished, write, revealAll } = useTypewriter(DIALOGUE.pace)
const skipKey = computed(() => store.device === 'keyboardMouse' ? 'クリック / E' : gamepadLabel(store.device, 'confirm'))

/** キーボードやコントローラーだけでも続けられるよう、最初の項目を選んでおく */
async function focusFirst (): Promise<void> {
  await nextTick()
  if (!root.value?.contains(document.activeElement)) root.value?.querySelector<HTMLElement>('[data-default]')?.focus()
}

/** 書いている途中の台詞を最後まで出す。書き終えていれば、外れた選択を戻すだけ */
function hurry (): void {
  revealAll()
  void focusFirst()
}

/** 数字のキーで項目を選ぶ。話しかけるキーは、続けて押すと早送りになる */
function handleKey (event: KeyboardEvent): void {
  if (event.repeat) return
  if (event.code === 'KeyE') return hurry()
  const digit = /^(?:Digit|Numpad)([1-9])$/.exec(event.code)?.[1]
  const index = Number(digit) - 1
  if (digit && finished.value && store.dialogue?.options[index] !== undefined) emit('choose', index)
}

// 売り買いでは台詞が進まないので、書き出し直さない
watch(() => store.dialogue && `${store.dialogue.speaker}/${store.dialogue.line}`, () => write([...store.dialogue?.text ?? '']), { immediate: true })
watch([() => store.dialogue, finished], focusFirst)

onMounted(() => {
  window.addEventListener('keydown', handleKey)
  void focusFirst()
})
onBeforeUnmount(() => window.removeEventListener('keydown', handleKey))
</script>

<template>
  <!-- 早送りで押した Enter を離すのが遅れても、出てきた項目を選ばない -->
  <section
    v-if="store.dialogue" ref="root" role="dialog" aria-labelledby="speaker" data-testid="dialogue"
    class="absolute inset-0 grid grid-rows-[minmax(0,1fr)_auto]"
    @click="hurry" @keydown.enter="$event.repeat && $event.preventDefault()"
  >
    <div class="flex w-full max-w-md flex-col justify-end gap-3 justify-self-end px-4 pt-4 sm:pr-8" @click.stop="focusFirst">
      <ShopPanel
        v-if="store.dialogue.shop" :shop="store.dialogue.shop" :gold="store.dialogue.gold" class="min-h-0 overflow-auto"
        @buy="emit('buy', $event)" @sell="emit('sell', $event)"
      />
      <ol
        v-if="finished" data-testid="options" class="grid gap-1 transition-opacity duration-300 sm:gap-1.5 starting:opacity-0"
        :class="store.dialogue.shop ? 'shrink-0' : 'min-h-0 overflow-auto'"
      >
        <li v-for="(label, index) in store.dialogue.options" :key="label">
          <button
            type="button" :data-default="index === 0 || undefined" data-testid="option"
            class="w-full cursor-pointer border-l-2 border-iron-500/60 bg-linear-to-r from-iron-950/85 to-iron-950/45 px-4 py-1 text-left transition-colors hover:border-ember sm:py-2 hover:from-iron-700/90 hover:text-white focus-visible:border-ember focus-visible:from-iron-700/90 focus-visible:text-white focus-visible:outline-none"
            @click="emit('choose', index)"
          >
            <span class="mr-3 text-xs text-ember tabular-nums">{{ index + 1 }}</span>{{ label }}
          </button>
        </li>
      </ol>
    </div>

    <!-- 選択肢の位置が台詞の長さで動かないよう、3行分の高さを取っておく -->
    <div class="relative isolate px-5 pt-10 pb-9 sm:px-10">
      <div class="scenery-blurred absolute inset-0 -z-10" />
      <div class="relative mx-auto grid max-w-4xl gap-2">
        <header class="text-outlined flex items-baseline gap-3">
          <h2 id="speaker" class="text-xl tracking-widest text-ember">{{ store.dialogue.speaker }}</h2>
          <p class="text-xs text-parchment">{{ store.dialogue.role }}</p>
        </header>
        <!-- 書く前の文字も場所を取っておき、途中で行がずれないようにする -->
        <p
          data-testid="dialogue-text" :data-finished="finished"
          class="text-outlined min-h-[5.4em] text-lg leading-[1.8] text-balance whitespace-pre-line text-[#f3ead6] sm:text-[1.35rem]"
        ><span
          v-for="(letter, index) in letters" :key="index"
          class="transition-opacity duration-150" :class="{ 'opacity-0': index >= written }"
        >{{ letter }}</span></p>
        <button
          v-if="!finished" type="button" data-default data-testid="skip"
          class="text-outlined absolute right-0 -bottom-5 cursor-pointer text-xs text-parchment outline-none!"
        >
          <span class="mr-1.5 text-ember">{{ skipKey }}</span>早送り
        </button>
      </div>
    </div>
  </section>
</template>
