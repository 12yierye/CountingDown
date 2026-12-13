<script setup lang="ts">
/**
 * 备份与恢复。
 *
 * 以前这块是「启动与系统」里一张默认收起的折叠卡片，只放得下导出/导入两个按钮；
 * 总览布局的导出/导入则挤在总览的编辑工具栏里 —— 同一个概念两个位置。
 * 现在合成一页：配置备份 + 总览布局备份，两种东西各一块，按钮都在这儿。
 */
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { ElMessage, ElMessageBox } from 'element-plus'
import type { AppConfig } from '@shared/types'
import SettingSection from '@/components/SettingSection.vue'
import {
  defaultOverviewLayout,
  loadOverviewLayout,
  parseLayoutJson,
  saveOverviewLayout,
  serializeLayout
} from '@/settings/overviewLayout'

defineProps<{ config: AppConfig }>()

const { t } = useI18n()
const busy = ref(false)

/** 导出布局时写进外壳，方便日后对版本 */
const appVersion = ref('')
async function ensureVersion(): Promise<string> {
  if (!appVersion.value) {
    const info = await window.cd.getHostInfo()
    appVersion.value = info.appVersion
  }
  return appVersion.value
}

async function openConfigFolder(): Promise<void> {
  const path = await window.cd.openConfigFile()
  if (path) ElMessage.warning(path)
}

async function exportSettings(): Promise<void> {
  if (busy.value) return
  busy.value = true
  try {
    const result = await window.cd.exportConfig()
    if (result.ok) ElMessage.success(t('backup.exported', { path: result.path }))
    else if (!result.canceled) ElMessage.error(result.error ?? t('backup.exportFailed'))
  } finally {
    busy.value = false
  }
}

async function importSettings(): Promise<void> {
  if (busy.value) return
  busy.value = true
  try {
    const result = await window.cd.importConfig()
    if (result.ok) {
      ElMessage.success(t('backup.imported'))
      return
    }
    if (result.canceled) return
    ElMessage.error(
      result.error === 'INVALID_CONFIG'
        ? t('backup.importInvalid')
        : t('backup.importFailed', { error: result.error ?? '' })
    )
  } finally {
    busy.value = false
  }
}

async function exportLayout(): Promise<void> {
  if (busy.value) return
  busy.value = true
  try {
    const version = await ensureVersion()
    const result = await window.cd.exportOverviewLayout(
      serializeLayout(loadOverviewLayout(), version)
    )
    if (result.ok) ElMessage.success(t('backup.layoutExported'))
    else if (!result.canceled) ElMessage.error(t('backup.exportFailed'))
  } finally {
    busy.value = false
  }
}

async function importLayout(): Promise<void> {
  if (busy.value) return
  busy.value = true
  try {
    const result = await window.cd.importOverviewLayout()
    if (result.canceled) return
    if (!result.ok) {
      ElMessage.error(t('backup.importFailed', { error: result.error ?? '' }))
      return
    }
    // 校验与钳制都在 parseLayoutJson 里，坏文件不会把网格撑坏
    saveOverviewLayout(parseLayoutJson(result.json))
    ElMessage.success(t('backup.layoutImported'))
  } catch {
    ElMessage.error(t('backup.layoutImportInvalid'))
  } finally {
    busy.value = false
  }
}

async function resetLayout(): Promise<void> {
  try {
    await ElMessageBox.confirm(t('backup.layoutResetConfirm'), t('backup.layoutResetTitle'), {
      confirmButtonText: t('common.confirm'),
      cancelButtonText: t('common.cancel'),
      type: 'warning'
    })
  } catch {
    return
  }
  saveOverviewLayout(defaultOverviewLayout())
  ElMessage.success(t('backup.layoutResetDone'))
}
</script>

<template>
  <SettingSection
    :title="t('backup.settingsTitle')"
    :help="t('backup.settingsHint')"
    persist-key="backup.settings"
  >
    <FieldRow stacked :hint="t('backup.settingsRowHint')">
      <div class="inline-group">
        <el-button size="small" plain :loading="busy" @click="exportSettings">
          {{ t('backup.exportConfig') }}
        </el-button>
        <el-button size="small" plain :loading="busy" @click="importSettings">
          {{ t('backup.importConfig') }}
        </el-button>
        <el-button size="small" text @click="openConfigFolder">
          {{ t('backup.openConfigFile') }}
        </el-button>
      </div>
    </FieldRow>
  </SettingSection>

  <SettingSection
    :title="t('backup.layoutTitle')"
    :help="t('backup.layoutHint')"
    persist-key="backup.layout"
  >
    <FieldRow stacked :hint="t('backup.layoutRowHint')">
      <div class="inline-group">
        <el-button size="small" plain :loading="busy" @click="exportLayout">
          {{ t('backup.exportLayout') }}
        </el-button>
        <el-button size="small" plain :loading="busy" @click="importLayout">
          {{ t('backup.importLayout') }}
        </el-button>
        <el-button size="small" text @click="resetLayout">
          {{ t('backup.layoutReset') }}
        </el-button>
      </div>
    </FieldRow>
  </SettingSection>
</template>

<style scoped>
.inline-group {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
</style>
