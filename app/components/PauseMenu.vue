<script setup lang="ts">
import { useGameStore } from '~/stores/game'

const store = useGameStore()
defineEmits<{ resume: [], title: [] }>()
</script>

<template>
  <section
    data-testid="pause-menu"
    role="dialog"
    aria-labelledby="pause-heading"
    class="absolute inset-0 grid place-items-center overflow-auto bg-iron-950/70 p-4"
  >
    <div class="w-full max-w-xl border border-iron-500/60 bg-iron-900/95 p-8 shadow-2xl shadow-black">
      <h2 id="pause-heading" class="mb-6 text-2xl tracking-widest">ポーズ</h2>

      <div class="mb-7 grid gap-4 text-sm">
        <label class="grid gap-2">
          <span class="flex justify-between">
            <span>視点の感度</span>
            <span class="tabular-nums text-ember">{{ store.settings.sensitivity.toFixed(1) }}</span>
          </span>
          <input v-model.number="store.settings.sensitivity" type="range" min="0.3" max="2.5" step="0.1" class="accent-ember">
        </label>
        <label class="grid gap-2">
          <span class="flex justify-between">
            <span>音量</span>
            <span class="tabular-nums text-ember">{{ Math.round(store.settings.volume * 100) }}</span>
          </span>
          <input v-model.number="store.settings.volume" type="range" min="0" max="1" step="0.05" class="accent-ember">
        </label>
        <label class="flex items-center justify-between gap-3">
          <span>画質</span>
          <select v-model="store.settings.quality" data-testid="quality" class="border border-iron-500 bg-iron-950 px-3 py-1.5">
            <option value="high">高</option>
            <option value="low">軽量</option>
          </select>
        </label>
        <label class="flex items-center gap-3">
          <input v-model="store.settings.invertY" type="checkbox" class="size-4 accent-ember">
          <span>上下の視点操作を反転する</span>
        </label>
      </div>

      <ControlGuide class="mb-8 sm:grid-cols-[auto_1fr_auto_1fr] border-t border-iron-700 pt-6" />

      <p class="mb-4 text-xs text-parchment-dim">旅は、祠で祈るか、村の人と話し終えたときに記録されます。</p>
      <div class="grid gap-3">
        <MenuButton data-testid="resume" data-default @click="$emit('resume')">再開する</MenuButton>
        <MenuButton data-testid="to-title" @click="$emit('title')">タイトルへ戻る</MenuButton>
      </div>
    </div>
  </section>
</template>
