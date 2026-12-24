<script setup lang="ts">
import { computed } from 'vue'

/** -100 (法) から 100 (混沌) */
const props = defineProps<{ value: number }>()

/** 傾き切ったときの、竿の角度 (度) */
const MAX_TILT = 17
const ARM = 52
const angle = computed(() => (props.value / 100) * MAX_TILT)
/** 皿は、竿の先から真下へ下げる */
const drop = computed(() => Math.sin((angle.value * Math.PI) / 180) * ARM)
const shrink = computed(() => ARM * (1 - Math.cos((angle.value * Math.PI) / 180)))
const label = computed(() => {
  const amount = Math.round(Math.abs(props.value))
  if (amount === 0) return '均衡'
  return `${props.value < 0 ? '法' : '混沌'}へ ${amount}`
})
</script>

<template>
  <svg viewBox="-80 -12 160 62" role="img" :aria-label="`宇宙の均衡: ${label}`" data-testid="balance" :data-value="Math.round(value)">
    <g fill="none" stroke-linecap="round" stroke-linejoin="round" class="drop-shadow-[0_1px_2px_#000]">
      <path d="M0 0v40M-11 44h22M-6 40h12" stroke="#a08c66" stroke-width="2" />
      <g :transform="`rotate(${angle})`" class="transition-transform duration-1000">
        <path :d="`M${-ARM} 0Q0 -5 ${ARM} 0`" stroke="#cbb78c" stroke-width="2.4" />
      </g>
      <circle r="3.4" fill="#d98a3d" stroke="#3a2c1a" />
      <g :transform="`translate(${-ARM + shrink} ${-drop})`" class="transition-transform duration-1000">
        <path d="M0 0-9 19M0 0 9 19" stroke="#8d8a80" />
        <path d="M-12 19h24a12 8 0 0 1-24 0z" fill="#dfe8f6" stroke="#f4f8ff" />
      </g>
      <g :transform="`translate(${ARM - shrink} ${drop})`" class="transition-transform duration-1000">
        <path d="M0 0-9 19M0 0 9 19" stroke="#8d8a80" />
        <path d="M-12 19h24a12 8 0 0 1-24 0z" fill="#6a3a9c" stroke="#b483ea" />
      </g>
    </g>
    <text x="-70" y="48" text-anchor="middle" class="fill-[#dfe8f6] text-[9px]">法</text>
    <text x="70" y="48" text-anchor="middle" class="fill-[#c9a2f2] text-[9px]">混沌</text>
  </svg>
</template>
