<script setup lang="ts">
import { useGameStore } from '~/stores/game'

const store = useGameStore()
defineEmits<{ start: [] }>()
</script>

<template>
  <section
    data-testid="title-screen"
    class="absolute inset-0 flex flex-col justify-between bg-linear-to-r from-iron-950/95 via-iron-950/60 to-transparent p-[clamp(1.5rem,6vw,5rem)]"
  >
    <header>
      <h1 class="text-[clamp(2.6rem,7vw,5.5rem)] leading-tight tracking-wide text-parchment">魔剣の年代記</h1>
      <p class="mt-2 text-[clamp(1.1rem,2.2vw,1.7rem)] tracking-[0.3em] text-ember">宇宙の均衡</p>
      <p class="mt-4 text-sm text-parchment-dim">Chronicles of the Black Blade — The Cosmic Balance</p>
    </header>

    <div class="flex flex-col items-start gap-6">
      <p v-if="store.error" role="alert" class="max-w-md border-l-2 border-red-700 pl-4">{{ store.error }}</p>
      <div v-else class="flex flex-wrap items-center gap-x-6 gap-y-3">
        <MenuButton data-testid="start" data-default :disabled="!store.ready" @click="$emit('start')">
          {{ store.ready ? '旅を始める' : `読み込み中 ${Math.round(store.progress * 100)}%` }}
        </MenuButton>
        <p v-if="store.ready && store.device === 'keyboardMouse'" class="text-xs text-parchment-dim">
          PS4 / Xbox のコントローラーは、つないでボタンを押すと使えます
        </p>
      </div>
      <ControlGuide class="[@media(max-height:52rem)]:sm:grid-cols-[auto_1fr_auto_1fr]" />
    </div>
  </section>
</template>
