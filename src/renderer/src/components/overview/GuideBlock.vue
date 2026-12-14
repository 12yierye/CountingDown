<script setup lang="ts">
/**
 * 重新看引导。
 *
 * 加这块不是要改引导 —— 引导本身不动。问题在「首次引导不是本人过的」：
 * 配置里 onboardedAt 一旦写下，引导就再也不会自动出现，用户也没有回看入口。
 *
 * 原来这里是「一段说明 + 一颗小按钮」，一块只有一行的卡片上占了两份重量。
 * 现在整张卡就是一个入口：一句话 + 箭头，点哪儿都进引导。
 */
import { useI18n } from 'vue-i18n'
import type { OverviewBlock } from '@/settings/overviewLayout'

defineProps<{ block: OverviewBlock; config?: unknown }>()

const { t } = useI18n()

function open(): void {
  void window.cd.openOnboarding()
}
</script>

<template>
  <button class="ov-card-link ov-guide" @click="open">
    <span class="ov-guide__text">{{ t('overview.guide.short') }}</span>
    <el-icon class="ov-card-link__go" :size="13"><ArrowRight /></el-icon>
  </button>
</template>
