<script setup lang="ts">
import type { ForgeEntry } from '~~/game/systems/conversation'
import { nameOf } from '~~/game/systems/gear'

/** resume は、鍛える前の確認から戻ったときに選んでおく行 */
defineProps<{ entries: readonly ForgeEntry[], gold: number, resume: number | null }>()
const emit = defineEmits<{ forge: [row: number] }>()
</script>

<template>
  <div data-testid="forge" class="panel-leather flex min-h-0 flex-col gap-2 p-5 text-sm">
    <h3 class="flex shrink-0 justify-between border-b border-[#6a5a43] pb-1.5 tracking-widest">
      武具を鍛える
      <span class="text-ember">金貨 <span data-testid="forge-gold" class="tabular-nums">{{ gold }}</span></span>
    </h3>
    <PanelList>
      <p v-if="entries.length === 0" data-testid="forge-empty" class="px-3 py-2 text-parchment-dim">鍛えられる武具を持っていない</p>
      <!-- 足りない物を読めるよう、鍛えられない行も選べるようにしておく。同じ武具も1つずつ並ぶので、行は並び順で見分ける -->
      <button
        v-for="(entry, row) in entries" :key="row" type="button" :aria-disabled="!entry.available" :data-default="row === resume || undefined" :data-testid="`forge-${entry.piece}`"
        class="grid grid-cols-[auto_1fr_auto] items-center gap-x-3 border border-transparent bg-black/25 px-3 py-2 text-left transition-colors outline-none! focus:border-ember"
        :class="entry.available ? 'cursor-pointer' : 'cursor-default'" @click="entry.available && emit('forge', row)"
      >
        <ItemIcon :id="entry.id" class="size-11" :class="{ 'opacity-45': !entry.available }" />
        <span :class="{ 'text-parchment-dim': !entry.available }">
          {{ nameOf(entry.piece) }}
          <span v-if="entry.worn" class="ml-2 text-xs text-parchment-dim">装備中</span>
          <ForgeDetail :entry="entry" />
        </span>
        <span v-if="entry.next" class="tabular-nums" :class="entry.next.gold > gold ? 'text-[#c0563f]' : 'text-ember'">{{ entry.next.gold }}</span>
      </button>
    </PanelList>
  </div>
</template>
