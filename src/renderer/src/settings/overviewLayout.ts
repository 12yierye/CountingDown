/**
 * 总览网格的布局模型。
 *
 * 这里只做「数据」：块的坐标、尺寸、密度、格式，以及落位与压实算法。
 * 渲染与拖拽交互在 `panels/OverviewPanel.vue`，块本体在 `components/overview/`。
 *
 * 三条硬约束：
 *   1. 只存列号 / 行号，**不存像素** —— 窗口一缩放，像素坐标立刻错位。
 *   2. 布局是**界面偏好**，存 localStorage，不写进 config.json：它不需要迁移，
 *      也不该被「恢复默认设置」顺手清掉。
 *   3. 布局改动不进撤销栈。撤销栈守的是配置，混进界面偏好会让 Ctrl+Z 变得不可预期。
 */

export const OVERVIEW_COLUMNS = 12
export const OVERVIEW_ROW_HEIGHT = 76
export const OVERVIEW_GAP = 12
/**
 * 行数上限。
 *
 * 不设上限时，一个手改过的布局文件写 `h: 999` 就能把总览撑成两千像素高，
 * 页面变成一片空地。12 行 = 1056px，已经超过任何一屏，够用且有个头。
 */
export const OVERVIEW_MAX_ROWS = 12

export type OverviewBlockId =
  | 'status'
  | 'list'
  | 'quick'
  | 'stats'
  | 'upcoming'
  | 'hotkey'
  | 'onboarding'

export type OverviewDensity = 'compact' | 'detailed'
export type OverviewDateStyle = 'zh' | 'dash' | 'day-only'
export type OverviewDaysStyle = 'phrase' | 'number' | 'bare'

/**
 * 「常用开关」块可配置的条目。
 *
 * 四个开关 + 两个去处，用户只留自己常用的（例如不装开机自启的人根本用不到那条）。
 * 顺序是固定的：这是「留哪些」，不是「怎么排」—— 拖动排序会让这个浮层变成列表编辑器。
 */
export type QuickItemId = 'showWidget' | 'alwaysOnTop' | 'startAtLogin' | 'notify' | 'snap' | 'backup'

export const QUICK_ITEMS: QuickItemId[] = [
  'showWidget',
  'alwaysOnTop',
  'startAtLogin',
  'notify',
  'snap',
  'backup'
]

/** 条目的标题，快捷键块与格式浮层共用一份映射，避免两处各写一遍 key */
export const QUICK_ITEM_LABEL: Record<QuickItemId, string> = {
  showWidget: 'overview.quick.showWidget',
  alwaysOnTop: 'integration.trayAlwaysOnTop',
  startAtLogin: 'integration.trayStartup',
  notify: 'overview.quick.notify',
  snap: 'overview.quick.snap',
  backup: 'overview.quick.backup'
}

/**
 * 「当前显示」块的按钮，和快捷项同一套思路：留哪些、按固定顺序。
 *
 * toggle     显示 / 隐藏桌面卡片
 * switchItem 换一项（跳到全部倒数日）
 * appearance 调外观（跳到外观页）
 */
export type StatusActionId = 'toggle' | 'switchItem' | 'appearance'

export const STATUS_ACTIONS: StatusActionId[] = ['toggle', 'switchItem', 'appearance']

export const STATUS_ACTION_LABEL: Record<StatusActionId, string> = {
  toggle: 'overview.status.actionToggle',
  switchItem: 'overview.status.actionSwitch',
  appearance: 'overview.status.actionAppearance'
}

export interface OverviewBlockFormat {
  dateStyle?: OverviewDateStyle
  weekday?: 'inherit' | 'show' | 'hide'
  daysStyle?: OverviewDaysStyle
}

export interface OverviewBlock {
  id: OverviewBlockId
  x: number
  y: number
  w: number
  h: number
  density: OverviewDensity
  format: OverviewBlockFormat
  /** 自定义标题；留空则用 BLOCK_META 里的默认标题 */
  title?: string
  /** 仅 quick 块：要显示哪几条开关 / 去处。缺省 = 全部 */
  items?: QuickItemId[]
  /** 仅 status 块：要显示哪几颗操作按钮。缺省 = 全部 */
  actions?: StatusActionId[]
}

export interface OverviewLayout {
  version: 1
  blocks: OverviewBlock[]
}

export interface OverviewBlockMeta {
  id: OverviewBlockId
  titleKey: string
  minW: number
  minH: number
  defaultW: number
  defaultH: number
  /** 该块支持哪些格式参数；没有列出的项在齿轮里不出现 */
  caps: Array<'date' | 'weekday' | 'days' | 'items' | 'actions' | 'density'>
  /** status 是总览唯一的「显示/隐藏卡片」入口，删掉它总览就残了 */
  removable: boolean
}

export const BLOCK_META: Record<OverviewBlockId, OverviewBlockMeta> = {
  status: {
    id: 'status',
    titleKey: 'overview.block.status',
    minW: 6,
    minH: 3,
    defaultW: 12,
    defaultH: 3,
    caps: ['actions', 'density', 'date', 'days'],
    removable: false
  },
  list: {
    id: 'list',
    titleKey: 'overview.block.list',
    minW: 4,
    minH: 2,
    defaultW: 7,
    defaultH: 3,
    caps: ['density', 'date', 'weekday', 'days'],
    removable: true
  },
  quick: {
    id: 'quick',
    titleKey: 'overview.block.quick',
    minW: 4,
    minH: 2,
    defaultW: 5,
    defaultH: 3,
    caps: ['items'],
    removable: true
  },
  stats: {
    id: 'stats',
    titleKey: 'overview.block.stats',
    minW: 3,
    minH: 2,
    defaultW: 4,
    defaultH: 2,
    // 统计块只读数字 + 一个去处，日期样式与密度都不起作用，齿轮里就不摆这些空控件
    caps: [],
    removable: true
  },
  upcoming: {
    id: 'upcoming',
    titleKey: 'overview.block.upcoming',
    minW: 4,
    minH: 2,
    defaultW: 6,
    defaultH: 2,
    caps: ['density', 'date', 'days'],
    removable: true
  },
  hotkey: {
    id: 'hotkey',
    titleKey: 'overview.block.hotkey',
    minW: 3,
    minH: 2,
    defaultW: 4,
    defaultH: 2,
    caps: [],
    removable: true
  },
  onboarding: {
    id: 'onboarding',
    titleKey: 'overview.block.onboarding',
    minW: 3,
    minH: 1,
    defaultW: 4,
    defaultH: 1,
    caps: [],
    removable: true
  }
}

/** 添加块时的顺序：常用的排前面 */
export const BLOCK_ORDER: OverviewBlockId[] = [
  'status',
  'list',
  'quick',
  'stats',
  'upcoming',
  'hotkey',
  'onboarding'
]

export const STORAGE_KEY = 'cd.overview.layout'

function makeBlock(
  id: OverviewBlockId,
  x: number,
  y: number,
  overrides: Partial<OverviewBlock> = {}
): OverviewBlock {
  const meta = BLOCK_META[id]
  return {
    id,
    x,
    y,
    w: meta.defaultW,
    h: meta.defaultH,
    density: 'detailed',
    format: {},
    ...overrides
  }
}

/** 默认三块：状态卡 / 速览 / 开关。共 6 行 = 516px，默认窗口完整可见 */
export function defaultOverviewLayout(): OverviewLayout {
  return {
    version: 1,
    blocks: [
      makeBlock('status', 0, 0, { w: 12, h: 3 }),
      makeBlock('list', 0, 3, { w: 7, h: 3 }),
      makeBlock('quick', 7, 3, { w: 5, h: 3 })
    ]
  }
}

/* ------------------------------- 几何运算 ------------------------------- */

function overlaps(a: { x: number; y: number; w: number; h: number }, b: OverviewBlock): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = Math.round(Number(value))
  if (!Number.isFinite(n)) return fallback
  return Math.min(Math.max(n, min), max)
}

/**
 * 打包一整组块：按「先上后左」排序，逐个先下推到不重叠，再往上压到不能再压。
 *
 * 为什么要「先下推」：只上浮的话，两块重叠时会停在重叠状态 —— 导入一个坐标
 * 重叠的文件（或手改过的 localStorage）就叠成一团。这个函数是唯一的布局收敛点：
 * 新增、删除、拖拽、缩放、导入全都走它。
 *
 * `firstId` 指定「钉住」的块：它保持在给定坐标不动，其余块绕开它排。
 * 拖拽落位必须钉住被拖的那一块，否则「往下拖」会被压实立刻推回原位。
 */
export function packBlocks(blocks: OverviewBlock[], firstId?: OverviewBlockId): OverviewBlock[] {
  const sorted = [...blocks].sort((a, b) => a.y - b.y || a.x - b.x)
  if (firstId) {
    const index = sorted.findIndex((block) => block.id === firstId)
    if (index > 0) sorted.unshift(...sorted.splice(index, 1))
  }

  const pinnedId = firstId && sorted[0]?.id === firstId ? firstId : undefined

  const placed: OverviewBlock[] = []
  for (const block of sorted) {
    // 被钉住的块必须原样落位：它一旦参与压实，就会被一路推到顶部 ——
    // 表现为「拖到哪都跳回最上面」。它也不参与下推，其余块绕着它排。
    if (block.id === pinnedId) {
      placed.push({ ...block })
      continue
    }

    let next = { ...block }

    let guard = 0
    while (placed.some((other) => overlaps(next, other)) && guard < 500) {
      next = { ...next, y: next.y + 1 }
      guard += 1
    }

    while (next.y > 0) {
      const probe = { ...next, y: next.y - 1 }
      if (placed.some((other) => overlaps(probe, other))) break
      next = probe
    }

    placed.push(next)
  }

  return placed.sort((a, b) => a.y - b.y || a.x - b.x)
}

/** 上浮压实：删块 / 缩块之后不留空洞 */
export function compactBlocks(blocks: OverviewBlock[]): OverviewBlock[] {
  return packBlocks(blocks)
}

/**
 * 落位：把一块钉在目标位置，其余块围绕它重排。
 */
function placeBlock(
  blocks: OverviewBlock[],
  id: OverviewBlockId,
  target: { x: number; y: number; w: number; h: number }
): OverviewBlock[] {
  const moving = blocks.find((block) => block.id === id)
  if (!moving) return blocks

  const pinned: OverviewBlock = {
    ...moving,
    x: Math.max(0, Math.min(target.x, OVERVIEW_COLUMNS - target.w)),
    y: Math.max(0, target.y),
    w: target.w,
    h: target.h
  }

  return packBlocks(
    blocks.map((block) => (block.id === id ? pinned : block)),
    id
  )
}

export function moveBlock(
  layout: OverviewLayout,
  id: OverviewBlockId,
  x: number,
  y: number
): OverviewLayout {
  const block = layout.blocks.find((item) => item.id === id)
  if (!block) return layout
  return { ...layout, blocks: placeBlock(layout.blocks, id, { x, y, w: block.w, h: block.h }) }
}

export function resizeBlock(
  layout: OverviewLayout,
  id: OverviewBlockId,
  w: number,
  h: number
): OverviewLayout {
  const block = layout.blocks.find((item) => item.id === id)
  if (!block) return layout
  const meta = BLOCK_META[id]
  const nextW = clampInt(w, meta.minW, OVERVIEW_COLUMNS, block.w)
  const nextH = clampInt(h, meta.minH, OVERVIEW_MAX_ROWS, block.h)
  return { ...layout, blocks: placeBlock(layout.blocks, id, { x: block.x, y: block.y, w: nextW, h: nextH }) }
}

export function removeBlock(layout: OverviewLayout, id: OverviewBlockId): OverviewLayout {
  if (!BLOCK_META[id].removable) return layout
  return {
    ...layout,
    blocks: compactBlocks(layout.blocks.filter((block) => block.id !== id))
  }
}

/** 追加到末尾空位（所有已有块的最下沿） */
export function addBlock(layout: OverviewLayout, id: OverviewBlockId): OverviewLayout {
  if (layout.blocks.some((block) => block.id === id)) return layout
  const meta = BLOCK_META[id]
  const bottom = layout.blocks.reduce((max, block) => Math.max(max, block.y + block.h), 0)
  return {
    ...layout,
    blocks: compactBlocks([
      ...layout.blocks,
      makeBlock(id, 0, bottom, { w: meta.defaultW, h: meta.defaultH })
    ])
  }
}

export function updateBlock(
  layout: OverviewLayout,
  id: OverviewBlockId,
  patch: Partial<Pick<OverviewBlock, 'density' | 'format' | 'title' | 'items' | 'actions'>>
): OverviewLayout {
  return {
    ...layout,
    blocks: layout.blocks.map((block) => (block.id === id ? { ...block, ...patch } : block))
  }
}

export function resetOverviewLayout(): OverviewLayout {
  return defaultOverviewLayout()
}

/* ------------------------------- 校验与存储 ------------------------------- */

const IDS = BLOCK_ORDER

/**
 * 把任意来源（localStorage / 用户导入的文件）的东西收成一份合法布局。
 * 未知 id 丢弃、重复 id 只留第一个、坐标与尺寸按最小尺寸和列宽钳制，
 * 最后压实一遍 —— 否则导入一个手改过的文件就能把网格撑坏。
 */
export function sanitizeLayout(input: unknown): OverviewLayout {
  const source = input as Partial<OverviewLayout> | null
  const rawBlocks = Array.isArray(source?.blocks) ? source!.blocks : []
  const seen = new Set<OverviewBlockId>()
  const blocks: OverviewBlock[] = []

  for (const raw of rawBlocks) {
    const entry = raw as Partial<OverviewBlock> | null
    const id = entry?.id as OverviewBlockId | undefined
    if (!id || !IDS.includes(id) || seen.has(id)) continue
    seen.add(id)
    const meta = BLOCK_META[id]
    const w = clampInt(entry?.w, meta.minW, OVERVIEW_COLUMNS, meta.defaultW)
    const block: OverviewBlock = {
      id,
      x: clampInt(entry?.x, 0, OVERVIEW_COLUMNS - w, 0),
      y: clampInt(entry?.y, 0, 200, 0),
      w,
      h: clampInt(entry?.h, meta.minH, OVERVIEW_MAX_ROWS, meta.defaultH),
      density: entry?.density === 'compact' ? 'compact' : 'detailed',
      format: sanitizeFormat(entry?.format)
    }
    const title = sanitizeTitle(entry?.title)
    if (title) block.title = title
    const items = sanitizeItems(entry?.items)
    if (items) block.items = items
    const actions = sanitizeActions(entry?.actions)
    if (actions) block.actions = actions
    blocks.push(block)
  }

  // 状态卡不可移除：文件里没有就补一块，否则总览失去显示/隐藏入口
  if (!seen.has('status')) {
    blocks.unshift(makeBlock('status', 0, 0, { w: 12, h: 3 }))
  }
  return { version: 1, blocks: compactBlocks(blocks) }
}

/** 标题：去空白、限长；空串视为「用默认标题」而不是留一个空壳标题 */
export const OVERVIEW_TITLE_MAX = 24

function sanitizeTitle(input: unknown): string | undefined {
  if (typeof input !== 'string') return undefined
  const text = input.trim().replace(/\s+/g, ' ').slice(0, OVERVIEW_TITLE_MAX)
  return text || undefined
}

/**
 * 显示项：只保留已知条目、去重、按固定顺序排。
 * 返回 undefined 表示「没配过 = 全显示」；配成空数组时也回退成全部 ——
 * 一个什么都不显示的空壳块没有存在意义，导入坏文件也不该造出这种块。
 */
function sanitizeItems(input: unknown): QuickItemId[] | undefined {
  if (!Array.isArray(input)) return undefined
  const picked = QUICK_ITEMS.filter((id) => input.indexOf(id) >= 0)
  return picked.length ? picked : undefined
}

/** 状态卡按钮：同 items 规则 —— 只留已知 id、按固定顺序、空数组回退成全部 */
function sanitizeActions(input: unknown): StatusActionId[] | undefined {
  if (!Array.isArray(input)) return undefined
  const picked = STATUS_ACTIONS.filter((id) => input.indexOf(id) >= 0)
  return picked.length ? picked : undefined
}

function sanitizeFormat(input: unknown): OverviewBlockFormat {
  const source = input as OverviewBlockFormat | null
  const out: OverviewBlockFormat = {}
  if (source?.dateStyle === 'zh' || source?.dateStyle === 'dash' || source?.dateStyle === 'day-only') {
    out.dateStyle = source.dateStyle
  }
  if (source?.weekday === 'inherit' || source?.weekday === 'show' || source?.weekday === 'hide') {
    out.weekday = source.weekday
  }
  if (
    source?.daysStyle === 'phrase' ||
    source?.daysStyle === 'number' ||
    source?.daysStyle === 'bare'
  ) {
    out.daysStyle = source.daysStyle
  }
  return out
}

export function loadOverviewLayout(): OverviewLayout {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return defaultOverviewLayout()
    return sanitizeLayout(JSON.parse(raw))
  } catch {
    // 坏了就当没存过：总览必须能打开
    return defaultOverviewLayout()
  }
}

export function saveOverviewLayout(layout: OverviewLayout): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(layout))
  } catch {
    /* 隐私模式写不进去，不影响使用 */
  }
}

/** 导出用的外壳：和配置备份一样带上 app / version / exportedAt */
export function serializeLayout(layout: OverviewLayout, appVersion: string): string {
  return JSON.stringify(
    {
      app: 'countingdown',
      kind: 'overview-layout',
      version: appVersion,
      exportedAt: new Date().toISOString(),
      layout
    },
    null,
    2
  )
}

/** 导入：兼容「带外壳」与「直接就是 layout」两种写法 */
export function parseLayoutJson(json: string): OverviewLayout {
  const parsed: unknown = JSON.parse(json)
  const candidate =
    parsed && typeof parsed === 'object' && 'layout' in parsed
      ? (parsed as { layout: unknown }).layout
      : parsed
  return sanitizeLayout(candidate)
}
