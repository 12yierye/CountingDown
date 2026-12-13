/**
 * 块 id → 组件的唯一映射。
 * 布局模块（overviewLayout.ts）只管坐标与校验，不认识组件；组件在这里登记。
 */
import type { Component } from 'vue'
import type { OverviewBlockId } from '@/settings/overviewLayout'
import StatusBlock from '@/components/overview/StatusBlock.vue'
import ListBlock from '@/components/overview/ListBlock.vue'
import QuickBlock from '@/components/overview/QuickBlock.vue'
import StatsBlock from '@/components/overview/StatsBlock.vue'
import UpcomingBlock from '@/components/overview/UpcomingBlock.vue'
import HotkeyBlock from '@/components/overview/HotkeyBlock.vue'
import GuideBlock from '@/components/overview/GuideBlock.vue'

export const BLOCK_COMPONENTS: Record<OverviewBlockId, Component> = {
  status: StatusBlock,
  list: ListBlock,
  quick: QuickBlock,
  stats: StatsBlock,
  upcoming: UpcomingBlock,
  hotkey: HotkeyBlock,
  onboarding: GuideBlock
}
