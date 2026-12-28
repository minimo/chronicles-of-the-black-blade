<script setup lang="ts">
import { computed } from 'vue'
import type { ForgeEntry } from '~~/game/systems/conversation'
import { levelOf, nameOf } from '~~/game/systems/gear'

/** 鍛える前の確認。上がる値と、渡す金貨と素材を見せる。鍛えるかどうかは、下に並ぶ会話の項目で決める */
const props = defineProps<{ order: ForgeEntry, gold: number }>()
const subject = computed(() => `で${nameOf(props.order.piece)}を +${props.order.next ? levelOf(props.order.next.piece) : ''} に鍛えますか？`)
</script>

<template>
  <div data-testid="order" class="panel-leather grid content-start gap-3 p-5 text-sm">
    <h3 class="flex justify-between border-b border-[#6a5a43] pb-1.5 tracking-widest">
      武具を鍛える
      <span class="text-ember">金貨 <span class="tabular-nums">{{ gold }}</span></span>
    </h3>
    <div class="flex items-center gap-4 px-3">
      <ItemIcon :id="order.id" class="size-14 shrink-0" />
      <div>
        <p data-testid="order-question" class="leading-relaxed tabular-nums"><span class="text-ember">金貨{{ order.next?.gold }}</span>{{ subject }}</p>
        <p v-if="order.worn" class="text-xs leading-relaxed text-parchment-dim">装備中</p>
        <ForgeDetail :entry="order" />
      </div>
    </div>
  </div>
</template>
