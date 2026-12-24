<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ITEMS, type ItemId } from '~~/data/items'
import { useGameStore } from '~/stores/game'

const store = useGameStore()
const emit = defineEmits<{ choose: [index: number], buy: [id: ItemId], sell: [id: ItemId] }>()
const root = ref<HTMLElement | null>(null)

/** キーボードだけでも続けられるよう、最初の項目を選んでおく */
async function focusFirst (): Promise<void> {
  await nextTick()
  if (!root.value?.contains(document.activeElement)) root.value?.querySelector<HTMLElement>('[data-default]')?.focus()
}

/** 数字のキーで項目を選ぶ */
function chooseByKey (event: KeyboardEvent): void {
  const digit = /^(?:Digit|Numpad)([1-9])$/.exec(event.code)?.[1]
  const index = Number(digit) - 1
  if (digit && !event.repeat && store.dialogue?.options[index] !== undefined) emit('choose', index)
}

onMounted(() => {
  window.addEventListener('keydown', chooseByKey)
  void focusFirst()
})
onBeforeUnmount(() => window.removeEventListener('keydown', chooseByKey))
watch(() => store.dialogue, focusFirst)
</script>

<template>
  <section
    v-if="store.dialogue" ref="root" role="dialog" aria-labelledby="speaker" data-testid="dialogue"
    class="absolute inset-0 grid grid-rows-[1fr_auto] gap-3 overflow-auto p-4 sm:p-6"
  >
    <div v-if="store.dialogue.shop" data-testid="shop" class="panel-leather grid w-full max-w-md gap-5 self-center justify-self-end p-5 text-sm">
      <template v-for="side in (['goods', 'relics'] as const)" :key="side">
        <div v-if="store.dialogue.shop[side].length > 0" class="grid content-start gap-2">
          <h3 class="flex justify-between border-b border-[#6a5a43] pb-1.5 tracking-widest">
            {{ side === 'goods' ? '買う' : '遺物を売る' }}
            <span v-if="side === 'goods'" class="text-ember">金貨 <span data-testid="shop-gold" class="tabular-nums">{{ store.dialogue.gold }}</span></span>
          </h3>
          <button
            v-for="{ id, price, owned, available } in store.dialogue.shop[side]" :key="id" type="button" :disabled="!available"
            :data-testid="`${side === 'goods' ? 'buy' : 'sell'}-${id}`"
            class="group grid cursor-pointer grid-cols-[auto_1fr_auto] items-center gap-x-3 border border-transparent bg-black/25 px-3 py-2 text-left transition-colors hover:border-ember focus-visible:border-ember focus-visible:outline-none disabled:cursor-default disabled:opacity-45 disabled:hover:border-transparent"
            @click="side === 'goods' ? emit('buy', id) : emit('sell', id)"
          >
            <ItemIcon :kind="ITEMS[id].kind" class="size-7 text-parchment-dim" />
            <span>
              {{ ITEMS[id].name }}
              <span v-if="ITEMS[id].power" class="ml-2 text-xs text-parchment-dim">{{ ITEMS[id].kind === 'sword' ? '攻撃力' : '防御力' }} {{ ITEMS[id].power }}</span>
              <span v-if="owned > 0" class="ml-2 text-xs text-parchment-dim">所持 {{ owned }}</span>
              <span class="block text-xs leading-relaxed text-parchment-dim">{{ ITEMS[id].description }}</span>
            </span>
            <span class="tabular-nums text-ember">{{ price }}</span>
          </button>
        </div>
      </template>
    </div>

    <div class="panel-parchment row-start-2 mx-auto grid w-full max-w-4xl gap-4 px-7 py-5">
      <header class="flex items-baseline gap-3 border-b border-[#7d6138]/50 pb-2">
        <h2 id="speaker" class="text-xl tracking-widest">{{ store.dialogue.speaker }}</h2>
        <p class="text-xs opacity-75">{{ store.dialogue.role }}</p>
      </header>
      <p data-testid="dialogue-text" class="min-h-[3.4em] leading-[1.85] whitespace-pre-line">{{ store.dialogue.text }}</p>
      <ol class="grid gap-1 sm:grid-cols-2">
        <li v-for="(label, index) in store.dialogue.options" :key="label">
          <button
            type="button" :data-default="index === 0 || undefined" data-testid="option"
            class="w-full cursor-pointer border-l-2 border-transparent px-3 py-1.5 text-left transition-colors hover:border-[#8a3f1c] hover:bg-[#6b4a22]/15 focus-visible:border-[#8a3f1c] focus-visible:bg-[#6b4a22]/15 focus-visible:outline-none"
            @click="emit('choose', index)"
          >
            <span class="mr-2 text-xs text-[#8a3f1c] tabular-nums">{{ index + 1 }}</span>{{ label }}
          </button>
        </li>
      </ol>
    </div>
  </section>
</template>
