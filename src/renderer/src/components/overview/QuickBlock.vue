<script setup lang="ts">
/**
 * 常用开关。
 *
 * 一条原则：**只调用已有能力，不产出新设置项**。总览一旦开始发明配置，
 * 它就会变成「第二套设置」，正是这轮重构要避免的。
 */
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { ElMessage } from 'element-plus'
import type { AppConfig } from '@shared/types'
import { useWidgetVisibility } from '@/composables/useWidgetVisibility'
import { QUICK_ITEMS, QUICK_ITEM_LABEL } from '@/settings/overviewLayout'
import type { OverviewBlock, QuickItemId } from '@/settings/overviewLayout'

const props = defineProps<{ config: AppConfig; block: OverviewBlock }>()
const emit = defineEmits<{
  (event: 'patch', patch: unknown): void
  (event: 'go', id: string): void
}>()

const { t } = useI18n()

/**
 * 只渲染用户勾选的条目：`items` 没配过就是全部（老布局原样可用）。
 * 顺序固定走 QUICK_ITEMS，不按数组顺序 —— 这个浮层是「留哪些」，不是「怎么排」。
 */
const shown = computed<QuickItemId[]>(() => props.block.items ?? QUICK_ITEMS)
const has = (id: QuickItemId): boolean => shown.value.indexOf(id) >= 0

/** 动作区只在两个去处里至少留了一个时才出现，否则会出现一条空的分隔线 */
const hasActions = computed(() => has('snap') || has('backup'))

/** 与状态卡共用同一份可见性：状态卡里隐藏了卡片，这里的开关立刻跟着关 */
const { visible: widgetVisible, setVisible: setWidgetVisible } = useWidgetVisibility()

const alwaysOnTop = computed(() => props.config.behavior.alwaysOnTop === true)
const startAtLogin = computed(() => props.config.runtime.startAtLogin === true)
const notify = computed(() => props.config.runtime.notifications !== false)

async function toggleWidget(value: boolean): Promise<void> {
  await setWidgetVisible(value)
}

function setAlwaysOnTop(value: boolean): void {
  emit('patch', { behavior: { alwaysOnTop: value } })
}

async function setStartAtLogin(value: boolean): Promise<void> {
  const actual = await window.cd.setStartAtLogin(value)
  emit('patch', { runtime: { startAtLogin: actual } })
  if (value && actual !== value) ElMessage.warning(t('integration.startupHint'))
}

function setNotify(value: boolean): void {
  emit('patch', { runtime: { notifications: value } })
}

async function snapCorner(): Promise<void> {
  await window.cd.snapCorner('top-right')
  ElMessage.success(t('overview.quick.snapped'))
}

/**
 * 备份不再在这里直接做 —— 它有自己的设置页（含配置与布局两种备份）。
 * 总览只留一个入口，避免「同一个动作两处按钮、行为还不完全一样」。
 */
function openBackup(): void {
  emit('go', 'backup')
}
</script>

<template>
  <div class="ov-quick">
    <label v-if="has('showWidget')" class="ov-switch">
      <span>{{ t(QUICK_ITEM_LABEL.showWidget) }}</span>
      <el-switch :model-value="widgetVisible" size="small" @change="toggleWidget(Boolean($event))" />
    </label>

    <label v-if="has('alwaysOnTop')" class="ov-switch">
      <span>{{ t(QUICK_ITEM_LABEL.alwaysOnTop) }}</span>
      <el-switch :model-value="alwaysOnTop" size="small" @change="setAlwaysOnTop(Boolean($event))" />
    </label>

    <label v-if="has('startAtLogin')" class="ov-switch">
      <span>{{ t(QUICK_ITEM_LABEL.startAtLogin) }}</span>
      <el-switch
        :model-value="startAtLogin"
        size="small"
        @change="setStartAtLogin(Boolean($event))"
      />
    </label>

    <label v-if="has('notify')" class="ov-switch">
      <span>{{ t(QUICK_ITEM_LABEL.notify) }}</span>
      <el-switch :model-value="notify" size="small" @change="setNotify(Boolean($event))" />
    </label>

    <div v-if="hasActions" class="ov-quick__actions">
      <el-button v-if="has('snap')" size="small" plain @click="snapCorner">
        {{ t(QUICK_ITEM_LABEL.snap) }}
      </el-button>
      <el-button v-if="has('backup')" size="small" plain @click="openBackup">
        {{ t(QUICK_ITEM_LABEL.backup) }}
      </el-button>
    </div>
  </div>
</template>
