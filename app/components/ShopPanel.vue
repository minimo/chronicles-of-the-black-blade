<script setup lang="ts">
import { ITEMS, type ItemId } from '~~/data/items'
import type { DialogueView } from '~~/game/systems/conversation'

defineProps<{ shop: NonNullable<DialogueView['shop']>, gold: number }>()
const emit = defineEmits<{ buy: [id: ItemId], sell: [id: ItemId] }>()
</script>

<template>
  <div data-testid="shop" class="panel-leather grid gap-5 p-5 text-sm">
    <template v-for="side in (['goods', 'relics'] as const)" :key="side">
      <div v-if="shop[side].length > 0" class="grid content-start gap-2">
        <h3 class="flex justify-between border-b border-[#6a5a43] pb-1.5 tracking-widest">
          {{ side === 'goods' ? '買う' : '遺物を売る' }}
          <span v-if="side === 'goods'" class="text-ember">金貨 <span data-testid="shop-gold" class="tabular-nums">{{ gold }}</span></span>
        </h3>
        <button
          v-for="{ id, price, owned, available } in shop[side]" :key="id" type="button" :disabled="!available"
          :data-testid="`${side === 'goods' ? 'buy' : 'sell'}-${id}`"
          class="group grid cursor-pointer grid-cols-[auto_1fr_auto] items-center gap-x-3 border border-transparent bg-black/25 px-3 py-2 text-left transition-colors hover:border-ember focus-visible:border-ember focus-visible:outline-none disabled:cursor-default disabled:opacity-45 disabled:hover:border-transparent"
          @click="side === 'goods' ? emit('buy', id) : emit('sell', id)"
        >
          <ItemIcon :kind="ITEMS[id].kind" class="size-7 text-parchment-dim" />
          <span>
            {{ ITEMS[id].name }}
            <span v-if="ITEMS[id].power" class="ml-2 text-xs text-parchment-dim">{{ ITEMS[id].kind === 'sword' ? '攻撃力' : '防御力' }} {{ ITEMS[id].power }}</span>
            <span v-if="owned > 0" class="ml-2 text-xs text-parchment-dim">所持 {{ owned }}</span>
            <span class="block text-xs leading-relaxed text-parchment-dim">{{ ITEMS[id].description }}</span>
          </span>
          <span class="tabular-nums text-ember">{{ price }}</span>
        </button>
      </div>
    </template>
  </div>
</template>
