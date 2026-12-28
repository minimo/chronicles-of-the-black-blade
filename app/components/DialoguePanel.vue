<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { DIALOGUE } from '~~/data/dialogue'
import type { ItemId } from '~~/data/items'
import type { Piece } from '~~/game/systems/gear'
import { useTypewriter } from '~/composables/useTypewriter'
import { useGameStore } from '~/stores/game'
import { gamepadLabel } from '~/utils/gamepadLabel'
import { toSentences } from '~/utils/sentences'

const store = useGameStore()
const emit = defineEmits<{
  choose: [index: number], buy: [id: ItemId], offer: [piece: Piece], amount: [amount: number], forge: [row: number], speaking: [active: boolean]
}>()
const root = ref<HTMLElement | null>(null)
const { letters, written, finished, write, revealAll } = useTypewriter(DIALOGUE.pace)
const sentences = computed(() => toSentences(letters.value.join('')))
const skipKey = computed(() => store.device === 'keyboardMouse' ? 'クリック / E' : gamepadLabel(store.device, 'confirm'))

/** 店や鍛冶の板を出している間は、選択肢を縮めず、板の方を送れるようにする */
const crowded = computed(() => store.dialogue !== null && (store.dialogue.shop !== null || store.dialogue.forge !== null))
/** 売るか、鍛えるかの返事を待っている */
const asking = computed(() => store.dialogue?.sale?.stage === 'confirm' || store.dialogue?.order != null)
/** 初めに選んでおく項目。返事を待つ間は、押し続けて決めてしまわないよう「やめる」にする */
const initial = computed(() => asking.value ? store.dialogue!.options.length - 1 : 0)
/** 売る前か鍛える前の確認から戻ったときに、選び直す行 */
const resume = ref<number | null>(null)

function offer (piece: Piece, index: number): void {
  resume.value = index
  emit('offer', piece)
}

function forge (row: number): void {
  resume.value = row
  emit('forge', row)
}

/** マウスの位置。キーかコントローラーで操作したら忘れる */
let pointer: { x: number, y: number } | null = null

/** マウスで選べる項目。tabindex が -1 の、押すだけのボタンには選択を移さない */
const SELECTABLE = 'button:enabled:not([tabindex="-1"])'

/** 選んでいる項目は、常に1つにする。マウスで操作していればその下の項目を、そうでなければ最初の項目を選んでおく */
async function keepSelection (): Promise<void> {
  await nextTick()
  if (!root.value || root.value.contains(document.activeElement)) return
  const pointed = pointer && document.elementFromPoint(pointer.x, pointer.y)?.closest<HTMLElement>(SELECTABLE)
  const item = pointed ?? root.value.querySelector<HTMLElement>('[data-default]')
  item?.focus({ preventScroll: pointed != null })
}

/** マウスを動かしたら、その下の項目へ選択を移す。止まったマウスの下に項目が現れただけでは移さない */
function point (event: MouseEvent): void {
  pointer = { x: event.clientX, y: event.clientY }
  const item = (event.target as Element).closest<HTMLElement>(SELECTABLE)
  if (item && item !== document.activeElement) item.focus({ preventScroll: true })
}

/** Enter やコントローラーの決定によるクリックは、押した回数が0になる */
function forgetPointer (event: MouseEvent): void {
  if (event.detail === 0) pointer = null
}

/** 書いている途中の台詞を最後まで出す。書き終えていれば、外れた選択を戻すだけ */
function hurry (): void {
  revealAll()
  void keepSelection()
}

/** 数字のキーで項目を選ぶ。話しかけるキーは、続けて押すと早送りになる */
function handleKey (event: KeyboardEvent): void {
  pointer = null
  if (event.repeat) return
  if (event.code === 'KeyE') return hurry()
  const digit = /^(?:Digit|Numpad)([1-9])$/.exec(event.code)?.[1]
  const index = Number(digit) - 1
  if (digit && finished.value && store.dialogue?.options[index] !== undefined) emit('choose', index)
}

// 売り買いでは台詞が進まないので、書き出し直さない
watch(() => store.dialogue && `${store.dialogue.speaker}/${store.dialogue.line}`, () => write([...store.dialogue?.text ?? '']), { immediate: true })
watch([() => store.dialogue, finished], keepSelection)
watch(() => store.dialogue?.shop?.side ?? (store.dialogue?.forge ? 'forge' : null), () => { resume.value = null })
// 読点などで書き出しが止まる間や、早送りで選択肢が出たときは口を閉じる
watch(() => !finished.value && written.value > 0 && !'、。…?!！？ '.includes(letters.value[written.value - 1]!),
  active => emit('speaking', active), { immediate: true })

onMounted(() => {
  window.addEventListener('keydown', handleKey)
  void keepSelection()
})
onBeforeUnmount(() => window.removeEventListener('keydown', handleKey))
</script>

<template>
  <!-- 早送りで押した Enter を離すのが遅れても、出てきた項目を選ばない -->
  <section
    v-if="store.dialogue" ref="root" role="dialog" :aria-labelledby="store.dialogue.speaker ? 'speaker' : 'line'" data-testid="dialogue"
    class="absolute inset-0 grid grid-rows-[minmax(0,1fr)_auto]"
    @click.capture="forgetPointer" @click="hurry" @mousemove="point"
    @keydown.enter="$event.repeat && $event.preventDefault()"
  >
    <!-- 項目のない所のクリックは、早送りとして受ける -->
    <div class="pointer-events-none flex w-full max-w-md flex-col justify-end gap-3 justify-self-end px-4 pt-4 *:pointer-events-auto sm:pr-8">
      <SalePanel v-if="store.dialogue.sale" :sale="store.dialogue.sale" class="min-h-0 overflow-auto" @click.stop="keepSelection" @amount="emit('amount', $event)" />
      <ShopPanel
        v-else-if="store.dialogue.shop" :shop="store.dialogue.shop" :gold="store.dialogue.gold" :resume="resume"
        @click.stop="keepSelection" @buy="emit('buy', $event)" @offer="offer"
      />
      <OrderPanel v-else-if="store.dialogue.order" :order="store.dialogue.order" :gold="store.dialogue.gold" class="min-h-0 overflow-auto" @click.stop="keepSelection" />
      <ForgePanel
        v-else-if="store.dialogue.forge" :entries="store.dialogue.forge" :gold="store.dialogue.gold" :resume="resume"
        @click.stop="keepSelection" @forge="forge"
      />
      <ol
        v-if="finished" data-testid="options" class="grid gap-1 transition-opacity duration-300 sm:gap-1.5 starting:opacity-0"
        :class="crowded ? 'shrink-0' : 'min-h-0 overflow-auto'" @click.stop="keepSelection"
      >
        <li v-for="(label, index) in store.dialogue.options" :key="`${store.dialogue.sale?.stage}/${label}`">
          <!-- 早送りのつもりの2度押しで、現れたばかりの項目を選ばない -->
          <button
            type="button" :data-default="index === initial || undefined" data-testid="option"
            class="group w-full cursor-pointer border-l-2 border-iron-500/60 bg-linear-to-r from-iron-950/85 to-iron-950/45 px-4 py-1 text-left transition-colors outline-none! sm:py-2 focus:border-ember focus:from-[#6b431d]/90 focus:text-white"
            @click="$event.detail < 2 && emit('choose', index)"
          >
            <span class="mr-3 text-xs text-ember tabular-nums group-focus:text-parchment">{{ index + 1 }}</span>{{ label }}
          </button>
        </li>
      </ol>
    </div>

    <!-- 選択肢の位置が台詞の長さで動かないよう、3行分の高さを取っておく -->
    <div class="relative isolate px-5 pt-10 pb-9 sm:px-10">
      <div class="scenery-blurred absolute inset-0 -z-10" />
      <div class="relative mx-auto grid max-w-4xl gap-2">
        <header v-if="store.dialogue.speaker" class="text-outlined flex items-baseline gap-3">
          <h2 id="speaker" class="text-xl tracking-widest text-ember">{{ store.dialogue.speaker }}</h2>
          <p class="text-xs text-parchment">{{ store.dialogue.role }}</p>
        </header>
        <!-- 書く前の文字も場所を取っておき、途中で行がずれないようにする。浮かび上がらせるのは現れるときだけで、台詞が替われば直ちに隠す -->
        <!-- 折り返しは文の切れ目に入れ、1行に収まらない文だけを読点で折る。言葉の途中では折らない -->
        <p
          id="line" data-testid="dialogue-text" :data-finished="finished"
          class="text-outlined min-h-[5.4em] text-lg leading-[1.8] whitespace-pre-line text-[#f3ead6] sm:text-[1.35rem]"
        ><span v-for="(clauses, i) in sentences" :key="i" :class="{ 'inline-block': clauses[0]![0]!.char !== '\n' }"><span
          v-for="(clause, k) in clauses" :key="k" :class="{ 'inline-block': clause[0]!.char !== '\n' }"
        ><span
          v-for="{ char, order } in clause" :key="order" data-letter
          :class="order < written ? 'transition-opacity duration-150' : 'opacity-0'"
        >{{ char }}</span></span></span></p>
        <button
          v-if="!finished" type="button" data-default data-testid="skip"
          class="text-outlined absolute right-0 -bottom-5 cursor-pointer text-xs text-parchment outline-none!"
        >
          <KeyLabel :text="skipKey" class="mr-1.5 text-ember" />早送り
        </button>
      </div>
    </div>
  </section>
</template>
