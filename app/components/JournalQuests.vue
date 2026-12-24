<script setup lang="ts">
import { computed } from 'vue'
import { ITEMS, type ItemId } from '~~/data/items'
import { PEOPLE } from '~~/data/people'
import { QUESTS, type QuestId } from '~~/data/quests'
import type { JournalQuest } from '~~/game/types'

const props = defineProps<{ quests: JournalQuest[] }>()

const open = computed(() => props.quests.filter(({ stage }) => stage !== 'done'))
const finished = computed(() => props.quests.filter(({ stage }) => stage === 'done'))

function rewardOf (id: QuestId): string {
  const { gold, items = {} } = QUESTS[id].reward
  return [`金貨 ${gold}`, ...(Object.entries(items) as [ItemId, number][]).map(([item, count]) => `${ITEMS[item].name} ×${count}`)].join('、')
}
</script>

<template>
  <div class="grid content-start gap-6">
    <p v-if="quests.length === 0" class="leading-loose">
      まだ何も引き受けていない。灯守の村の人々に話しかけると、頼み事を聞ける。
    </p>
    <article v-for="{ id, stage, progress } in open" :key="id" :data-testid="`quest-${id}`" :data-stage="stage" tabindex="0" class="grid gap-1.5 border-l-2 border-[#8a3f1c] py-1 pl-4 focus-visible:bg-[#6b4a22]/15 focus-visible:outline-none">
      <h3 class="flex flex-wrap items-baseline gap-x-4 text-lg tracking-wide">
        {{ QUESTS[id].title }}
        <span class="text-sm tabular-nums text-[#8a3f1c]">
          {{ stage === 'ready' ? `${PEOPLE[QUESTS[id].giver].name}に報告する` : `${progress[0]} / ${progress[1]}` }}
        </span>
      </h3>
      <p class="leading-relaxed">{{ QUESTS[id].summary }}</p>
      <p class="text-sm opacity-80">依頼人: {{ PEOPLE[QUESTS[id].giver].name }}（{{ PEOPLE[QUESTS[id].giver].role }}）　礼: {{ rewardOf(id) }}</p>
    </article>
    <section v-if="finished.length > 0" class="grid gap-1 border-t border-[#7d6138]/50 pt-4">
      <h3 class="text-sm tracking-widest text-[#8a3f1c]">終えた依頼</h3>
      <p v-for="{ id } in finished" :key="id" :data-testid="`quest-${id}`" data-stage="done" tabindex="0" class="opacity-75 focus-visible:opacity-100 focus-visible:outline-none">{{ QUESTS[id].title }}</p>
    </section>
  </div>
</template>
