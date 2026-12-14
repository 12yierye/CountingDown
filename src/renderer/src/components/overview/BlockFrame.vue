<script setup lang="ts">
/**
 * 总览里的单块外壳。
 *
 * 只负责「标题栏 + 内容插槽 + 编辑态的三个把手」。块内内容由 7 个 Block 组件决定，
 * 布局与落位由 OverviewPanel 决定 —— 这样加一个块不需要碰拖拽代码。
 *
 * 编辑态的交互模型（一次改到底，别留缝）：
 *   - **整张卡都是拖动面**：pointerdown 挂在根节点上，块内任意位置按下都能拖。
 *   - **卡内功能全部停摆**：内容区加 `inert` + `pointer-events: none`，开关点不动、
 *     按钮按不动、悬停也不出提示 —— 拖卡片时正好压在开关上，误触一个就改了配置。
 *   - 编辑工具（齿轮 / 移除 / 缩放柄）必须 stopPropagation，否则按一下就会先起拖、
 *     松手时再触发一次落位重排，表现为「点齿轮，整页跳了一下」。
 */
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { OverviewBlock, OverviewBlockMeta } from '@/settings/overviewLayout'

const props = defineProps<{
  block: OverviewBlock
  meta: OverviewBlockMeta
  editing: boolean
  dragging: boolean
}>()

const emit = defineEmits<{
  (event: 'remove'): void
  (event: 'settings', anchor: HTMLElement): void
  (event: 'dragstart', payload: PointerEvent): void
  (event: 'resizestart', payload: PointerEvent): void
  (event: 'move', dx: number, dy: number): void
}>()

const { t } = useI18n()
const gearRef = ref<HTMLElement | null>(null)

/** 自定义标题优先；没填就回到 BLOCK_META 的默认标题 */
const title = computed(() => props.block.title || t(props.meta.titleKey))

function openSettings(): void {
  if (gearRef.value) emit('settings', gearRef.value)
}

/** 整卡拖动：编辑工具自己处理，别在这里起拖 */
function onPointerdown(event: PointerEvent): void {
  if (!props.editing) return
  const target = event.target as HTMLElement | null
  if (target?.closest('.ov-block__tool') || target?.closest('.ov-block__resize')) return
  emit('dragstart', event)
}

/** Alt+方向键：编辑态下的键盘换位（也给自动化脚本留一条稳定路径） */
function onKeydown(event: KeyboardEvent): void {
  if (!props.editing || !event.altKey) return
  const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[
    event.key
  ]
  if (!step) return
  event.preventDefault()
  emit('move', step[0], step[1])
}
</script>

<template>
  <section
    class="ov-block"
    :class="[`is-${block.density}`, { 'is-editing': editing, 'is-dragging': dragging }]"
    :data-block="block.id"
    tabindex="0"
    @pointerdown="onPointerdown"
    @keydown="onKeydown"
  >
    <header class="ov-block__head">
      <span v-if="editing" class="ov-block__grip" :title="t('overview.edit.drag')">
        <el-icon :size="13"><Rank /></el-icon>
      </span>
      <span class="ov-block__title">{{ title }}</span>
      <span v-if="editing" class="ov-block__tools">
        <button
          ref="gearRef"
          class="ov-block__tool"
          :title="t('overview.edit.format')"
          @pointerdown.stop
          @click="openSettings"
        >
          <el-icon :size="13"><Setting /></el-icon>
        </button>
        <button
          v-if="meta.removable"
          class="ov-block__tool is-danger"
          :title="t('overview.edit.remove')"
          @pointerdown.stop
          @click="emit('remove')"
        >
          <el-icon :size="13"><Close /></el-icon>
        </button>
      </span>
    </header>

    <!-- 编辑态：inert 让卡内一切可交互物（开关、按钮、提示）整体失效，拖卡片不会误触 -->
    <div class="ov-block__body" :inert="editing">
      <slot />
    </div>

    <span
      v-if="editing"
      class="ov-block__resize"
      :title="t('overview.edit.resize')"
      @pointerdown.stop="emit('resizestart', $event)"
    />
  </section>
</template>
