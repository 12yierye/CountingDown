<script setup lang="ts">
/**
 * 状态卡：总览的主块，也是全局唯一的「显示 / 隐藏桌面卡片」入口。
 *
 * 可见性读的是 `getWidgetStatus()`（主进程运行时真值），不是
 * `config.runtime.widgetVisible`（期望值）—— 卡片被用户从任务栏关掉之后，
 * 配置里仍然是 true，拿它渲染就会出现「写着显示中、桌面上啥也没有」。
 */
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { AppConfig } from '@shared/types'
import { findActiveItem } from '@shared/defaults'
import CountdownPreview from '@/components/CountdownPreview.vue'
import { computeBlockView, daysText } from '@/components/overview/format'
import { useWidgetVisibility } from '@/composables/useWidgetVisibility'
import { STATUS_ACTIONS, STATUS_ACTION_LABEL } from '@/settings/overviewLayout'
import type { OverviewBlock, StatusActionId } from '@/settings/overviewLayout'

const props = defineProps<{ config: AppConfig; block: OverviewBlock }>()
const emit = defineEmits<{ (event: 'go', id: string): void }>()

const { t, locale } = useI18n()

const active = computed(() => findActiveItem(props.config))
const view = computed(() =>
  active.value ? computeBlockView(active.value, props.block, locale.value) : null
)
const statusDays = computed(() =>
  view.value && active.value ? daysText(view.value, props.block, t) : ''
)

/** 与「常用开关」共用同一份可见性：任一处切换，两处同时变 */
const { visible, setVisible } = useWidgetVisibility()

/** 可配置的操作按钮：`actions` 没配过就是三颗全显示 */
const shownActions = computed<StatusActionId[]>(() => props.block.actions ?? STATUS_ACTIONS)
const hasAction = (id: StatusActionId): boolean => shownActions.value.indexOf(id) >= 0

async function toggleVisible(): Promise<void> {
  await setVisible(!visible.value)
}

function cornerLabel(corner: string): string {
  switch (corner) {
    case 'top-left':
      return t('layout.topLeft')
    case 'top-right':
      return t('layout.topRight')
    case 'bottom-left':
      return t('layout.bottomLeft')
    case 'bottom-right':
      return t('layout.bottomRight')
    default:
      return t('layout.custom')
  }
}
</script>

<template>
  <div class="ov-status" :class="{ 'is-compact': block.density === 'compact' }">
    <div class="ov-status__canvas">
      <!-- 静止模式：总览里没必要为了一个缩略图跑每秒定时器 -->
      <CountdownPreview :config="config" :item="active" :title="active?.name || ''" still />
    </div>

    <div class="ov-status__info">
      <p class="ov-status__name">{{ active?.name || t('overview.status.noItem') }}</p>
      <p v-if="view" class="ov-status__days">
        <strong>{{ statusDays }}</strong>
        <span class="ov-status__date">{{ view.dateLabel }}</span>
      </p>

      <div class="ov-status__chips">
        <span class="ov-chip" :class="visible ? 'is-on' : 'is-off'">
          {{ visible ? t('overview.status.shown') : t('overview.status.hidden') }}
        </span>
        <span class="ov-chip">{{ cornerLabel(config.runtime.window.cornerPreset) }}</span>
        <span v-if="config.behavior.alwaysOnTop" class="ov-chip">
          {{ t('integration.trayAlwaysOnTop') }}
        </span>
        <span class="ov-chip">
          {{ config.runtime.toggleHotkey || t('overview.hotkey.none') }}
        </span>
      </div>

      <div v-if="shownActions.length" class="ov-status__actions">
        <el-button v-if="hasAction('toggle')" size="small" type="primary" plain @click="toggleVisible">
          {{ visible ? t('overview.status.hide') : t('overview.status.show') }}
        </el-button>
        <el-button v-if="hasAction('switchItem')" size="small" plain @click="emit('go', 'list')">
          {{ t(STATUS_ACTION_LABEL.switchItem) }}
        </el-button>
        <el-button
          v-if="hasAction('appearance')"
          size="small"
          plain
          @click="emit('go', 'appearance')"
        >
          {{ t(STATUS_ACTION_LABEL.appearance) }}
        </el-button>
      </div>
    </div>
  </div>
</template>
