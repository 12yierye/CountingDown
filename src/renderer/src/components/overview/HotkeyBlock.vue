<script setup lang="ts">
/** 快捷键与托盘：只读展示 + 两个去处，改快捷键仍然在设置里 */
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
  <div class="ov-hotkey">
    <div class="ov-hotkey__key">
      <kbd>{{ hotkey || t('overview.hotkey.none') }}</kbd>
    </div>
    <p class="ov-hotkey__hint">{{ t('overview.hotkey.hint') }}</p>
    <button class="ov-link" @click="emit('go', 'integration')">
      {{ t('overview.hotkey.edit') }}
    </button>
  </div>
</template>
