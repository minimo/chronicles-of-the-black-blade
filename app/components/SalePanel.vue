<script setup lang="ts">
import { computed } from 'vue'
import type { SaleView } from '~~/game/systems/conversation'
import { nameOf } from '~~/game/systems/gear'

/** 売る前の確認。売るといくらになるかを見せる。売るかどうかは、下に並ぶ会話の項目で決める */
const props = defineProps<{ sale: SaleView }>()
const emit = defineEmits<{ amount: [amount: number] }>()
const subject = computed(() => `${nameOf(props.sale.piece)}${props.sale.most > 1 ? ` ${props.sale.amount}個` : ''}を`)
</script>

<template>
  <div data-testid="sale" :data-stage="sale.stage" class="panel-leather grid content-start gap-3 p-5 text-sm">
    <h3 class="border-b border-[#6a5a43] pb-1.5 tracking-widest">品物を売る</h3>
    <div class="flex items-center gap-4 px-3">
      <ItemIcon :id="sale.id" class="size-14 shrink-0" />
      <p v-if="sale.stage === 'way'" class="leading-relaxed">
        {{ nameOf(sale.piece) }}<br>
        <span class="text-parchment-dim">売れる数 <span class="tabular-nums">{{ sale.most }}</span></span>
      </p>
      <p v-else data-testid="sale-question" class="leading-relaxed tabular-nums">{{ subject }}<span class="text-ember">金貨{{ sale.total }}</span>で売りますか？</p>
    </div>
    <div v-if="sale.stage === 'amount'" class="grid grid-cols-[auto_1fr_auto_auto] items-center gap-3 px-3">
      <!-- 左右の入力で変えられるので、「−」と「＋」はマウスだけで使う。押しても、選択は数量の欄に残す -->
      <button
        type="button" tabindex="-1" aria-label="減らす" data-testid="sale-less" :disabled="sale.amount <= 1" class="step"
        @mousedown.prevent @click="emit('amount', sale.amount - 1)"
      >−</button>
      <input
        type="range" data-default data-testid="sale-amount" aria-label="売る数" min="1" :max="sale.most" step="1" :value="sale.amount" class="min-w-0 accent-ember outline-offset-4 focus:outline-1 focus:outline-ember"
        @input="emit('amount', Number(($event.target as HTMLInputElement).value))"
      >
      <button
        type="button" tabindex="-1" aria-label="増やす" data-testid="sale-more" :disabled="sale.amount >= sale.most" class="step"
        @mousedown.prevent @click="emit('amount', sale.amount + 1)"
      >＋</button>
      <span class="w-14 text-right tabular-nums">{{ sale.amount }} / {{ sale.most }}</span>
    </div>
  </div>
</template>

<style scoped>
.step {
  width: 2rem;
  height: 2rem;
  border: 1px solid #6a5a43;
  background: rgb(0 0 0 / 0.25);
  cursor: pointer;
}

.step:hover:enabled {
  border-color: var(--color-ember);
}

.step:disabled {
  cursor: default;
  opacity: 0.45;
}
</style>
