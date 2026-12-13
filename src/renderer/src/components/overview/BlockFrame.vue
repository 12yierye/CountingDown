<script setup lang="ts">
/**
 * 总览里的单块外壳。
 *
 * 只负责「标题栏 + 内容插槽 + 编辑态的三个把手」。块内内容由 7 个 Block 组件决定，
 * 布局与落位由 OverviewPanel 决定 —— 这样加一个块不需要碰拖拽代码。
 */
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { OverviewBlock, OverviewBlockMeta } from '@/settings/overviewLayout'

defineProps<{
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

function openSettings(): void {
  if (gearRef.value) emit('settings', gearRef.value)
}

/** Alt+方向键：编辑态下的键盘换位（也给自动化脚本留一条稳定路径） */
function onKeydown(event: KeyboardEvent): void {
  if (!event.altKey) return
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
    @keydown="onKeydown"
  >
    <header class="ov-block__head">
      <span
        v-if="editing"
        class="ov-block__grip"
        :title="t('overview.edit.drag')"
        @pointerdown="emit('dragstart', $event)"
      >
        <el-icon :size="13"><Rank /></el-icon>
      </span>
      <span class="ov-block__title">{{ t(meta.titleKey) }}</span>
      <span v-if="editing" class="ov-block__tools">
        <button
          ref="gearRef"
          class="ov-block__tool"
          :title="t('overview.edit.format')"
          @click="openSettings"
        >
          <el-icon :size="13"><Setting /></el-icon>
        </button>
        <button
          v-if="meta.removable"
          class="ov-block__tool is-danger"
          :title="t('overview.edit.remove')"
          @click="emit('remove')"
        >
          <el-icon :size="13"><Close /></el-icon>
        </button>
      </span>
    </header>

    <div class="ov-block__body">
      <slot />
    </div>

    <span
      v-if="editing"
      class="ov-block__resize"
      :title="t('overview.edit.resize')"
      @pointerdown="emit('resizestart', $event)"
    />
  </section>
</template>
