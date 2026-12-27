<script setup lang="ts">
import { computed, ref } from 'vue'
import { ITEMS, type ItemId } from '~~/data/items'
import { PEOPLE } from '~~/data/people'
import { QUESTS, type QuestId } from '~~/data/quests'
import type { JournalQuest } from '~~/game/types'
import type { IconId } from '~/utils/itemImage'

const props = defineProps<{ quests: JournalQuest[] }>()

/** 受けた依頼の欄は、空でも出す */
const lists = computed(() => {
  const accepted = props.quests.filter(({ stage }) => stage !== 'done')
  const finished = props.quests.filter(({ stage }) => stage === 'done')
  return [{ label: '受けた依頼', quests: accepted }, ...(finished.length > 0 ? [{ label: '終えた依頼', quests: finished }] : [])]
})

const selectedId = ref<QuestId | undefined>(lists.value.flatMap(({ quests }) => quests)[0]?.id)
const selected = computed(() => {
  const entry = props.quests.find(({ id }) => id === selectedId.value)
  if (!entry) return null
  const { id, stage, progress: [count, need] } = entry
  const { title, summary, giver, offer, thanks, reward } = QUESTS[id]
  const { name, role } = PEOPLE[giver]
  return {
    id, title, summary, giver: `${name}（${role}）`, progress: `${count} / ${need}`,
    status: { active: '受けた依頼', ready: `${name}に報告する`, done: '終えた依頼' }[stage],
    words: [{ label: '頼まれたときの言葉', text: offer }, ...(stage === 'done' ? [{ label: '果たしたときの言葉', text: thanks }] : [])],
    // 礼は、終えた依頼にだけ載せる
    reward: stage !== 'done' ? null : [
      { id: 'gold' as IconId, text: `金貨 ${reward.gold}` },
      ...(Object.entries(reward.items ?? {}) as [ItemId, number][]).map(([item, amount]) => ({ id: item as IconId, text: `${ITEMS[item].name} ×${amount}` }))
    ]
  }
})
</script>

<template>
  <div data-spatial class="grid min-h-full content-start gap-x-9 gap-y-6 md:grid-cols-2">
    <div data-group class="grid content-start gap-5">
      <section v-for="{ label, quests: entries } in lists" :key="label" :aria-label="label" class="grid gap-3">
        <h2 class="text-sm tracking-widest text-[#6b2412]">{{ label }}</h2>
        <p v-if="entries.length === 0" data-testid="no-quests" class="opacity-75">依頼はない</p>
        <!-- 囲みの分だけ外へ広げ、文字の左右を見出しにそろえる -->
        <ul v-else class="-mx-3 grid gap-1">
          <li v-for="{ id, stage, progress } in entries" :key="id">
            <button
              type="button" :data-testid="`quest-${id}`" :data-stage="stage" :data-default="id === selectedId || undefined" :aria-current="id === selectedId || undefined"
              class="relative flex w-full cursor-pointer items-baseline justify-between gap-4 border px-3 py-1.5 text-left tracking-wide outline-none! hover:text-[#6b2412]"
              :class="id === selectedId ? 'border-[#6b2412]' : 'border-transparent'" @focus="selectedId = id" @click="selectedId = id"
            >
              <OrnateCorners v-if="id === selectedId" class="-m-px text-[#6b2412] [--corner:0.8rem]" />
              {{ QUESTS[id].title }}
              <span v-if="stage !== 'done'" class="text-sm tracking-normal whitespace-nowrap tabular-nums text-[#6b2412]">{{ stage === 'ready' ? '報告する' : `${progress[0]} / ${progress[1]}` }}</span>
            </button>
          </li>
        </ul>
      </section>
    </div>

    <section v-if="selected" data-testid="quest-detail" :data-quest="selected.id" aria-label="選んだ依頼" aria-live="polite" class="grid content-start gap-3.5">
      <div class="grid gap-1">
        <span data-testid="quest-status" class="text-xs tracking-widest text-[#6b2412]">{{ selected.status }}</span>
        <h3 class="text-xl tracking-wide">{{ selected.title }}</h3>
      </div>
      <div class="ornate-rule" />
      <p class="leading-relaxed">{{ selected.summary }}</p>
      <dl class="grid grid-cols-[1fr_auto] items-center gap-y-1.5 text-sm">
        <dt>依頼人</dt><dd class="text-right">{{ selected.giver }}</dd>
        <dt>進み具合</dt><dd class="text-right tabular-nums">{{ selected.progress }}</dd>
        <template v-if="selected.reward">
          <dt>礼</dt>
          <dd data-testid="quest-reward" class="flex flex-wrap justify-end gap-x-4 gap-y-1.5">
            <span v-for="{ id, text } in selected.reward" :key="id" class="flex items-center gap-2 tabular-nums">
              <span class="slot-well grid size-9 place-items-center [--frame-width:6px]"><ItemIcon :id="id" class="size-[84%]" /></span>{{ text }}
            </span>
          </dd>
        </template>
      </dl>
      <div class="ornate-rule" />
      <figure v-for="{ label, text } in selected.words" :key="label" class="grid gap-1">
        <figcaption class="text-xs tracking-widest text-[#6b2412]">{{ label }}</figcaption>
        <blockquote class="border-l-2 border-[#6b2412]/60 pl-3 text-sm leading-relaxed">{{ text }}</blockquote>
      </figure>
    </section>
    <p v-else class="leading-loose">村や集落の人々に話しかけると、頼み事を聞ける。</p>
  </div>
</template>
