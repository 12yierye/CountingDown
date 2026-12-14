<script setup lang="ts">
/**
 * 快捷键与托盘：从「只读展示 + 底部一个小链接」改成整卡可点。
 *
 * 原来这块只有一个 kbd 和一句长说明，下面的「修改快捷键」是个 12px 文字链接 ——
 * 展示有、入口有，但说明写了三件事（快捷键、托盘、更多开关），4×2 的格子里换行
 * 还说不完。现在文案缩到一行，整张卡就是「去改快捷键」的入口。
 */
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { AppConfig } from '@shared/types'
import type { OverviewBlock } from '@/settings/overviewLayout'

const props = defineProps<{ config: AppConfig; block: OverviewBlock }>()
const emit = defineEmits<{ (event: 'go', id: string): void }>()

const { t } = useI18n()

const hotkey = computed(() => props.config.runtime.toggleHotkey || '')
</script>

<template>
  <button class="ov-card-link ov-hotkey" @click="emit('go', 'integration')">
    <span class="ov-hotkey__key">
      <kbd>{{ hotkey || t('overview.hotkey.none') }}</kbd>
    </span>
    <span class="ov-hotkey__hint">{{ t('overview.hotkey.hint') }}</span>
    <el-icon class="ov-card-link__go" :size="13"><ArrowRight /></el-icon>
  </button>
</template>
