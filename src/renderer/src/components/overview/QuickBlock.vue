<script setup lang="ts">
/**
 * 常用开关。
 *
 * 一条原则：**只调用已有能力，不产出新设置项**。总览一旦开始发明配置，
 * 它就会变成「第二套设置」，正是这轮重构要避免的。
 */
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { ElMessage } from 'element-plus'
import type { AppConfig } from '@shared/types'
import type { OverviewBlock } from '@/settings/overviewLayout'

const props = defineProps<{ config: AppConfig; block: OverviewBlock }>()
const emit = defineEmits<{
  (event: 'patch', patch: unknown): void
  (event: 'go', id: string): void
}>()

const { t } = useI18n()

const widgetVisible = ref(props.config.runtime.widgetVisible)

const alwaysOnTop = computed(() => props.config.behavior.alwaysOnTop === true)
const startAtLogin = computed(() => props.config.runtime.startAtLogin === true)
const notify = computed(() => props.config.runtime.notifications !== false)

async function toggleWidget(value: boolean): Promise<void> {
  const next = await window.cd.setWidgetVisible(value)
  widgetVisible.value = next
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
    <label class="ov-switch">
      <span>{{ t('overview.quick.showWidget') }}</span>
      <el-switch :model-value="widgetVisible" size="small" @change="toggleWidget(Boolean($event))" />
    </label>

    <label class="ov-switch">
      <span>{{ t('integration.trayAlwaysOnTop') }}</span>
      <el-switch :model-value="alwaysOnTop" size="small" @change="setAlwaysOnTop(Boolean($event))" />
    </label>

    <label class="ov-switch">
      <span>{{ t('integration.trayStartup') }}</span>
      <el-switch
        :model-value="startAtLogin"
        size="small"
        @change="setStartAtLogin(Boolean($event))"
      />
    </label>

    <label class="ov-switch">
      <span>{{ t('overview.quick.notify') }}</span>
      <el-switch :model-value="notify" size="small" @change="setNotify(Boolean($event))" />
    </label>

    <div class="ov-quick__actions">
      <el-button size="small" plain @click="snapCorner">
        {{ t('overview.quick.snap') }}
      </el-button>
      <el-button size="small" plain @click="openBackup">
        {{ t('overview.quick.backup') }}
      </el-button>
    </div>
  </div>
</template>
