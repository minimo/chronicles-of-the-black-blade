<script setup lang="ts">
import { SETTING_RANGES } from '~~/game/core/SettingsStore'
import { useGameStore } from '~/stores/game'

const store = useGameStore()
const VOLUMES = [{ key: 'volume', label: '全体の音量' }, { key: 'music', label: '音楽' }, { key: 'effects', label: '効果音と環境音' }] as const
defineEmits<{ resume: [], title: [] }>()
</script>

<template>
  <section
    data-testid="pause-menu"
    role="dialog"
    aria-labelledby="pause-heading"
    class="absolute inset-0 grid place-items-center overflow-auto bg-iron-950/70 p-4"
  >
    <div class="w-full max-w-5xl border border-iron-500/60 bg-iron-900/95 p-6 shadow-2xl shadow-black sm:p-8">
      <h2 id="pause-heading" class="mb-5 text-2xl tracking-widest">ポーズ</h2>

      <div class="grid gap-x-10 gap-y-6 md:grid-cols-[2fr_3fr]">
        <div class="grid content-start gap-3.5 text-sm">
          <label class="grid gap-2">
            <span class="flex justify-between">
              <span>視点の感度</span>
              <span class="tabular-nums text-ember">{{ store.settings.sensitivity.toFixed(1) }}</span>
            </span>
            <input v-model.number="store.settings.sensitivity" type="range" v-bind="SETTING_RANGES.sensitivity" class="accent-ember">
          </label>
          <label v-for="{ key, label } in VOLUMES" :key="key" class="grid gap-2">
            <span class="flex justify-between">
              <span>{{ label }}</span>
              <span class="tabular-nums text-ember">{{ Math.round(store.settings[key] * 100) }}</span>
            </span>
            <input v-model.number="store.settings[key]" :data-testid="key" type="range" v-bind="SETTING_RANGES[key]" class="accent-ember">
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
          <label class="flex items-center gap-3">
            <input v-model="store.settings.vibration" data-testid="vibration" type="checkbox" class="size-4 accent-ember">
            <span>コントローラーを振動させる</span>
          </label>
        </div>
        <ControlGuide class="content-start border-t border-iron-700 pt-6 sm:grid-cols-[auto_1fr_auto_1fr] md:border-t-0 md:border-l md:pt-0 md:pl-10" />
      </div>

      <p class="mt-6 mb-3 text-xs text-parchment-dim">旅は、祠で祈るか、村の人と話し終えたときに記録されます。</p>
      <div class="grid gap-3 sm:grid-cols-2">
        <MenuButton data-testid="resume" data-default @click="$emit('resume')">再開する</MenuButton>
        <MenuButton data-testid="to-title" @click="$emit('title')">タイトルへ戻る</MenuButton>
      </div>
    </div>
  </section>
</template>
