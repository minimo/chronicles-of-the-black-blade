<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{
  label: string
  value: number
  max: number
  tone: 'health' | 'stamina'
  dimmed?: boolean
}>()

const ratio = computed(() => Math.max(0, Math.min(1, props.value / props.max)))
</script>

<template>
  <div
    role="meter"
    :aria-label="label"
    aria-valuemin="0"
    :aria-valuemax="max"
    :aria-valuenow="Math.round(value)"
    class="relative border border-iron-500/70 bg-iron-950/80 p-[2px] shadow-md shadow-black/60"
    :class="tone === 'health' ? 'h-4 w-full' : 'h-3 w-4/5'"
  >
    <!-- 減った分を少し遅れて縮め、受けた量を読み取れるようにする -->
    <div
      class="absolute inset-y-[2px] left-[2px] right-[2px] origin-left bg-parchment/45 transition-transform delay-300 duration-500"
      :style="{ transform: `scaleX(${ratio})` }"
    />
    <div
      class="relative h-full origin-left transition-transform duration-100 ease-linear"
      :class="[
        tone === 'health' ? 'bg-linear-to-b from-[#b0432f] to-[#6e2219]' : 'bg-linear-to-b from-[#c29a4b] to-[#7d5f29]',
        { 'opacity-45': dimmed }
      ]"
      :style="{ transform: `scaleX(${ratio})` }"
    />
  </div>
</template>
