<script setup lang="ts">
/** コントローラーの肩のボタン (L1、R1、LB、RB) の絵。左右で、外側の角を丸くする */
defineProps<{ label: string }>()
</script>

<template>
  <span
    class="inline-grid h-5.5 w-8.5 shrink-0 place-items-center border border-[#8f7a55] bg-linear-to-b from-[#40372d] to-[#14110e] font-sans text-[11px] leading-none font-bold text-parchment shadow-[inset_0_1px_#6b5d47,0_2px_4px_#000]"
    :class="label.startsWith('L') ? 'rounded-[11px_4px_3px_3px]' : 'rounded-[4px_11px_3px_3px]'"
  >{{ label }}</span>
</template>
