<script setup lang="ts">
/**
 * 倒数日速览：把列表页最高频的动作（「显示在桌面上」换成另一项）搬到首屏。
 * 点行内的圆点即切换 `activeId`，不需要先进列表再点单选。
 */
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { ElMessage } from 'element-plus'
import type { AppConfig, CountdownItem } from '@shared/types'
import { computeBlockView, daysText } from '@/components/overview/format'
import type { OverviewBlock } from '@/settings/overviewLayout'

const props = defineProps<{ config: AppConfig; block: OverviewBlock }>()
const emit = defineEmits<{
  (event: 'patch', patch: unknown): void
  (event: 'go', id: string): void
}>()

const { t, locale } = useI18n()

/** 紧凑档少显示一行；块再高也不会自动撑出滚动条，行数写死更好预期 */
const limit = computed(() => (props.block.density === 'compact' ? 4 : 6))

interface Row {
  item: CountdownItem
  name: string
  days: string
  date: string
  state: 'future' | 'today' | 'past'
}

const rows = computed<Row[]>(() =>
  (props.config.countdowns ?? []).slice(0, limit.value).map((item) => {
    const view = computeBlockView(item, props.block, locale.value)
    return {
      item,
      name: item.name || t('editor.unnamed'),
      days: daysText(view, props.block, t),
      date: view.dateLabel,
      state: view.state
    }
  })
)

const overflow = computed(() => (props.config.countdowns?.length ?? 0) - rows.value.length)

function pick(row: Row): void {
  if (!row.item.enabled) {
    ElMessage.warning(t('list.enableFirst'))
    return
  }
  if (row.item.id === props.config.activeId) return
  emit('patch', { activeId: row.item.id })
}
</script>

<template>
  <div class="ov-list">
    <p v-if="!rows.length" class="ov-empty">{{ t('overview.list.empty') }}</p>

    <template v-else>
      <button
        v-for="row in rows"
        :key="row.item.id"
        class="ov-list__row"
        :class="{
          'is-active': row.item.id === config.activeId,
          'is-disabled': !row.item.enabled,
          'is-today': row.state === 'today'
        }"
        @click="pick(row)"
      >
        <span class="ov-list__dot" />
        <span class="ov-list__name">{{ row.name }}</span>
        <span class="ov-list__days">{{ row.days }}</span>
        <span v-if="block.density === 'detailed'" class="ov-list__date">{{ row.date }}</span>
      </button>
    </template>

    <button v-if="overflow > 0" class="ov-list__more" @click="emit('go', 'list')">
      {{ t('overview.list.more', { count: overflow }) }}
    </button>
  </div>
</template>
