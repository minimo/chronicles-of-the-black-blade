<script setup lang="ts">
import { ITEMS } from '~~/data/items'
import type { ForgeEntry } from '~~/game/systems/conversation'

/** 鍛えると上がる値と、渡す素材 */
defineProps<{ entry: ForgeEntry }>()
</script>

<template>
  <span class="block text-xs leading-relaxed text-parchment-dim">
    {{ ITEMS[entry.id].kind === 'sword' ? '攻撃力' : '防御力' }} <span class="tabular-nums">{{ entry.power }}<template v-if="entry.next"> → <span class="text-parchment">{{ entry.next.power }}</span></template></span>
  </span>
  <span v-if="entry.next" class="flex flex-wrap gap-x-3 text-xs leading-relaxed">
    <span v-for="{ id, count, held } in entry.next.materials" :key="id" class="flex items-center gap-1" :class="held < count ? 'text-[#c0563f]' : 'text-parchment-dim'">
      <ItemIcon :id="id" class="size-5" />{{ ITEMS[id].name }} <span class="tabular-nums">×{{ count }} (所持 {{ held }})</span>
    </span>
  </span>
  <span v-else class="block text-xs leading-relaxed text-parchment-dim">これ以上は鍛えられない</span>
</template>
