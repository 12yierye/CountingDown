<script setup lang="ts">
/**
 * 总览面板。
 *
 * 一个 12 列网格，块的位置只存「列号 / 行号」，像素在渲染时按容器宽度换算 ——
 * 窗口一缩放，位置自然跟着走，不需要重存布局。
 *
 * 拖动/缩放的两个层次（这也是「不要松手才有动画」的关键）：
 *   - 块本身**跟手**：拖动时按像素跟随指针，缩放时按像素连续改宽高，中途没有跳变；
 *   - 网格里另画一个**预测框**（.ov-ghost）：显示松手后真正会占的那几格，
 *     带过渡动画和 `7×3` 的尺寸标注 —— 用户拖到一半就知道结果，不用松手试。
 * 松手才做落位与重排；如果拖动中就实时重排，鼠标经过别的块时整页会跳。
 */
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { ElMessage, ElMessageBox } from 'element-plus'
import type { AppConfig } from '@shared/types'
import {
  BLOCK_META,
  BLOCK_ORDER,
  OVERVIEW_COLUMNS,
  OVERVIEW_GAP,
  OVERVIEW_ROW_HEIGHT,
  addBlock,
  loadOverviewLayout,
  moveBlock,
  removeBlock,
  resetOverviewLayout,
  resizeBlock,
  saveOverviewLayout,
  updateBlock
} from '@/settings/overviewLayout'
import type {
  OverviewBlock,
  OverviewBlockId,
  OverviewDateStyle,
  OverviewDaysStyle,
  OverviewLayout
} from '@/settings/overviewLayout'
import BlockFrame from '@/components/overview/BlockFrame.vue'
import { BLOCK_COMPONENTS } from '@/components/overview/registry'

defineProps<{ config: AppConfig }>()
const emit = defineEmits<{
  (event: 'patch', patch: unknown): void
  (event: 'go', id: string): void
}>()

const { t } = useI18n()

const layout = ref<OverviewLayout>(loadOverviewLayout())
const editing = ref(false)

/** 网格实测宽度：列宽由它算，不写死 */
const gridRef = ref<HTMLElement | null>(null)
const gridWidth = ref(0)
let observer: ResizeObserver | null = null

function measure(): void {
  const el = gridRef.value
  gridWidth.value = el ? el.clientWidth : 0
}

onMounted(() => {
  measure()
  if (gridRef.value) {
    observer = new ResizeObserver(() => measure())
    observer.observe(gridRef.value)
  }
  window.addEventListener('pointerdown', onGlobalPointerDown, true)
  window.addEventListener('keydown', onGlobalKeydown, true)
})

onBeforeUnmount(() => {
  observer?.disconnect()
  observer = null
  window.removeEventListener('pointerdown', onGlobalPointerDown, true)
  window.removeEventListener('keydown', onGlobalKeydown, true)
  stopDrag()
  if (saveTimer) clearTimeout(saveTimer)
})

/* -------------------------------- 保存 -------------------------------- */

let saveTimer: ReturnType<typeof setTimeout> | null = null

/** 拖一次会有几十帧更新，落盘合并到一次 */
function scheduleSave(): void {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    saveTimer = null
    saveOverviewLayout(layout.value)
  }, 250)
}

watch(layout, scheduleSave, { deep: true })

/* ------------------------------- 几何换算 ------------------------------- */

/**
 * 编辑态的两种留白，缺一不可：
 *
 *   PAD    容器四边到最近一条网格线的距离。没有它，第一条线正好压在容器左上角，
 *          看起来像「框贴边」；有了它，四边留白恒等于 PAD。
 *   GUTTER 块四边到它所在格子线的距离。块是不透明的，正好压在线上时只有右侧与下方
 *          能看到线，像「网格只有半边」；让块在格子里居中内缩 GUTTER，四边就都能看见。
 *
 * 两者都是常量，所以无论窗口多宽、几行几列，块到线的距离都严格相等。
 */
const PAD = 6
const GUTTER = 3

/** 编辑态才有留白：非编辑态块铺满整格，保持原来的观感 */
const pad = computed(() => (editing.value ? PAD : 0))

const colWidth = computed(() =>
  gridWidth.value > 0
    ? (gridWidth.value - pad.value * 2 - OVERVIEW_GAP * (OVERVIEW_COLUMNS - 1)) / OVERVIEW_COLUMNS
    : 0
)

const stepX = computed(() => colWidth.value + OVERVIEW_GAP)
const stepY = computed(() => OVERVIEW_ROW_HEIGHT + OVERVIEW_GAP)

function px(columns: number): number {
  return columns * colWidth.value + Math.max(0, columns - 1) * OVERVIEW_GAP
}

function rowPx(rows: number): number {
  return rows * OVERVIEW_ROW_HEIGHT + Math.max(0, rows - 1) * OVERVIEW_GAP
}

/** 块在像素坐标系里的方框：渲染、拖动起点、缩放上限都用它，保证三处算式只有一份 */
function boxOf(block: OverviewBlock): { left: number; top: number; width: number; height: number } {
  const gutter = editing.value ? GUTTER : 0
  const left = pad.value + block.x * stepX.value + gutter
  const top = pad.value + block.y * stepY.value + gutter
  /**
   * 贴着最右一列的块用「网格右边界减去左偏移」当宽度。
   * 列宽是除出来的小数，累加之后右边缘会比网格宽出零点几像素。
   */
  const width =
    block.x + block.w >= OVERVIEW_COLUMNS && gridWidth.value > 0
      ? Math.max(0, gridWidth.value - pad.value - left - gutter)
      : px(block.w) - gutter * 2
  return { left, top, width, height: rowPx(block.h) - gutter * 2 }
}

function blockStyle(block: OverviewBlock): Record<string, string> {
  const preview = drag.value
  // 正在拖/缩的那一块跟手走像素，不走网格
  if (preview && preview.id === block.id && float.value) {
    return {
      left: `${float.value.left}px`,
      top: `${float.value.top}px`,
      width: `${float.value.width}px`,
      height: `${float.value.height}px`,
      zIndex: '3'
    }
  }
  const box = boxOf(block)
  return {
    left: `${box.left}px`,
    top: `${box.top}px`,
    width: `${box.width}px`,
    height: `${box.height}px`
  }
}

/** 预测框：松手后真正会占的格子 */
/** 预测框：画的是「松手后块会占的位置」，所以内缩与块同一套 */
const ghostStyle = computed<Record<string, string>>(() => {
  const view = preview.value
  if (!view) return {} as Record<string, string>
  const box = boxOf({ id: view.id, x: view.x, y: view.y, w: view.w, h: view.h, density: 'detailed', format: {} })
  return {
    left: `${box.left}px`,
    top: `${box.top}px`,
    width: `${box.width}px`,
    height: `${box.height}px`
  }
})

/** 用到的行数：编辑态多留一行落点 */
const rowCount = computed(() => {
  const bottom = layout.value.blocks.reduce((max, block) => Math.max(max, block.y + block.h), 0)
  return editing.value ? bottom + 1 : bottom
})

/** 网格高度：行数 × 行距 + 上下两段留白 */
const gridHeight = computed(
  () => pad.value * 2 + rowCount.value * stepY.value - OVERVIEW_GAP
)

/**
 * 网格线位置，全部由公式算出 —— 不用 CSS 背景平铺。
 *
 * 平铺的 `background-size` 是百分比，浏览器按小数像素重复铺，宽度累积舍入后
 * 会出现「一些格 77px、一些格 78px」；而且第一根线固定压在 0 处，容器左上角就贴线。
 * 这里把每格的左右两条边都算成具体坐标，交给 SVG 画：宽窄一致、四边留白一致。
 */
const verticalLines = computed(() => {
  if (!editing.value || gridWidth.value <= 0) return []
  const lines: number[] = []
  for (let i = 0; i < OVERVIEW_COLUMNS; i += 1) {
    const left = pad.value + i * stepX.value
    lines.push(left, left + colWidth.value)
  }
  return lines
})

const horizontalLines = computed(() => {
  if (!editing.value) return []
  const lines: number[] = []
  for (let j = 0; j < rowCount.value; j += 1) {
    const top = pad.value + j * stepY.value
    lines.push(top, top + OVERVIEW_ROW_HEIGHT)
  }
  return lines
})

/* -------------------------------- 拖拽 -------------------------------- */

interface DragState {
  id: OverviewBlockId
  mode: 'move' | 'resize'
  startX: number
  startY: number
  origin: { x: number; y: number; w: number; h: number }
  originPx: { left: number; top: number; width: number; height: number }
}

const drag = ref<DragState | null>(null)
/** 跟手的像素位置/尺寸：只给被拖的那一块用 */
const float = ref<{ left: number; top: number; width: number; height: number } | null>(null)
/** 吸附后的目标格：画预测框用 */
const preview = ref<{ id: OverviewBlockId; x: number; y: number; w: number; h: number } | null>(null)

function beginDrag(block: OverviewBlock, mode: 'move' | 'resize', event: PointerEvent): void {
  if (!editing.value) return
  event.preventDefault()
  event.stopPropagation()
  // 起点就用块当前的真实方框（含 pad 与 gutter），拖起来不会先跳一下
  const originPx = boxOf(block)
  drag.value = {
    id: block.id,
    mode,
    startX: event.clientX,
    startY: event.clientY,
    origin: { x: block.x, y: block.y, w: block.w, h: block.h },
    originPx
  }
  float.value = { ...originPx }
  preview.value = { id: block.id, ...drag.value.origin }
  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', endDrag)
  window.addEventListener('pointercancel', endDrag)
}

function onPointerMove(event: PointerEvent): void {
  const state = drag.value
  if (!state || !float.value || stepX.value <= 0) return
  const dx = event.clientX - state.startX
  const dy = event.clientY - state.startY
  const meta = BLOCK_META[state.id]

  if (state.mode === 'move') {
    // 块跟手：像素级跟随指针，但不允许拖出容器上边界（留白也要保留）
    float.value = {
      ...state.originPx,
      left: state.originPx.left + dx,
      top: Math.max(pad.value, state.originPx.top + dy)
    }
    // 预测框吸附到格
    const dcol = Math.round(dx / stepX.value)
    const drow = Math.round(dy / stepY.value)
    const x = Math.min(Math.max(state.origin.x + dcol, 0), OVERVIEW_COLUMNS - state.origin.w)
    preview.value = { id: state.id, x, y: Math.max(state.origin.y + drow, 0), w: state.origin.w, h: state.origin.h }
    return
  }

  // 缩放：宽高跟手。最小尺寸与右边界都按「块的真实方框」换算（含两侧 gutter）
  const gutter = editing.value ? GUTTER : 0
  const minWidth = px(meta.minW) - gutter * 2
  const minHeight = rowPx(meta.minH) - gutter * 2
  const maxWidth = gridWidth.value - pad.value - state.originPx.left - gutter
  const width = Math.min(Math.max(state.originPx.width + dx, minWidth), maxWidth)
  const height = Math.max(state.originPx.height + dy, minHeight)
  float.value = { ...state.originPx, width, height }

  // 预测框吸附到整格：把方框宽度加回两侧 gutter 与缝宽，再按步距取整
  const cols = Math.min(
    Math.max(Math.round((width + gutter * 2 + OVERVIEW_GAP) / stepX.value), meta.minW),
    OVERVIEW_COLUMNS - state.origin.x
  )
  const rows = Math.max(Math.round((height + gutter * 2 + OVERVIEW_GAP) / stepY.value), meta.minH)
  preview.value = { id: state.id, x: state.origin.x, y: state.origin.y, w: cols, h: rows }
}

function endDrag(): void {
  const state = drag.value
  const view = preview.value
  detachDragListeners()
  drag.value = null
  float.value = null
  preview.value = null
  if (!state || !view) return
  layout.value =
    state.mode === 'move'
      ? moveBlock(layout.value, state.id, view.x, view.y)
      : resizeBlock(layout.value, state.id, view.w, view.h)
}

function detachDragListeners(): void {
  window.removeEventListener('pointermove', onPointerMove)
  window.removeEventListener('pointerup', endDrag)
  window.removeEventListener('pointercancel', endDrag)
}

function stopDrag(): void {
  detachDragListeners()
  drag.value = null
  float.value = null
  preview.value = null
}

/** 键盘换位（Alt + 方向键），一格一步 */
function nudge(block: OverviewBlock, dx: number, dy: number): void {
  layout.value = moveBlock(
    layout.value,
    block.id,
    Math.min(Math.max(block.x + dx, 0), OVERVIEW_COLUMNS - block.w),
    Math.max(block.y + dy, 0)
  )
}

/* ------------------------------- 编辑动作 ------------------------------- */

function toggleEditing(): void {
  editing.value = !editing.value
  if (!editing.value) closePopover()
}

function dropBlock(id: OverviewBlockId): void {
  layout.value = removeBlock(layout.value, id)
}

async function restoreDefault(): Promise<void> {
  try {
    await ElMessageBox.confirm(t('overview.edit.resetConfirm'), t('overview.edit.resetTitle'), {
      confirmButtonText: t('common.confirm'),
      cancelButtonText: t('common.cancel'),
      type: 'warning'
    })
  } catch {
    return
  }
  layout.value = resetOverviewLayout()
  ElMessage.success(t('overview.edit.resetDone'))
}

const missingBlocks = computed(() =>
  BLOCK_ORDER.filter((id) => !layout.value.blocks.some((block) => block.id === id))
)

const addOpen = ref(false)

function appendBlock(id: OverviewBlockId): void {
  layout.value = addBlock(layout.value, id)
  addOpen.value = false
}

/* ------------------------------ 格式浮层 ------------------------------ */

const popover = reactive<{
  open: boolean
  id: OverviewBlockId | null
  top: number
  left: number
}>({ open: false, id: null, top: 0, left: 0 })

const popoverBlock = computed(() =>
  popover.id ? layout.value.blocks.find((block) => block.id === popover.id) ?? null : null
)

const popoverMeta = computed(() => (popover.id ? BLOCK_META[popover.id] : null))

function openPopover(id: OverviewBlockId, anchor: HTMLElement): void {
  const rect = anchor.getBoundingClientRect()
  popover.id = id
  popover.open = true
  popover.top = rect.bottom + 6
  popover.left = Math.min(rect.left - 140, window.innerWidth - 300)
}

function closePopover(): void {
  popover.open = false
  popover.id = null
}

function onGlobalPointerDown(event: PointerEvent): void {
  if (!popover.open) return
  const target = event.target as HTMLElement | null
  if (target?.closest('.ov-pop')) return
  if (target?.closest('.ov-block__tool')) return
  closePopover()
}

function onGlobalKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape') return
  if (popover.open) {
    closePopover()
    return
  }
  if (editing.value) editing.value = false
}

function setDensity(value: 'compact' | 'detailed'): void {
  if (!popover.id) return
  layout.value = updateBlock(layout.value, popover.id, { density: value })
}

function setDateFormat(value: OverviewDateStyle | undefined): void {
  if (!popover.id || !popoverBlock.value) return
  layout.value = updateBlock(layout.value, popover.id, {
    format: { ...popoverBlock.value.format, dateStyle: value }
  })
}

function setWeekday(value: 'inherit' | 'show' | 'hide'): void {
  if (!popover.id || !popoverBlock.value) return
  layout.value = updateBlock(layout.value, popover.id, {
    format: { ...popoverBlock.value.format, weekday: value }
  })
}

function setDaysStyle(value: OverviewDaysStyle): void {
  if (!popover.id || !popoverBlock.value) return
  layout.value = updateBlock(layout.value, popover.id, {
    format: { ...popoverBlock.value.format, daysStyle: value }
  })
}
</script>

<template>
  <div class="ov">
    <!--
      工具栏挂到顶栏、与页面标题同级。容器常驻在 SettingsApp 的顶栏里，
      所以这里可以直接 Teleport；切到别的页面时容器只是被隐藏。
    -->
    <Teleport to="#ov-toolbar-slot" defer>
      <template v-if="editing">
        <el-button size="small" plain :disabled="!missingBlocks.length" @click="addOpen = !addOpen">
          {{ t('overview.edit.add') }}
        </el-button>
        <el-button size="small" plain @click="restoreDefault">
          {{ t('overview.edit.reset') }}
        </el-button>
        <el-button size="small" type="primary" @click="toggleEditing">
          {{ t('overview.edit.done') }}
        </el-button>
      </template>
      <el-button v-else size="small" plain @click="toggleEditing">
        {{ t('overview.edit.enter') }}
      </el-button>
    </Teleport>

    <p v-if="editing" class="ov-tip">{{ t('overview.edit.tip') }}</p>

    <div
      ref="gridRef"
      class="ov-grid"
      :class="{ 'is-editing': editing }"
      :style="{
        height: `${gridHeight}px`,
        '--ov-col': `${colWidth}px`,
        '--ov-gap': `${OVERVIEW_GAP}px`,
        '--ov-pad': `${pad}px`,
        '--ov-step-x': `${stepX}px`,
        '--ov-step-y': `${stepY}px`,
        '--ov-row': `${OVERVIEW_ROW_HEIGHT}px`
      }"
    >
      <!--
        网格线用 SVG 画，位置由公式算出，不用 CSS 背景平铺。
        平铺是按小数像素重复的，宽度会累积舍入成「77 / 78 / 78 / 77」；
        而且第一根线压在 0 处，容器左上角就贴死了。
      -->
      <svg
        v-if="editing"
        class="ov-lines"
        :width="gridWidth"
        :height="gridHeight"
        aria-hidden="true"
      >
        <line
          v-for="(x, index) in verticalLines"
          :key="`v${index}`"
          :x1="x"
          :x2="x"
          y1="0"
          :y2="gridHeight"
        />
        <line
          v-for="(y, index) in horizontalLines"
          :key="`h${index}`"
          x1="0"
          :x2="gridWidth"
          :y1="y"
          :y2="y"
        />
      </svg>

      <!-- 预测框：松手后会占的格子，跟手的是块本身 -->
      <div v-if="preview" class="ov-ghost" :style="ghostStyle">
        <span class="ov-ghost__size">{{ preview.w }}×{{ preview.h }}</span>
      </div>

      <BlockFrame
        v-for="block in layout.blocks"
        :key="block.id"
        class="ov-grid__cell"
        :style="blockStyle(block)"
        :block="block"
        :meta="BLOCK_META[block.id]"
        :editing="editing"
        :dragging="drag?.id === block.id"
        @remove="dropBlock(block.id)"
        @settings="(anchor: HTMLElement) => openPopover(block.id, anchor)"
        @dragstart="(event: PointerEvent) => beginDrag(block, 'move', event)"
        @resizestart="(event: PointerEvent) => beginDrag(block, 'resize', event)"
        @move="(dx: number, dy: number) => nudge(block, dx, dy)"
      >
        <component
          :is="BLOCK_COMPONENTS[block.id]"
          :config="config"
          :block="block"
          @patch="(p: unknown) => emit('patch', p)"
          @go="(id: string) => emit('go', id)"
        />
      </BlockFrame>
    </div>

    <!-- 添加块 -->
    <div v-if="addOpen && editing" class="ov-pop ov-add">
      <p class="ov-pop__title">{{ t('overview.edit.addTitle') }}</p>
      <button v-for="id in missingBlocks" :key="id" class="ov-pop__row" @click="appendBlock(id)">
        {{ t(BLOCK_META[id].titleKey) }}
      </button>
      <p v-if="!missingBlocks.length" class="ov-empty">{{ t('overview.edit.addEmpty') }}</p>
    </div>

    <!-- 块格式 -->
    <div
      v-if="popover.open && popoverBlock && popoverMeta"
      class="ov-pop ov-format"
      :style="{ top: `${popover.top}px`, left: `${popover.left}px` }"
    >
      <p class="ov-pop__title">{{ t('overview.edit.density') }}</p>
      <div class="ov-seg">
        <button :class="{ 'is-on': popoverBlock.density === 'compact' }" @click="setDensity('compact')">
          {{ t('overview.edit.densityCompact') }}
        </button>
        <button :class="{ 'is-on': popoverBlock.density === 'detailed' }" @click="setDensity('detailed')">
          {{ t('overview.edit.densityDetailed') }}
        </button>
      </div>

      <template v-if="popoverMeta.caps.includes('date')">
        <p class="ov-pop__title">{{ t('overview.edit.dateStyle') }}</p>
        <div class="ov-seg">
          <button
            :class="{ 'is-on': (popoverBlock.format.dateStyle ?? 'zh') === 'zh' }"
            @click="setDateFormat('zh')"
          >
            {{ t('overview.edit.dateZh') }}
          </button>
          <button
            :class="{ 'is-on': popoverBlock.format.dateStyle === 'dash' }"
            @click="setDateFormat('dash')"
          >
            {{ t('overview.edit.dateDash') }}
          </button>
          <button
            :class="{ 'is-on': popoverBlock.format.dateStyle === 'day-only' }"
            @click="setDateFormat('day-only')"
          >
            {{ t('overview.edit.dateDayOnly') }}
          </button>
        </div>
      </template>

      <template v-if="popoverMeta.caps.includes('weekday')">
        <p class="ov-pop__title">{{ t('overview.edit.weekday') }}</p>
        <div class="ov-seg">
          <button
            :class="{ 'is-on': (popoverBlock.format.weekday ?? 'inherit') === 'inherit' }"
            @click="setWeekday('inherit')"
          >
            {{ t('overview.edit.weekdayInherit') }}
          </button>
          <button
            :class="{ 'is-on': popoverBlock.format.weekday === 'show' }"
            @click="setWeekday('show')"
          >
            {{ t('overview.edit.weekdayShow') }}
          </button>
          <button
            :class="{ 'is-on': popoverBlock.format.weekday === 'hide' }"
            @click="setWeekday('hide')"
          >
            {{ t('overview.edit.weekdayHide') }}
          </button>
        </div>
      </template>

      <template v-if="popoverMeta.caps.includes('days')">
        <p class="ov-pop__title">{{ t('overview.edit.daysStyle') }}</p>
        <div class="ov-seg">
          <button
            :class="{ 'is-on': (popoverBlock.format.daysStyle ?? 'phrase') === 'phrase' }"
            @click="setDaysStyle('phrase')"
          >
            {{ t('overview.edit.daysPhrase') }}
          </button>
          <button
            :class="{ 'is-on': popoverBlock.format.daysStyle === 'number' }"
            @click="setDaysStyle('number')"
          >
            {{ t('overview.edit.daysNumber') }}
          </button>
          <button
            :class="{ 'is-on': popoverBlock.format.daysStyle === 'bare' }"
            @click="setDaysStyle('bare')"
          >
            {{ t('overview.edit.daysBare') }}
          </button>
        </div>
      </template>
    </div>
  </div>
</template>
