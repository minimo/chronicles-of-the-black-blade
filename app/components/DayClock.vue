<script setup lang="ts">
import { computed } from 'vue'
import { CLOCK } from '~~/data/daylight'
import { isWithin, wrapHour } from '~~/game/systems/Clock'

const props = defineProps<{ hour: number, time: string }>()

/** 太陽と月が渡る弧の半径 */
const RADIUS = 15
const isDay = computed(() => isWithin(props.hour, CLOCK.sunrise, CLOCK.sunset))
/** 昇ってから沈むまでの、弧の上の位置。左から昇り、右へ沈む */
const place = computed(() => {
  const [rise, set] = isDay.value ? [CLOCK.sunrise, CLOCK.sunset] : [CLOCK.sunset, CLOCK.sunrise]
  const angle = (wrapHour(props.hour - rise) / wrapHour(set - rise)) * Math.PI
  return `translate(${(-Math.cos(angle) * RADIUS).toFixed(2)} ${(-Math.sin(angle) * RADIUS).toFixed(2)})`
})
</script>

<template>
  <p data-testid="clock" class="flex w-fit items-center gap-2.5 bg-iron-950/70 py-1 pr-3 pl-2 text-sm">
    <svg viewBox="-21 -21 42 24" class="h-6 w-[2.6rem]" aria-hidden="true">
      <path :d="`M${-RADIUS} 0A${RADIUS} ${RADIUS} 0 0 1 ${RADIUS} 0`" fill="none" stroke="#68717c" stroke-width="1.4" stroke-dasharray="2 2.4" />
      <path d="M-20 0h40" stroke="#a08c66" stroke-width="1.6" />
      <g :transform="place">
        <circle v-if="isDay" r="4.6" fill="#e2a24c" stroke="#fbe3ad" stroke-width="1.2" />
        <path v-else d="M2.2-4.6a5 5 0 1 0 0 9.2 4.1 4.1 0 0 1 0-9.2z" fill="#c9d8f4" stroke="#eef4ff" stroke-width="0.8" />
      </g>
    </svg>
    <span class="tabular-nums"><span class="sr-only">時刻 </span>{{ time }}</span>
  </p>
</template>
