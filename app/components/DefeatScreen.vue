<script setup lang="ts">
import { useGameStore } from '~/stores/game'

const store = useGameStore()
defineEmits<{ retry: [], title: [] }>()
</script>

<template>
  <section
    data-testid="defeat-screen"
    role="dialog"
    aria-labelledby="defeat-heading"
    class="absolute inset-0 grid place-items-center bg-iron-950/75 p-4"
  >
    <div class="grid justify-items-center gap-8 text-center">
      <h2 id="defeat-heading" class="text-[clamp(2.4rem,6vw,4.5rem)] tracking-[0.2em] text-[#b0432f]">力尽きた</h2>
      <div class="grid gap-2">
        <p>倒した敵: <span class="text-xl tabular-nums text-ember">{{ store.snapshot?.kills ?? 0 }}</span></p>
        <p v-if="store.save" class="text-sm text-parchment-dim">最後の記録は{{ store.save.place }}付近、金貨 {{ store.save.gold }}</p>
      </div>
      <div class="flex flex-wrap justify-center gap-4">
        <MenuButton data-testid="retry" data-default @click="$emit('retry')">最後の記録から再開する</MenuButton>
        <MenuButton @click="$emit('title')">タイトルへ戻る</MenuButton>
      </div>
    </div>
  </section>
</template>
