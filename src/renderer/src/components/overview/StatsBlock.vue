<script setup lang="ts">
/** 统计：四个数字，纯计算，不写任何配置 */
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { AppConfig } from '@shared/types'
import { computeCountdown, resolveTarget } from '@shared/defaults'
import type { OverviewBlock } from '@/settings/overviewLayout'

const props = defineProps<{ config: AppConfig; block: OverviewBlock }>()
defineEmits<{ (event: 'go', id: string): void }>()

const { t } = useI18n()

const items = computed(() => props.config.countdowns ?? [])

const stats = computed(() => {
  const views = items.value.map((item) => ({
    item,
    result: computeCountdown(resolveTarget(item.target))
  }))
  const nearest = views
    .filter((entry) => entry.item.enabled && entry.result.state === 'future')
    .sort((a, b) => a.result.days - b.result.days)[0]
  return {
    total: items.value.length,
    enabled: items.value.filter((item) => item.enabled).length,
    nearest: nearest ? nearest.item.name || t('editor.unnamed') : '—',
    nearestDays: nearest ? t('list.future', { days: nearest.result.days }) : '',
    passed: views.filter((entry) => entry.result.state === 'past').length
  }
})
</script>

<template>
  <div class="ov-stats">
    <div class="ov-stat">
      <span class="ov-stat__value">{{ stats.total }}</span>
      <span class="ov-stat__label">{{ t('overview.stats.total') }}</span>
    </div>
    <div class="ov-stat">
      <span class="ov-stat__value">{{ stats.enabled }}</span>
      <span class="ov-stat__label">{{ t('overview.stats.enabled') }}</span>
    </div>
    <div class="ov-stat ov-stat--wide">
      <span class="ov-stat__value ov-stat__value--text">{{ stats.nearest }}</span>
      <span class="ov-stat__label">{{ stats.nearestDays || t('overview.stats.nearest') }}</span>
    </div>
    <div v-if="block.density === 'detailed'" class="ov-stat">
      <span class="ov-stat__value">{{ stats.passed }}</span>
      <span class="ov-stat__label">{{ t('overview.stats.passed') }}</span>
    </div>
  </div>
</template>
