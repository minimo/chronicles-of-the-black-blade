<script setup lang="ts">
import { computed } from 'vue'
import { GLYPH_DRAWINGS, glyphShape } from '~/utils/buttonGlyphs'

/**
 * コントローラーのボタンの絵。手前の肩のボタン L1、R1 (LB、RB) は平たく、奥の引き金 L2、R2 (LT、RT) は縦長で上を丸くする。
 * スティックは上から見た丸で、倒す操作には4方向の矢印を付け、押し込み L3、R3 (LS、RS) は二重の丸にする
 */
const props = defineProps<{ label: string }>()
const PLATE = 'border border-[#8f7a55] bg-linear-to-b from-[#40372d] to-[#14110e]'
const RAISED = `${PLATE} shadow-[inset_0_1px_#6b5d47,0_2px_4px_#000]`
const shape = computed(() => glyphShape(props.label))
const drawing = computed(() => GLYPH_DRAWINGS[props.label])
const look = computed(() => {
  // 肩のボタンは左右で、外側の角を大きく丸める
  const left = props.label.startsWith('L')
  switch (shape.value) {
    case 'face': case 'icon': return ['size-6 rounded-full text-[12px]', RAISED]
    case 'system': return ['h-4.5 rounded-full px-2 text-[9px]', RAISED]
    case 'stick': return ['size-7 rounded-full text-[10px] shadow-[inset_0_0_0_2px_#14110e,inset_0_0_0_3px_#6b5d47,0_2px_4px_#000]', PLATE]
    case 'tilt': return 'size-8 text-[10px] drop-shadow-[0_2px_2px_#000]'
    case 'cross': return 'size-7 text-[10px] drop-shadow-[0_2px_2px_#000]'
    case 'trigger': return ['h-7 w-7 pt-1 text-[11px]', RAISED, left ? 'rounded-[16px_9px_4px_4px/20px_9px_4px_4px]' : 'rounded-[9px_16px_4px_4px/9px_20px_4px_4px]']
    default: return ['h-5.5 w-8.5 text-[11px]', RAISED, left ? 'rounded-[11px_4px_3px_3px]' : 'rounded-[4px_11px_3px_3px]']
  }
})
</script>

<template>
  <span
    :data-shape="shape" :class="look"
    class="relative inline-grid shrink-0 place-items-center font-sans leading-none font-bold tracking-normal text-parchment"
  >
    <svg v-if="drawing" viewBox="0 0 24 24" class="absolute inset-0 size-full" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path v-if="drawing.base" :d="drawing.base" fill="#2a241d" stroke="#8f7a55" />
      <path v-if="drawing.solid" :d="drawing.solid" :fill="shape === 'tilt' ? '#c4a873' : 'currentColor'" />
      <path v-if="drawing.line" :d="drawing.line" stroke="currentColor" :stroke-width="shape === 'tilt' ? 1.5 : 1.8" />
    </svg>
    <!-- 絵に替えた名前も、読み上げと、前後の文字との高さ合わせのために、見えない文字で残す -->
    <span :class="{ 'max-w-full overflow-hidden whitespace-nowrap text-transparent': drawing }">{{ label }}</span>
  </span>
</template>
