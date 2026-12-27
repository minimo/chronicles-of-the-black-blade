<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import type { JournalView } from '~~/game/types'

const props = defineProps<{ journal: JournalView, drawMap: (canvas: HTMLCanvasElement) => void }>()
const canvas = ref<HTMLCanvasElement | null>(null)

/** 世界の座標を、地図の中の位置に直す。北 (-Z) が上 */
const at = (value: number) => `${((value / props.journal.chart.extent + 1) / 2) * 100}%`
const place = ({ x, z }: { x: number, z: number }) => ({ left: at(x), top: at(z) })

/** 同じ村や集落にある印とみなす近さ (m) */
const NEAR = 60
/** 近くに並ぶ印の文字が重ならないよう、北にある物から順に1行ずつずらす */
const marks = computed(() => props.journal.marks.map((mark) => {
  const group = props.journal.marks.filter(({ x, z }) => Math.hypot(x - mark.x, z - mark.z) < NEAR).sort((a, b) => a.z - b.z)
  return { ...mark, row: group.indexOf(mark) - (group.length - 1) / 2 }
}))

onMounted(() => { if (canvas.value) props.drawMap(canvas.value) })
</script>

<template>
  <figure class="relative mx-auto aspect-square w-[min(100%,calc(100vh-13rem))]" data-testid="map" :aria-label="`${journal.chart.county}の地図`">
    <canvas ref="canvas" class="absolute inset-0 size-full brightness-88" />
    <span
      v-for="{ name, x, z, major } in journal.chart.places" :key="name" :style="place({ x, z })"
      class="absolute -translate-x-1/2 translate-y-2 whitespace-nowrap [text-shadow:0_0_4px_#c9ba94,0_0_4px_#c9ba94,0_0_8px_#c9ba94]"
      :class="major ? 'text-sm font-bold tracking-widest' : 'text-xs'"
    >{{ name }}</span>
    <span v-for="{ x, z, label, ready, row } in marks" :key="label" :style="place({ x, z })" class="absolute" data-testid="map-mark">
      <svg viewBox="-10 -10 20 20" class="absolute size-5 -translate-1/2" aria-hidden="true">
        <path v-if="ready" d="M0-8 2.3-2.5 8-2.5 3.5 1.2 5.2 7 0 3.5-5.2 7-3.5 1.2-8-2.5-2.3-2.5z" fill="#c07a1c" stroke="#4a2208" />
        <path v-else d="M0-8 8 0 0 8-8 0zM0-3v3.5M0 3v.5" fill="#a02a16" stroke="#fbe9c0" stroke-width="1.5" />
      </svg>
      <span :style="{ translate: `0 calc(${row * 1.4}rem - 50%)` }" class="absolute left-3 whitespace-nowrap bg-[#3a2411]/85 px-1.5 py-0.5 text-[11px] text-parchment">{{ label }}</span>
    </span>
    <svg
      viewBox="-12 -12 24 24" class="absolute size-6 -translate-1/2 drop-shadow-[0_0_3px_#fff3cf]" role="img" aria-label="現在地" data-testid="map-here"
      :style="{ ...place(journal.position), rotate: `${180 - (journal.yaw * 180) / Math.PI}deg` }"
    >
      <path d="M0-10 7 8 0 4-7 8z" fill="#1d3f66" stroke="#f4e6bf" stroke-width="1.5" />
    </svg>
    <figcaption class="absolute top-2 right-3 text-center text-xs leading-none">北<br>↑</figcaption>
  </figure>
</template>
