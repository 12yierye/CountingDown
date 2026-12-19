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
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { ElMessage, ElMessageBox } from 'element-plus'
import type { AppConfig } from '@shared/types'
import {
  BLOCK_META,
  BLOCK_ORDER,
  OVERVIEW_COLUMNS,
  OVERVIEW_GAP,
  OVERVIEW_MAX_ROWS,
  OVERVIEW_ROW_HEIGHT,
  OVERVIEW_TITLE_MAX,
  QUICK_ITEMS,
  QUICK_ITEM_LABEL,
  STATUS_ACTIONS,
  STATUS_ACTION_LABEL,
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
  OverviewLayout,
  QuickItemId,
  StatusActionId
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
  // 浮层是 fixed：窗口缩放、内容区滚动后齿轮会移动，浮层必须跟着重摆
  window.addEventListener('resize', repositionPopover)
  window.addEventListener('scroll', repositionPopover, true)
})

onBeforeUnmount(() => {
  observer?.disconnect()
  observer = null
  window.removeEventListener('pointerdown', onGlobalPointerDown, true)
  window.removeEventListener('keydown', onGlobalKeydown, true)
  window.removeEventListener('resize', repositionPopover)
  window.removeEventListener('scroll', repositionPopover, true)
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
 * 编辑态只做「轻微内缩」，不挪网格。
 *
 * 之前为了让「块四周都能看到线」，编辑态把每块内缩 3px、外面又加 6px 留白，
 * 还把列宽/行宽一起按留白重算 —— 一进编辑整页重排、所有块同时缩一圈，用户描述为
 * 「突然缩小，很不适」。现在：
 *   - 网格盒子、列宽、行高、`gridHeight` 全部与视图态同一套（不重排、页高不变）；
 *   - 只把每块在编辑态向四边各内缩 `EDIT_INSET = 2px`（`boxOf()` 一处扣掉），
 *     留一点「进入编辑态」的视觉提示，同时让块边与缝线分开；
 *   - 缝宽因此从 12 变 16，线仍落在原 12px 缝的中线上，离两侧块各 8px。
 */
const EDIT_INSET = 2
const inset = computed(() => (editing.value ? EDIT_INSET : 0))

const colWidth = computed(() =>
  gridWidth.value > 0
    ? (gridWidth.value - OVERVIEW_GAP * (OVERVIEW_COLUMNS - 1)) / OVERVIEW_COLUMNS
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
  const shrink = inset.value
  const left = block.x * stepX.value + shrink
  const top = block.y * stepY.value + shrink
  /**
   * 贴着最右一列的块用「网格右边界减去左偏移与内缩」当宽度。
   * 列宽是除出来的小数，累加之后右边缘会比网格宽出零点几像素。
   */
  const width =
    block.x + block.w >= OVERVIEW_COLUMNS && gridWidth.value > 0
      ? Math.max(0, gridWidth.value - left - shrink)
      : px(block.w) - shrink * 2
  return { left, top, width, height: rowPx(block.h) - shrink * 2 }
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

/** 预测框：画的是「松手后块会占的位置」，与块同一套算式 */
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

/**
 * 用到的行数。
 *
 * 编辑态**不再额外多留一行**：多一行就是 88px，页面内容总高随之变化，
 * 原本刚好没有滚动条的窗口会凭空冒出一条，退出编辑态又消失 —— 整页跟着跳。
 * 落点行只在**拖动时**长出来（把预测框算进来），松手前就能看见目标格，
 * 静态观感与视图态等高。
 */
const rowCount = computed(() => {
  const bottom = layout.value.blocks.reduce((max, block) => Math.max(max, block.y + block.h), 0)
  const target = preview.value ? preview.value.y + preview.value.h : 0
  return Math.max(bottom, target)
})

/** 网格高度：行数 × 行距（最后一行不带缝） */
const gridHeight = computed(() => rowCount.value * stepY.value - OVERVIEW_GAP)

/**
 * 网格线 = 各块之间真实存在的缝，**连成完整的分区线**。
 *
 * 为什么不是「每列/每行边界各一条」：块可以跨行跨列（状态卡横跨 12 列），
 * 规则网格的线会从块中间穿过去，被块遮住后只剩零星线头，反而显得杂乱。
 * 也不按「每对相邻块单独画一段」：那样每条线两端各缩 4px，T 形交点周围全是断口，
 * 看起来断断续续。
 *
 * 这里按「缝的走向」合并：
 *   - 竖向缝：列边界 k 上逐行看左右是否都有块贴着它，连续的行合并成一段，
 *     上下两端延伸到相邻横向缝的中线（贴着网格外缘时直接拉到网格边）；
 *   - 横向缝同理，逐列看上下是否都有块贴着它。
 * 默认布局因此是「一条通栏横线 + 一条从交点垂到网格底的竖线」，没有断口。
 */
interface SeamLine {
  x1: number
  y1: number
  x2: number
  y2: number
}

const seamLines = computed<SeamLine[]>(() => {
  if (!editing.value || gridWidth.value <= 0) return []
  const blocks = layout.value.blocks
  const rows = rowCount.value
  const cols = OVERVIEW_COLUMNS
  const out: SeamLine[] = []

  const covers = (b: OverviewBlock, c: number, r: number): boolean =>
    c >= b.x && c < b.x + b.w && r >= b.y && r < b.y + b.h

  /** 缝中线：两条轴上的缝中线都落在原 12px 缝的正中，与块的内缩无关 */
  const seamX = (k: number): number => k * stepX.value - OVERVIEW_GAP / 2
  const seamY = (r: number): number => r * stepY.value - OVERVIEW_GAP / 2

  // 竖向缝：列边界 k（1..cols-1）
  for (let k = 1; k < cols; k += 1) {
    let runStart = -1
    for (let r = 0; r <= rows; r += 1) {
      const open =
        r < rows &&
        blocks.some((b) => b.x + b.w === k && covers(b, k - 1, r)) &&
        blocks.some((b) => b.x === k && covers(b, k, r))
      if (open && runStart < 0) runStart = r
      if (!open && runStart >= 0) {
        const runEnd = r - 1
        const x = seamX(k)
        const y1 = runStart === 0 ? 0 : seamY(runStart)
        const y2 = runEnd >= rows - 1 ? gridHeight.value : seamY(runEnd + 1)
        out.push({ x1: x, y1, x2: x, y2 })
        runStart = -1
      }
    }
  }

  // 横向缝：行边界 r（1..rows-1）
  for (let r = 1; r < rows; r += 1) {
    let runStart = -1
    for (let c = 0; c <= cols; c += 1) {
      const open =
        c < cols &&
        blocks.some((b) => b.y + b.h === r && covers(b, c, r - 1)) &&
        blocks.some((b) => b.y === r && covers(b, c, r))
      if (open && runStart < 0) runStart = c
      if (!open && runStart >= 0) {
        const runEnd = c - 1
        const y = seamY(r)
        const x1 = runStart === 0 ? 0 : seamX(runStart)
        const x2 = runEnd >= cols - 1 ? gridWidth.value : seamX(runEnd + 1)
        out.push({ x1, y1: y, x2, y2: y })
        runStart = -1
      }
    }
  }

  return out
})

/* -------------------------------- 拖拽 -------------------------------- */

interface DragState {
  id: OverviewBlockId
  mode: 'move' | 'resize'
  startX: number
  startY: number
  origin: { x: number; y: number; w: number; h: number }
  originPx: { left: number; top: number; width: number; height: number }
  /**
   * 指针动过 3px 没有。
   *
   * 编辑态整张卡都是拖动面，点一下卡片也算 pointerdown —— 不设阈值的话，
   * 一次单纯的点选会走完「落位 + 重排」，被钉住的块重新压实，整页跳一下。
   */
  moved: boolean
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
  // 起点就用块当前的真实方框（含编辑态内缩），拖起来不会先跳一下
  const originPx = boxOf(block)
  drag.value = {
    id: block.id,
    mode,
    startX: event.clientX,
    startY: event.clientY,
    origin: { x: block.x, y: block.y, w: block.w, h: block.h },
    originPx,
    moved: false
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

  // 阈值之前什么都不做：一次点击不该被当成「拖到原处后松手」
  if (!state.moved) {
    if (Math.abs(dx) < 3 && Math.abs(dy) < 3) return
    state.moved = true
  }

  const meta = BLOCK_META[state.id]

  if (state.mode === 'move') {
    // 块跟手：像素级跟随指针，但不允许拖出容器上边界（留白也要保留）
    float.value = {
      ...state.originPx,
      left: state.originPx.left + dx,
      top: Math.max(inset.value, state.originPx.top + dy)
    }
    // 预测框吸附到格
    const dcol = Math.round(dx / stepX.value)
    const drow = Math.round(dy / stepY.value)
    const x = Math.min(Math.max(state.origin.x + dcol, 0), OVERVIEW_COLUMNS - state.origin.w)
    /**
     * 行号必须封顶到 OVERVIEW_MAX_ROWS：预测框决定网格高度（落点行跟着长），
     * 不封顶就能一边拖一边把页面拖成几千像素，滚动条跟着冒出来。
     */
    const y = Math.min(
      Math.max(state.origin.y + drow, 0),
      Math.max(0, OVERVIEW_MAX_ROWS - state.origin.h)
    )
    preview.value = { id: state.id, x, y, w: state.origin.w, h: state.origin.h }
    return
  }

  // 缩放：宽高跟手，最小尺寸与右边界都按块的真实方框算（含内缩）
  const shrink = inset.value
  const minWidth = px(meta.minW) - shrink * 2
  const minHeight = rowPx(meta.minH) - shrink * 2
  const maxWidth = gridWidth.value - state.originPx.left - shrink
  const width = Math.min(Math.max(state.originPx.width + dx, minWidth), maxWidth)
  const height = Math.max(state.originPx.height + dy, minHeight)
  float.value = { ...state.originPx, width, height }

  // 预测框吸附到整格：方框宽度加回内缩与缝宽后按步距取整
  const cols = Math.min(
    Math.max(Math.round((width + shrink * 2 + OVERVIEW_GAP) / stepX.value), meta.minW),
    OVERVIEW_COLUMNS - state.origin.x
  )
  const rows = Math.min(
    Math.max(Math.round((height + shrink * 2 + OVERVIEW_GAP) / stepY.value), meta.minH),
    OVERVIEW_MAX_ROWS
  )
  preview.value = { id: state.id, x: state.origin.x, y: state.origin.y, w: cols, h: rows }
}

function endDrag(): void {
  const state = drag.value
  const view = preview.value
  detachDragListeners()
  drag.value = null
  float.value = null
  preview.value = null
  // 没动过 = 只是一次点击：不落位、不重排，避免「点一下就整页跳」
  if (!state || !view || !state.moved) return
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
  // 菜单只属于编辑态，退出时一起收掉，否则再进编辑它会自己冒出来
  addOpen.value = false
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
  /** 可用高度上限：两侧都放不下时按它截断并允许滚动 */
  maxHeight: number
  /** 量完真实尺寸并定位好之前先隐藏，避免第一帧出现在错误位置 */
  placed: boolean
}>({ open: false, id: null, top: 0, left: 0, maxHeight: 0, placed: false })

const popoverBlock = computed(() =>
  popover.id ? layout.value.blocks.find((block) => block.id === popover.id) ?? null : null
)

const popoverMeta = computed(() => (popover.id ? BLOCK_META[popover.id] : null))

/** 齿轮按钮：定位的锚点。窗口缩放 / 列表滚动时要按它的新位置重新摆 */
let popoverAnchor: HTMLElement | null = null
const formatRef = ref<HTMLElement | null>(null)

/** 浮层与锚点的间距、与窗口边缘的最小距离 */
const POP_GAP = 6
const VIEW_EDGE = 8

function openPopover(id: OverviewBlockId, anchor: HTMLElement): void {
  popoverAnchor = anchor
  popover.id = id
  popover.open = true
  popover.maxHeight = 0
  popover.placed = false
  // 先按「向下展开」给一个临时位置（此时不可见），渲染出真实尺寸后立刻摆正
  const rect = anchor.getBoundingClientRect()
  popover.top = Math.round(rect.bottom + POP_GAP)
  popover.left = Math.round(rect.left)
  void nextTick(() => placePopover())
}

/**
 * 按窗口剩余空间摆放格式浮层。
 *
 * 优先向下展开；下方放不下且上方更宽裕时翻到上方；两侧都放不下就选空间大的一侧，
 * 用 maxHeight 截断、内部滚动。横向以齿轮为中心，撞到左右边界就贴边。
 */
function placePopover(): void {
  if (!popover.open) return
  const el = formatRef.value
  const anchor = popoverAnchor
  if (!el || !anchor || !anchor.isConnected) return

  const a = anchor.getBoundingClientRect()
  const vw = window.innerWidth
  const vh = window.innerHeight

  // 横向
  const width = el.offsetWidth || 300
  const maxLeft = Math.max(VIEW_EDGE, vw - width - VIEW_EDGE)
  const centered = a.left + a.width / 2 - width / 2
  popover.left = Math.round(Math.min(Math.max(VIEW_EDGE, centered), maxLeft))

  // 纵向：scrollHeight 是内容自然高度（不受当前 maxHeight 影响）
  const natural = el.scrollHeight || 0
  const below = vh - a.bottom - POP_GAP - VIEW_EDGE
  const above = a.top - POP_GAP - VIEW_EDGE

  let top: number
  let maxHeight: number
  if (natural <= below) {
    // 下方放得下：向下展开
    top = a.bottom + POP_GAP
    maxHeight = Math.max(0, below)
  } else if (natural <= above) {
    // 下方放不下、上方放得下：翻到上方，底边贴着锚点
    top = a.top - POP_GAP - natural
    maxHeight = Math.max(0, above)
  } else if (below >= above) {
    // 两边都放不下：用下方，限高 + 滚动
    top = a.bottom + POP_GAP
    maxHeight = Math.max(120, below)
  } else {
    // 上方更宽裕：贴着上方放，限高 + 滚动
    maxHeight = Math.max(120, above)
    top = Math.max(VIEW_EDGE, a.top - POP_GAP - maxHeight)
  }

  popover.top = Math.round(top)
  popover.maxHeight = Math.round(maxHeight)
  popover.placed = true
}

const popoverStyle = computed<Record<string, string>>(() => {
  const style: Record<string, string> = {
    top: `${popover.top}px`,
    left: `${popover.left}px`,
    visibility: popover.placed ? 'visible' : 'hidden'
  }
  if (popover.maxHeight > 0) style.maxHeight = `${popover.maxHeight}px`
  return style
})

/** 窗口缩放或页面滚动时，齿轮的位置变了，浮层要跟着重新摆（否则会悬在原处） */
function repositionPopover(): void {
  if (popover.open) placePopover()
}

function closePopover(): void {
  popover.open = false
  popover.id = null
  popover.placed = false
  popoverAnchor = null
}

function onGlobalPointerDown(event: PointerEvent): void {
  const target = event.target as HTMLElement | null
  // 点别处就把「添加块」菜单收起来；触发按钮自己除外，否则它会被先关再 toggle 开
  if (addOpen.value && !target?.closest('.ov-add-wrap')) addOpen.value = false
  if (!popover.open) return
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

/** 浮层里当前勾选的显示项；`items` 没配过就是全部 */
const shownItems = computed<QuickItemId[]>(() => popoverBlock.value?.items ?? QUICK_ITEMS)

/** 只剩最后一条时禁用它的复选框：勾掉就成空壳块了 */
function isOnlyItem(id: QuickItemId): boolean {
  return shownItems.value.length === 1 && shownItems.value[0] === id
}

/** 浮层里当前勾选的状态卡按钮；`actions` 没配过就是三颗全显示 */
const shownActions = computed<StatusActionId[]>(() => popoverBlock.value?.actions ?? STATUS_ACTIONS)

/** 至少留一颗：全勾掉会让状态卡只剩读数，没有可点的地方 */
function isOnlyAction(id: StatusActionId): boolean {
  return shownActions.value.length === 1 && shownActions.value[0] === id
}

function toggleAction(id: StatusActionId): void {
  if (!popover.id || !popoverBlock.value) return
  const current = popoverBlock.value.actions ?? STATUS_ACTIONS
  const next = current.indexOf(id) >= 0 ? current.filter((item) => item !== id) : [...current, id]
  if (!next.length) return
  layout.value = updateBlock(layout.value, popover.id, {
    actions: STATUS_ACTIONS.filter((item) => next.indexOf(item) >= 0)
  })
}

/** 标题：留空写回 undefined，而不是一个空字符串 —— 空标题会让块头整片塌掉 */
function setTitle(value: string): void {
  if (!popover.id) return
  const text = value.replace(/\s+/g, ' ').trim().slice(0, OVERVIEW_TITLE_MAX)
  layout.value = updateBlock(layout.value, popover.id, { title: text || undefined })
}

/** 显示项：至少留一条，全勾掉会让这块变成空壳 */
function toggleItem(id: QuickItemId): void {
  if (!popover.id || !popoverBlock.value) return
  const current = popoverBlock.value.items ?? QUICK_ITEMS
  const next = current.indexOf(id) >= 0 ? current.filter((item) => item !== id) : [...current, id]
  if (!next.length) return
  layout.value = updateBlock(layout.value, popover.id, {
    items: QUICK_ITEMS.filter((item) => next.indexOf(item) >= 0)
  })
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
        <!--
          「添加块」的菜单挂在按钮自己身上。
          它以前写在内容区里（`.ov` 的 `right:0; top:34px`），而触发它的按钮在顶栏 ——
          两个坐标系不一致，菜单就落在网格右上方，和按钮脱开一截。
        -->
        <span class="ov-add-wrap">
          <el-button
            size="small"
            plain
            :disabled="!missingBlocks.length"
            @click="addOpen = !addOpen"
          >
            {{ t('overview.edit.add') }}
          </el-button>
          <div v-if="addOpen" class="ov-pop ov-add">
            <p class="ov-pop__title">{{ t('overview.edit.addTitle') }}</p>
            <button
              v-for="id in missingBlocks"
              :key="id"
              class="ov-pop__row"
              @click="appendBlock(id)"
            >
              {{ t(BLOCK_META[id].titleKey) }}
            </button>
            <p v-if="!missingBlocks.length" class="ov-empty">{{ t('overview.edit.addEmpty') }}</p>
          </div>
        </span>
        <el-button size="small" plain @click="restoreDefault">
          {{ t('overview.edit.reset') }}
        </el-button>
        <el-button size="small" type="primary" @click="toggleEditing">
          {{ t('overview.edit.done') }}
        </el-button>
      </template>
      <!-- 提示语不再占一行：编辑态一进一出多 26px，滚动条就会跟着闪。改成按钮的 tooltip -->
      <el-tooltip v-else :content="t('overview.edit.tip')" placement="bottom" :show-after="240">
        <el-button size="small" plain @click="toggleEditing">
          {{ t('overview.edit.enter') }}
        </el-button>
      </el-tooltip>
    </Teleport>

    <div
      ref="gridRef"
      class="ov-grid"
      :class="{ 'is-editing': editing }"
      :style="{
        height: `${gridHeight}px`,
        '--ov-col': `${colWidth}px`,
        '--ov-gap': `${OVERVIEW_GAP}px`,
        '--ov-step-x': `${stepX}px`,
        '--ov-step-y': `${stepY}px`,
        '--ov-row': `${OVERVIEW_ROW_HEIGHT}px`
      }"
    >
      <!--
        编辑态底板（凹槽）。用绝对定位向外溢 8px，**不参与高度计算** ——
        底板一进文档流就会把页面撑高，进出编辑态时滚动条就会闪。
        块铺满整格，底板只作为网格外一圈 8px 的凹槽露出。
      -->
      <div v-if="editing" class="ov-board" aria-hidden="true"></div>

      <!--
        网格线由 SVG 画，沿块与块之间真实缝隙连成完整分区线（共线合并、交点接通）。
        按「每格边界一条」会有几十根，且被跨列的块截成零星线头；
        不用 CSS 背景平铺，是因为百分比平铺按小数像素重复，会累积成 77 / 78 交替。
      -->
      <svg
        v-if="editing"
        class="ov-lines"
        :width="gridWidth"
        :height="gridHeight"
        aria-hidden="true"
      >
        <line
          v-for="(line, index) in seamLines"
          :key="`seam${index}`"
          :x1="line.x1"
          :y1="line.y1"
          :x2="line.x2"
          :y2="line.y2"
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

    <!-- 块格式 -->
    <div
      v-if="popover.open && popoverBlock && popoverMeta"
      :key="popover.id ?? 'none'"
      ref="formatRef"
      class="ov-pop ov-format"
      :style="popoverStyle"
    >
      <p class="ov-pop__title">{{ t('overview.edit.title') }}</p>
      <el-input
        class="ov-pop__field"
        size="small"
        :model-value="popoverBlock.title ?? ''"
        :maxlength="OVERVIEW_TITLE_MAX"
        :placeholder="t(BLOCK_META[popoverBlock.id].titleKey)"
        @update:model-value="(value: string) => setTitle(value)"
      />

      <template v-if="popoverMeta.caps.includes('actions')">
        <p class="ov-pop__title">{{ t('overview.edit.actions') }}</p>
        <div class="ov-checks">
          <el-checkbox
            v-for="action in STATUS_ACTIONS"
            :key="action"
            :model-value="shownActions.includes(action)"
            :disabled="isOnlyAction(action)"
            @update:model-value="toggleAction(action)"
          >
            {{ t(STATUS_ACTION_LABEL[action]) }}
          </el-checkbox>
        </div>
      </template>

      <template v-if="popoverMeta.caps.includes('density')">
        <p class="ov-pop__title">{{ t('overview.edit.density') }}</p>
        <div class="ov-seg">
          <button
            :class="{ 'is-on': popoverBlock.density === 'compact' }"
            @click="setDensity('compact')"
          >
            {{ t('overview.edit.densityCompact') }}
          </button>
          <button
            :class="{ 'is-on': popoverBlock.density === 'detailed' }"
            @click="setDensity('detailed')"
          >
            {{ t('overview.edit.densityDetailed') }}
          </button>
        </div>
      </template>

      <template v-if="popoverMeta.caps.includes('items')">
        <p class="ov-pop__title">{{ t('overview.edit.items') }}</p>
        <!-- 文字走 el-checkbox 自己的标签槽：外面再包一层 <label> 就是嵌套标签，
             一次点击会被浏览器转发两遍，勾选状态来回跳 -->
        <div class="ov-checks">
          <el-checkbox
            v-for="item in QUICK_ITEMS"
            :key="item"
            :model-value="shownItems.includes(item)"
            :disabled="isOnlyItem(item)"
            @update:model-value="toggleItem(item)"
          >
            {{ t(QUICK_ITEM_LABEL[item]) }}
          </el-checkbox>
        </div>
      </template>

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
