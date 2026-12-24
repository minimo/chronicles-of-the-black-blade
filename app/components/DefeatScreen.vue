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
      <p>倒した野犬: <span class="text-xl tabular-nums text-ember">{{ store.snapshot?.kills ?? 0 }}</span></p>
      <div class="flex flex-wrap justify-center gap-4">
        <MenuButton data-testid="retry" data-default @click="$emit('retry')">やり直す</MenuButton>
        <MenuButton @click="$emit('title')">タイトルへ戻る</MenuButton>
      </div>
    </div>
  </section>
</template>
