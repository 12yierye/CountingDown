<script setup lang="ts">
/** 接下来到期：按剩余天数排序的前三项，只读 */
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { AppConfig } from '@shared/types'
import { computeCountdown, resolveTarget } from '@shared/defaults'
import { computeBlockView, daysText } from '@/components/overview/format'
import type { OverviewBlock } from '@/settings/overviewLayout'

const props = defineProps<{ config: AppConfig; block: OverviewBlock }>()
const emit = defineEmits<{ (event: 'go', id: string): void }>()

const { t, locale } = useI18n()

const rows = computed(() =>
  (props.config.countdowns ?? [])
    .filter((item) => item.enabled)
    .map((item) => {
      const result = computeCountdown(resolveTarget(item.target))
      const view = computeBlockView(item, props.block, locale.value)
      return {
        id: item.id,
        name: item.name || t('editor.unnamed'),
        days: result.days,
        state: result.state,
        daysLabel: daysText(view, props.block, t),
        date: view.dateLabel
      }
    })
    // 「已过去」的排在最后：它们的天数是负数，直接排序会把最久远的顶到第一位
    .sort((a, b) => {
      const rank = (state: string): number => (state === 'today' ? 0 : state === 'future' ? 1 : 2)
      if (rank(a.state) !== rank(b.state)) return rank(a.state) - rank(b.state)
      return a.state === 'past' ? b.days - a.days : a.days - b.days
    })
    .slice(0, props.block.density === 'compact' ? 2 : 3)
)
</script>

<template>
  <div class="ov-upcoming">
    <p v-if="!rows.length" class="ov-empty">{{ t('overview.upcoming.empty') }}</p>
    <template v-else>
      <div v-for="row in rows" :key="row.id" class="ov-upcoming__row">
        <span class="ov-upcoming__name">{{ row.name }}</span>
        <span class="ov-upcoming__days" :class="{ 'is-today': row.state === 'today' }">
          {{ row.daysLabel }}
        </span>
        <span class="ov-upcoming__date">{{ row.date }}</span>
      </div>
    </template>
    <button class="ov-link" @click="emit('go', 'list')">{{ t('overview.upcoming.all') }}</button>
  </div>
</template>
