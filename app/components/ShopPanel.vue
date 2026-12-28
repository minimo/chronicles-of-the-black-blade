<script setup lang="ts">
import { computed } from 'vue'
import { BAG_SLOTS, ITEMS, type ItemId } from '~~/data/items'
import type { DialogueView } from '~~/game/systems/conversation'
import { nameOf, powerOf, type Piece } from '~~/game/systems/gear'

/** resume は、売る前の確認から戻ったときに選んでおく行 */
const props = defineProps<{ shop: NonNullable<DialogueView['shop']>, gold: number, resume: number | null }>()
const emit = defineEmits<{ buy: [id: ItemId], offer: [piece: Piece, index: number] }>()
const chosen = computed(() => props.resume === null ? -1 : Math.min(props.resume, props.shop.entries.length - 1))
</script>

<template>
  <div data-testid="shop" :data-side="shop.side" class="panel-leather flex min-h-0 flex-col gap-2 p-5 text-sm">
    <h3 class="flex shrink-0 justify-between border-b border-[#6a5a43] pb-1.5 tracking-widest">
      {{ shop.side === 'buy' ? '品物を買う' : '品物を売る' }}
      <span data-testid="shop-bag" class="ml-auto pr-5 text-parchment-dim">荷物 <span class="tabular-nums">{{ shop.used }} / {{ BAG_SLOTS }}</span></span>
      <span class="text-ember">金貨 <span data-testid="shop-gold" class="tabular-nums">{{ gold }}</span></span>
    </h3>
    <PanelList>
      <p v-if="shop.entries.length === 0" data-testid="shop-empty" class="px-3 py-2 text-parchment-dim">売れる物を持っていない</p>
      <button
        v-for="({ id, piece, price, owned, worn, available }, index) in shop.entries" :key="piece" type="button" :disabled="!available" :data-default="index === chosen || undefined" :data-testid="`${shop.side}-${piece}`"
        class="group grid cursor-pointer grid-cols-[auto_1fr_auto] items-center gap-x-3 border border-transparent bg-black/25 px-3 py-2 text-left transition-colors outline-none! focus:border-ember disabled:cursor-default disabled:opacity-45"
        @click="shop.side === 'buy' ? emit('buy', id) : emit('offer', piece, index)"
      >
        <ItemIcon :id="id" class="size-11" />
        <span>
          {{ nameOf(piece) }}
          <span v-if="powerOf(piece) > 0" class="ml-2 text-xs text-parchment-dim">{{ ITEMS[id].kind === 'sword' ? '攻撃力' : '防御力' }} {{ powerOf(piece) }}</span>
          <span v-if="owned > 0" class="ml-2 text-xs text-parchment-dim">所持 {{ owned }}{{ worn ? owned > 1 ? ' (1つは装備中)' : ' (装備中)' : '' }}</span>
          <span class="block text-xs leading-relaxed text-parchment-dim">{{ ITEMS[id].description }}</span>
        </span>
        <span class="tabular-nums text-ember">{{ price }}</span>
      </button>
    </PanelList>
  </div>
</template>
