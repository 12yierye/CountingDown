<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { ElMessage, ElMessageBox } from 'element-plus'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import en from 'element-plus/es/locale/lang/en'
import type { AppConfig, Corner, CountdownItem, CustomPreset } from '@shared/types'
import { BUILTIN_TEXT, THEME_PRESETS, createCountdownItem, createDefaultConfig, findActiveItem } from '@shared/defaults'
import {
  config,
  loadConfig,
  patchConfig,
  replaceConfig,
  resetConfig,
  toPlain
} from '@/composables/useConfig'
import PresetGallery from '@/components/PresetGallery.vue'
import type { PresetSaveMode } from '@/components/PresetGallery.vue'
import CountdownList from '@/list/CountdownList.vue'
import OverviewPanel from '@/settings/panels/OverviewPanel.vue'
import appIconUrl from '../../../../resources/icon.png'
import TargetPanel from '@/settings/panels/TargetPanel.vue'
import AppearancePanel from '@/settings/panels/AppearancePanel.vue'
import LayoutPanel from '@/settings/panels/LayoutPanel.vue'
import IntegrationPanel from '@/settings/panels/IntegrationPanel.vue'
import BackupPanel from '@/settings/panels/BackupPanel.vue'
import AboutPanel from '@/settings/panels/AboutPanel.vue'

void loadConfig()

const { t, locale } = useI18n()

const elLocale = computed(() => (config.value.runtime.language === 'en-US' ? en : zhCn))

/**
 * 同一个窗口两套身份。
 *
 * 从前这个窗口只有「设置」一种身份：标题写死「倒数日 · 设置」，导航里却装着
 * 「倒数日列表」这种核心业务页面。用户于是反应不过来「整个窗口就是一个设置」——
 * 想找设置时看到的是倒数日，想管倒数日时窗口写着「设置」。
 *
 * 现在分成两种模式：`main` 是主界面（总览 / 全部倒数日），`settings` 才是设置。
 * 两者共用一个窗口、一个渲染进程，切换只换侧栏与标题 —— 预览草稿的生命周期
 * （预览在桌面卡片上，窗口隐藏才丢弃）一个字都不用改。
 */
type Mode = 'main' | 'settings'

type SectionId =
  | 'overview'
  | 'list'
  | 'target'
  | 'appearance'
  | 'behavior'
  | 'integration'
  | 'preset'
  | 'backup'
  | 'about'

const mode = ref<Mode>('main')
const section = ref<SectionId>('overview')

/** 齿轮重复进入设置时回到上次停留的设置页 */
const lastSettingsSection = ref<SectionId>('appearance')

/** 列表页是否正打开着编辑子页：切走会丢掉草稿，必须先问 */
const listEditing = ref(false)

/**
 * 实时预览不画在设置窗口里 —— 真正在预览的就是桌面那张卡片本身。
 *
 *   外观页：卡片切成固定样例（元旦 + 内置文案），判断颜色字号时不被自己的文案干扰；
 *   文案与显示页：同样用元旦当标题，但文案留空跟随全局，正好实时反映正在改的内容；
 *   其余页面不覆盖，桌面卡片保持用户自己那一项。
 */
function buildPreviewItem(): CountdownItem | null {
  if (section.value !== 'appearance' && section.value !== 'target') return null
  const active = findActiveItem(config.value)
  // main/preview.ts 只把草稿套给「当前显示项」，没有可显示的项就无从预览
  if (!active) return null
  const empty = createCountdownItem()
  return {
    ...empty,
    id: active.id,
    name: t('sample.title'),
    target: { mode: 'annual', date: '', month: 1, day: 1 },
    text:
      section.value === 'target'
        ? empty.text
        : {
            ...empty.text,
            hint: BUILTIN_TEXT.hint,
            futureText: BUILTIN_TEXT.futureText,
            todayText: BUILTIN_TEXT.todayText,
            pastText: BUILTIN_TEXT.pastText
          }
  }
}

/**
 * 只在「换了页面 / 换了显示项 / 换了语言」时重推一次。
 * 不要 watch 整个 config：拖一次滑条会 patch 十几次，每次都发一条 IPC 属于浪费，
 * 而配置本身的变化桌面卡片本来就会跟着重渲染。
 */
function syncPreview(): void {
  const item = buildPreviewItem()
  void window.cd.setPreviewItem(item ? toPlain(item) : null)
}

watch(
  [() => section.value, () => config.value.activeId, () => locale.value],
  syncPreview,
  { immediate: true }
)

/*
 * 设置窗口隐藏时主进程会丢掉覆盖层（避免桌面卡片停在未保存的草稿上），
 * 重新显示时它会发一条 preview:sync —— 这里补发一次，否则回到外观页看不到预览。
 * 编辑页也订阅同一个事件并在之后补发自己的草稿，所以列表页不会被打断。
 */
const unsubscribePreviewSync = window.cd.onPreviewSync(() => syncPreview())

onBeforeUnmount(() => {
  unsubscribePreviewSync()
  void window.cd.setPreviewItem(null)
})

interface NavItem {
  id: SectionId
  icon: string
  label: string
  /** 搜索用的同义词，覆盖中文口语与英文关键词 */
  keywords: string
}

interface NavGroup {
  id: string
  label: string
  items: NavItem[]
}

/**
 * 主界面只有两项，不再分组。
 *
 * 「总览」是落地页，回答「现在是什么状态、接下来什么到期」；
 * 「全部倒数日」才是原来的列表页 —— 名字改掉是因为它和「总览」并排时，
 * 「倒数日列表」读起来像另一个设置项。
 */
const mainNav = computed<NavItem[]>(() => [
  {
    id: 'overview',
    icon: 'Odometer',
    label: t('nav.overview'),
    keywords: '总览 概览 首页 状态 dashboard overview home status'
  },
  {
    id: 'list',
    icon: 'List',
    label: t('nav.list'),
    keywords: '列表 倒数日 新建 删除 复制 启用 list countdown new delete copy'
  }
])

/**
 * 设置页只有两项是真正的「设置项」，其余都改名对齐内容：
 *   文案与显示 → 卡片文字（它管的只是卡片上写什么，不是「显示」本身）
 *   窗口       → 桌面与窗口（里面还有显示格式、位置、置顶/穿透/透明）
 *   系统       → 启动与系统（托盘、快捷键、开机、通知、备份）
 */
const settingsGroups = computed<NavGroup[]>(() => [
  {
    id: 'look',
    label: t('nav.groupLook'),
    items: [
      {
        id: 'appearance',
        icon: 'Brush',
        label: t('nav.appearance'),
        keywords: '外观 颜色 字体 背景 阴影 边框 字号 透明度 圆角 appearance color font background shadow'
      },
      {
        id: 'preset',
        icon: 'MagicStick',
        label: t('nav.preset'),
        keywords: '预设 主题 模板 配色 preset theme template'
      },
      {
        id: 'target',
        icon: 'Calendar',
        label: t('nav.target'),
        keywords: '文案 副标题 状态 过期 显示 单位 星期 text hint status weekday unit'
      }
    ]
  },
  {
    id: 'system',
    label: t('nav.groupSystem'),
    items: [
      {
        id: 'behavior',
        icon: 'SetUp',
        label: t('nav.behavior'),
        keywords:
          '窗口 位置 角落 偏移 拖动 穿透 透明 置顶 桌面 layout position corner offset drag transparent always-on-top window'
      },
      {
        id: 'integration',
        icon: 'Monitor',
        label: t('nav.integration'),
        keywords:
          '系统 托盘 快捷键 开机 启动 退出 通知 integration tray hotkey startup notify'
      },
      {
        /* 导出/导入以前挤在「启动与系统」里一张折叠卡片，低频但重要，单开一页 */
        id: 'backup',
        icon: 'FolderOpened',
        label: t('nav.backup'),
        keywords: '备份 恢复 导出 导入 配置文件 布局 backup restore export import config layout'
      }
    ]
  }
])

const currentLabel = computed(() => {
  if (section.value === 'about') return t('nav.about')
  for (const item of mainNav.value) {
    if (item.id === section.value) return item.label
  }
  for (const group of settingsGroups.value) {
    const found = group.items.find((item) => item.id === section.value)
    if (found) return found.label
  }
  return ''
})

/* ------------------------------ 模式切换 ------------------------------ */

/**
 * 模式切换固定在侧栏左上角。
 *
 * 原来是一块只有信息没有功能的品牌区（32px 图标 + 名称 + 一行副标题，约 60px 高），
 * 「进设置」在左下角、「回总览」在顶栏 —— 同一个动作三个位置，左上角却白占着。
 * 现在左上角就是切换器，副标题删掉，高度压到 32px，多出来的竖向空间还给导航。
 */
function openSettings(): void {
  if (mode.value === 'settings') return
  mode.value = 'settings'
  section.value = lastSettingsSection.value
}

/** 回到总览。段控件写的是「总览」，就老老实实回总览，不做「记忆上次所在页」 */
function backToMain(): void {
  if (mode.value === 'main') return
  lastSettingsSection.value = section.value
  mode.value = 'main'
  section.value = 'overview'
  // 搜索词只对设置项有意义，留着下次进来会把侧栏过滤得只剩一项，像坏了
  search.value = ''
}

/**
 * 所有页面切换都走这里。
 *
 * 原来点导航是直接 `section = x`，列表编辑页会被 v-if 卸掉而**不弹未保存确认**，
 * 草稿悄无声息地丢。现在总览成了落地页，来回跳的次数比以前多得多，这一条必须补上。
 */
async function goTo(next: SectionId): Promise<void> {
  if (next === section.value) return
  if (section.value === 'list' && listEditing.value) {
    try {
      await ElMessageBox.confirm(t('common.discarding'), t('common.discardTitle'), {
        confirmButtonText: t('common.discardChanges'),
        cancelButtonText: t('common.keepEditing'),
        type: 'warning'
      })
    } catch {
      return
    }
  }
  section.value = next
}

/**
 * 总览里的「换一项 / 调外观 / 修改快捷键」都往设置页跳。
 *
 * 不能直接 `goTo('appearance')`：那样只是换了 section，侧栏还停在主界面那两项，
 * 于是「外观面板 + 主界面导航」同时出现。目标页属于设置就先把模式切过去。
 */
function goFromOverview(id: SectionId): void {
  if (id === 'overview' || id === 'list') {
    void goTo(id)
    return
  }
  lastSettingsSection.value = id
  mode.value = 'settings'
  section.value = id
}

/** 窗口标题必须跟着模式走，否则「整个窗口是设置」的误会照旧 */
watch(
  [mode, locale],
  () => {
    const title = mode.value === 'main' ? t('app.titleMain') : t('app.titleSettings')
    // 原生标题是任务栏里显示的那一个；document.title 一并改，别让两者打架
    document.title = title
    void window.cd.setTitle(title)
  },
  { immediate: true }
)

/* ------------------------------ 侧栏搜索 ------------------------------ */

const search = ref('')

const filteredGroups = computed<NavGroup[]>(() => {
  const query = search.value.trim().toLowerCase()
  if (!query) return settingsGroups.value
  return settingsGroups.value
    .map((group) => ({
      ...group,
      items: group.items.filter((item) =>
        `${item.label} ${item.keywords}`.toLowerCase().includes(query)
      )
    }))
    .filter((group) => group.items.length > 0)
})

/* --------------------------------- 写入与撤销 --------------------------------- */

/**
 * 撤销栈。
 *
 * 全局设置是「改一下立刻落盘」，没有草稿这一步，所以必须能退回去。
 * 快照用整份配置（不是 patch）：patch 是深合并，删掉的字段退不回来。
 *
 * 500ms 内的连续改动合并成一步 —— 拖一次滑块会触发几十次 patch，
 * 否则按一次 Ctrl+Z 只退一个像素，等于没撤销。
 */
const undoStack = ref<string[]>([])
const redoStack = ref<string[]>([])
let lastPushAt = 0

function snapshot(): string {
  return JSON.stringify(config.value)
}

async function patch(patchBody: unknown): Promise<void> {
  const now = Date.now()
  if (now - lastPushAt > 500) {
    undoStack.value.push(snapshot())
    if (undoStack.value.length > 80) undoStack.value.shift()
    redoStack.value = []
  }
  lastPushAt = now
  await patchConfig(patchBody)
}

async function undo(): Promise<void> {
  const previous = undoStack.value.pop()
  if (!previous) {
    ElMessage.info(t('common.undoEmpty'))
    return
  }
  redoStack.value.push(snapshot())
  lastPushAt = 0
  await replaceConfig(JSON.parse(previous) as AppConfig)
  ElMessage.info(t('common.undoDone'))
}

async function redo(): Promise<void> {
  const next = redoStack.value.pop()
  if (!next) return
  undoStack.value.push(snapshot())
  lastPushAt = 0
  await replaceConfig(JSON.parse(next) as AppConfig)
  ElMessage.info(t('common.redoDone'))
}

function isTextTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  if (!el) return false
  const tag = el.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable
}

function onKeydown(event: KeyboardEvent): void {
  if (!(event.ctrlKey || event.metaKey)) return
  // 输入框里的 Ctrl+Z 交给浏览器处理原生文本撤销，别抢
  if (isTextTarget(event.target)) return
  const key = event.key.toLowerCase()
  if (key === 'z') {
    event.preventDefault()
    void (event.shiftKey ? redo() : undo())
  } else if (key === 'y') {
    event.preventDefault()
    void redo()
  }
}

/** 只恢复当前页面对应的配置片段；比「恢复默认设置」那颗核弹温和得多 */
const resettable = computed(() =>
  ['target', 'appearance', 'behavior', 'integration'].includes(section.value)
)

async function resetPage(): Promise<void> {
  const defaults = createDefaultConfig()
  let body: unknown = null
  let transparencyChanged = false

  switch (section.value) {
    case 'target':
      body = { text: defaults.text }
      break
    case 'appearance':
      body = { appearance: defaults.appearance }
      break
    case 'behavior':
      // 这一页现在同时管显示格式与窗口行为，重置也一起收
      transparencyChanged =
        config.value.runtime.window.transparent !== defaults.runtime.window.transparent
      body = { behavior: defaults.behavior, runtime: { window: defaults.runtime.window } }
      break
    case 'integration':
      body = {
        runtime: {
          trayMenu: defaults.runtime.trayMenu,
          notifications: defaults.runtime.notifications
        }
      }
      break
    default:
      return
  }

  await patch(body)
  if (transparencyChanged) {
    await window.cd.setTransparency(defaults.runtime.window.transparent)
  }
  ElMessage.success(t('common.resetPageDone'))
}

/* ---------------------------------- 其余动作 ---------------------------------- */

async function applyPreset(
  appearance: AppConfig['appearance'],
  id: string,
  displayName?: string
): Promise<void> {
  await patch({ appearance })
  const preset = THEME_PRESETS.find((item) => item.id === id)
  const name =
    displayName ||
    (preset
      ? config.value.runtime.language === 'en-US'
        ? preset.nameEn
        : preset.nameZh
      : id)
  ElMessage.success(t('preset.applied', { name }))
}

/**
 * 保存预设。
 *   global：存预设 + 把全局外观覆盖成这一份（这个来源的字面语义就是如此）
 *   item  ：存预设 + 把该倒数日的覆盖改成这一份
 *   manual：**只**存预设。手动调整是在模态框里对着草稿改的，全程不碰全局外观
 */
async function savePreset(payload: {
  name: string
  appearance: AppConfig['appearance']
  saveMode: PresetSaveMode
  itemId: string
  applyAfter?: boolean
}): Promise<void> {
  const preset: CustomPreset = {
    id: `cp_${Date.now().toString(36)}`,
    name: payload.name,
    createdAt: Date.now(),
    appearance: JSON.parse(JSON.stringify(payload.appearance)) as AppConfig['appearance']
  }
  // 顺序很重要：先把外观写进去，再追加预设，避免第二次 patch 覆盖掉第一次的结果
  if (payload.saveMode === 'global') {
    await patch({ appearance: payload.appearance })
  } else if (payload.saveMode === 'item' && payload.itemId) {
    const countdowns = config.value.countdowns.map((item) =>
      item.id === payload.itemId
        ? { ...item, appearance: { ...item.appearance, ...payload.appearance } }
        : item
    )
    await patch({ countdowns })
  }
  // 「保存后立即套用」是显式勾选的，不再让保存动作偷偷改全局
  if (payload.applyAfter && payload.saveMode !== 'global') {
    await patch({ appearance: payload.appearance })
  }
  await patch({ customPresets: [preset, ...config.value.customPresets] })
  ElMessage.success(t('preset.saved', { name: payload.name }))
}

async function renamePreset(id: string, name: string): Promise<void> {
  const customPresets = config.value.customPresets.map((preset) =>
    preset.id === id ? { ...preset, name } : preset
  )
  await patch({ customPresets })
}

async function overwritePreset(id: string, appearance: AppConfig['appearance']): Promise<void> {
  const customPresets = config.value.customPresets.map((preset) =>
    preset.id === id
      ? { ...preset, appearance: JSON.parse(JSON.stringify(appearance)) as AppConfig['appearance'] }
      : preset
  )
  await patch({ customPresets })
}

async function removePreset(id: string): Promise<void> {
  const target = config.value.customPresets.find((item) => item.id === id)
  await patch({ customPresets: config.value.customPresets.filter((item) => item.id !== id) })
  if (target) ElMessage.success(t('preset.removed', { name: target.name }))
}

async function snapCorner(corner: Corner): Promise<void> {
  await window.cd.snapCorner(corner)
}

async function restoreDefaults(): Promise<void> {
  /*
   * 两次确认。
   *
   * 这一步不可撤销：列表会被换成内置示例、自定义预设直接清空。
   * 第一次说清后果，第二次只问「真的吗」—— 手滑连点两下就是重置一台机器，
   * 这个操作配得上多挡一道。
   */
  try {
    await ElMessageBox.confirm(t('about.resetConfirmStep1'), t('about.resetConfirmTitle'), {
      confirmButtonText: t('about.resetConfirmNext'),
      cancelButtonText: t('common.cancel'),
      type: 'warning'
    })
    await ElMessageBox.confirm(t('about.resetConfirmStep2'), t('about.resetConfirmTitle'), {
      confirmButtonText: t('about.resetConfirmFinal'),
      cancelButtonText: t('common.cancel'),
      type: 'error',
      // 第二道不允许点遮罩关掉：必须明确选「确认」或「取消」
      closeOnClickModal: false
    })
    await resetConfig()
    // 恢复默认之后旧的撤销快照已经没有意义（会把用户带回「重置前」的半成品）
    undoStack.value = []
    redoStack.value = []
    lastPushAt = 0
    ElMessage.success(t('common.resetAllDone'))
  } catch {
    /* 用户取消 */
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
})

// 主进程可能通过托盘菜单切换语言，这里保持 i18n 同步
watch(
  () => config.value.runtime.language,
  (next) => {
    if (locale.value !== next) locale.value = next
  },
  { immediate: true }
)
</script>

<template>
  <el-config-provider :locale="elLocale" :z-index="3000">
    <div class="settings-shell">
      <aside class="settings-side">
        <!--
          左上角 = 模式切换器。
          原来这里是「图标 + 名称 + 一行副标题」，占 60px 却只有信息没有功能；
          切换散落在左下角（⚙ 设置）和顶栏（← 返回总览）。现在合成一处：
          20px 图标 + 分段控件，高度 32px，副标题删掉（信息量最低的一行）。
        -->
        <div class="settings-switch">
          <img class="settings-switch__logo" :src="appIconUrl" alt="" draggable="false" />
          <div class="settings-switch__seg" role="tablist">
            <button
              class="settings-switch__seg-btn"
              :class="{ 'is-on': mode === 'main' }"
              data-mode="main"
              role="tab"
              :aria-selected="mode === 'main'"
              @click="backToMain"
            >
              {{ t('nav.overview') }}
            </button>
            <button
              class="settings-switch__seg-btn"
              :class="{ 'is-on': mode === 'settings' }"
              data-mode="settings"
              role="tab"
              :aria-selected="mode === 'settings'"
              @click="openSettings"
            >
              {{ t('nav.settingsEntry') }}
            </button>
          </div>
        </div>

        <div v-if="mode === 'settings'" class="settings-search">
          <el-input
            v-model="search"
            size="small"
            clearable
            :placeholder="t('nav.searchPlaceholder')"
          >
            <template #prefix>
              <el-icon :size="13"><Search /></el-icon>
            </template>
          </el-input>
        </div>

        <nav class="settings-nav">
          <!-- 主界面：只有两项，不分组 -->
          <div v-if="mode === 'main'" class="settings-nav__items">
            <button
              v-for="item in mainNav"
              :key="item.id"
              :data-nav="item.id"
              class="settings-nav__item"
              :class="{ 'is-active': section === item.id }"
              @click="goTo(item.id)"
            >
              <el-icon :size="15">
                <component :is="item.icon" />
              </el-icon>
              <span>{{ item.label }}</span>
            </button>
            <!--
              主界面导航末尾固定「关于」。
              它属于应用本身，不属于任何一组设置；放主界面底部既是常规位置，
              也让设置侧不再需要一个孤零零的页脚。
            -->
            <div class="settings-nav__tail">
              <button
                data-nav="about"
                class="settings-nav__item"
                :class="{ 'is-active': section === 'about' }"
                @click="goTo('about')"
              >
                <el-icon :size="15"><InfoFilled /></el-icon>
                <span>{{ t('nav.about') }}</span>
              </button>
            </div>
          </div>

          <!-- 设置：沿用两组，组标题只是分隔标签 -->
          <template v-else>
            <div v-for="group in filteredGroups" :key="group.id" class="settings-nav__section">
              <p class="settings-nav__head">{{ group.label }}</p>

              <div class="settings-nav__items">
                <button
                  v-for="item in group.items"
                  :key="item.id"
                  :data-nav="item.id"
                  class="settings-nav__item"
                  :class="{ 'is-active': section === item.id }"
                  @click="goTo(item.id)"
                >
                  <el-icon :size="15">
                    <component :is="item.icon" />
                  </el-icon>
                  <span>{{ item.label }}</span>
                </button>
              </div>
            </div>

            <p v-if="!filteredGroups.length" class="settings-nav__empty">
              {{ t('nav.searchEmpty') }}
            </p>
          </template>
        </nav>
      </aside>

      <section class="settings-main">
        <header class="settings-topbar">
          <div class="settings-topbar__left">
            <span class="settings-topbar__title">{{ currentLabel }}</span>
          </div>
          <div class="settings-topbar__actions">
            <!--
              总览的编辑工具栏挂在这里：与页面标题同级，不再在内容区顶上另起一行。
              容器常驻 DOM（用 is-hidden 收起），否则切换页面时 Teleport 的目标会消失。
            -->
            <div
              id="ov-toolbar-slot"
              class="ov-slot"
              :class="{ 'is-hidden': section !== 'overview' }"
            ></div>
            <!--
              当前页没有可撤销的改动就不显示，而不是摆一颗灰按钮占位。
              总览页也一律不显示：总览的「拖块换位置 / 缩放」是界面偏好、不进撤销栈，
              按钮摆在那里只会让人以为布局能撤销；键盘 Ctrl+Z 仍然可用，
              覆盖状态卡里那些真正会改配置的开关。
            -->
            <el-button
              v-if="undoStack.length && section !== 'overview'"
              size="small"
              plain
              @click="undo"
            >
              <el-icon><RefreshLeft /></el-icon>
              <span style="margin-left: 6px">{{ t('common.undo') }}</span>
            </el-button>
            <el-button v-if="resettable" size="small" plain @click="resetPage">
              <el-icon><Refresh /></el-icon>
              <span style="margin-left: 6px">{{ t('common.resetPage') }}</span>
            </el-button>
          </div>
        </header>

        <div class="settings-body">
          <div class="settings-content">
            <OverviewPanel
              v-if="section === 'overview'"
              :config="config"
              @patch="(p: unknown) => patch(p)"
              @go="(id: string) => goFromOverview(id as SectionId)"
            />
            <CountdownList
              v-else-if="section === 'list'"
              :config="config"
              @patch="(p: unknown) => patch(p)"
              @editing="(value: boolean) => (listEditing = value)"
            />
            <TargetPanel
              v-else-if="section === 'target'"
              :config="config"
              @patch="(p: unknown) => patch(p)"
            />
            <AppearancePanel
              v-else-if="section === 'appearance'"
              :config="config"
              @patch="(p: unknown) => patch(p)"
            />
            <LayoutPanel
              v-else-if="section === 'behavior'"
              :config="config"
              @patch="(p: unknown) => patch(p)"
              @snap="snapCorner"
            />
            <IntegrationPanel
              v-else-if="section === 'integration'"
              :config="config"
              @patch="(p: unknown) => patch(p)"
            />
            <BackupPanel v-else-if="section === 'backup'" :config="config" @patch="(p: unknown) => patch(p)" />
            <PresetGallery
              v-else-if="section === 'preset'"
              :config="config"
              :appearance="config.appearance"
              :countdowns="config.countdowns"
              :custom-presets="config.customPresets"
              @apply="applyPreset"
              @save="savePreset"
              @rename="renamePreset"
              @overwrite="overwritePreset"
              @remove="removePreset"
            />
            <AboutPanel
              v-else
              :config="config"
              @patch="(p: unknown) => patch(p)"
              @reset="restoreDefaults"
            />
          </div>

        </div>
      </section>
    </div>
  </el-config-provider>
</template>
