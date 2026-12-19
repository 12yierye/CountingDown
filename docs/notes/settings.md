# 设置界面

信息架构、导航分组、撤销重做、预览栏。

**TL;DR**

- 导航按**使用场景**分三组（倒数日 / 外观与风格 / 窗口与系统），不再按代码模块分。
- 预览从顶部横条挪到右侧竖栏，表单可视高度从 383px 回到约 650px。
- 所有改动都能撤销；拖滑块这类连续操作合并成一步。

## 设置界面的信息架构（2026-10 重构）

这一轮改的是「为什么设置看起来繁琐」，而不是加功能。根因有三条：**按代码模块分组、
所有控件同时展开、预览固定占掉 240px 高度**。对应的改法如下。

### 预览从固定顶条挪到右侧竖栏

`.settings-preview` 从前是 `.settings-content` 的兄弟节点，在滚动容器**外面**，
所以永远占着顶栏下方约 240px：默认 1000×720 窗口里表单可视高度只剩 **383px**，
滚到「文字样式」时预览还在，但表单只剩一条缝。

现在结构是 `.settings-body { display:flex }` + `.settings-content`（滚动）+ `.settings-rail`
（248px，`border-left`）。默认窗口同步放大到 **1200×760**（最小 960×620），
1200 下侧栏与两列外观表单能同时放下（内容区要扣掉 10px 滚动条 + 40px 内边距，
1180 会差 2px 掉回单列）。窄于 1100px 时侧栏和它的开关一起隐藏 ——
窗口已经够窄了，再把宽度分给预览只会更难填。

- 侧栏显隐状态存 `localStorage['cd.settings.preview']`，**不写进配置**（这是界面偏好，不是应用设置）。
- 顶栏的预览按钮只在 `showPreview` 的页面出现（日期与文案 / 外观 / 布局 / 行为）。

### 外观页按使用频率分两层

`AppearanceFields` 的 `advanced` prop（默认 false）只决定次要参数的显隐：

| 层 | 内容 | 默认 |
| --- | --- | --- |
| 常用 | 字体族、背景色、背景透明度、圆角、卡片宽度、四段字号/颜色 | 显示 |
| 高级 | 内边距、边框宽度/颜色、阴影强度/颜色、字重、字距、单段透明度 | 折叠 |

- 折叠只影响渲染，**不影响数据**：隐藏字段原样留在 `appearance` 里。
- 入口只有一个：表单最上方 `.advanced-bar` 里的开关（`[data-cd-advanced]`，给脚本用）。
  以前「展开」藏在边框分区、「收起」又跑到文字分区标题右侧 —— 同一个概念两个位置两套文案；
  现在收起时边框分区整组不渲染，说明写在开关旁边（列清楚它会带出哪几项）。
- 背景透明度是「背景」这一级的独立一行，**不**再嵌进取色器弹层：
  `ColorField` 已把 alpha 能力整个删掉，透明度统一由 `SliderField` 承担。嵌在弹层里时
  多数人根本不知道有这根滑条。
- `PresetTuneDialog` 传 `advanced`（静态 true）：那个弹窗的语义就是「手动调整所有参数」，
  `preset-tune-check.cjs` 的 17 个滑块断言因此不受影响。
- 预设条与「预设主题」页的区别：这里只套用、不管理（改名 / 删除 / 存新预设仍在预设页）。
  套用后按 Ctrl+Z 可退回 —— 这是敢把「一键换肤」放在首屏的前提。

### 分组重置

`AppearanceGroup` 增加了 `#actions` 插槽，每个分组标题右侧有「重置」。
重置映射在 `AppearancePanel.resetGroup()`：字体 / 背景（色 + 透明度 + 圆角 + 内边距 + 宽度）/
边框与阴影 / 文字（四段样式）。比「恢复默认设置」温和，且同样可撤销。

### 侧栏：分组标签 + 搜索

8 个平级入口收成 4 组（倒数日 / 外观与风格 / 窗口与系统 / 关于）。

分组标题只是分隔标签，**不可折叠**：入口总数不到十个，全部摊开也放得下；折叠只会让「当前页在哪一组」变得需要先点一下才知道。

- 子项常驻 DOM：所有自动化脚本都靠 `.settings-nav__item` 的文字定位。
- 组标题是 `.settings-nav__head`，刻意不复用 `.settings-nav__item`，免得脚本把它当成页面入口。
- 搜索框按 `label + keywords` 过滤；keywords 写在 `SettingsApp.groups` 里（中英文都覆盖），
  没有匹配项的组整组隐藏。

### 撤销 / 重做（Ctrl+Z / Ctrl+Shift+Z）

全局设置是「改一下立刻落盘」，从前改坏了只能点「恢复默认设置」。

- 快照是**整份配置**，恢复走新增的 `config:replace` → `replaceConfig()`。
  不能复用 `updateConfig`：它是深合并，取消某个外观覆盖后删掉的字段会在撤销时「复活」。
  `replaceConfig` 以 `createDefaultConfig()` 为底重新合并，旧结构里多出来的键会被丢掉。
- **500ms 内的连续改动合并成一步**。拖一次滑块会触发几十次 patch，不合并的话按一次 Ctrl+Z
  只退一个像素。
- 输入框内的 Ctrl+Z 不拦截（`isTextTarget` 判断 INPUT/TEXTAREA/SELECT/contentEditable），
  交还给 Chromium 的原生文本撤销。
- **主进程的应用菜单去掉了 `role: 'undo' / 'redo'`**：菜单快捷键会抢在渲染层之前处理，
  留着的话设置页永远收不到 Ctrl+Z。剪切/复制/粘贴不受影响。

### 顶栏「重置本页」

`重置本页` 只恢复当前页面的配置片段（日期与文案 / 外观 / 布局 / 行为 / 系统集成），
列表页、预设页、关于页不显示。布局页若 `transparent` 变了，会额外调
`window.cd.setTransparency()` 重建组件窗口 —— 直接 patch 那个字段不会重建窗口。

### 编辑页常驻预览

从前只有「正在编辑桌面显示项」时才能通过桌面卡片看到效果，改别的项等于盲调。
`useCountdownCard` 新增 `item?: () => CountdownItem | null` 选项，
`CountdownPreview` 新增 `item` prop：传了它就完全按这一项的解析结果渲染（标题/日期/文案/外观），
不再走 `activeId`。

编辑页布局是 `.editor-body { grid-template-columns: minmax(0,1fr) clamp(240px,30%,360px) }`，
预览列 `position: sticky; top: 62px`（吸在 `.editor-sticky` 下面），窄于 1150px 时隐藏。
列宽用百分比夹上下限：固定 260px 在宽屏里空、在窄屏里把表单挤扁。

### 预览自动缩放（内容不出格）

卡片宽度可以设到 680、字号可以拉到 140，而预览列只有两百多像素 —— 不处理就直接溢出栏外。

`CountdownPreview` 的做法是量**未经变换**的布局尺寸再等比缩：

- `.preview__content` 用 `width: max-content` + `offsetWidth/offsetHeight`（不受 transform 影响）量自然尺寸；
- 可用宽 = `clientWidth - padding`，可用高 = **`max-height` 的解析值 - padding**。
  高度这里千万不能读 `clientHeight`：外层盒子高度是按缩放结果回填的，拿它当输入会
  「缩一点 → 盒子变矮 → 再缩一点」来回震荡。`max-height` 是外部常量，天然稳定。
- 缩放后把盒子高度设成 `contentHeight * scale`（`.preview__box`），下面那行说明文字不会被空白推走；
  不这么做会看到卡片缩在上半截、下面空一大块。
- `scale` prop > 0（预设缩略图）时整条自动逻辑关掉，仍按固定比例、从中心缩放，和以前一致。

`.preview--fit` 的 `max-height` 由使用方给：编辑页 `min(52vh, 480px)`，设置页右侧竖栏 `min(56vh, 460px)`。

### 文案变量

`defaults.ts` 导出 `TEXT_VARIABLES` / `textVariables()`，`useCountdownCard` 里对
副标题与三条状态文案统一走 `applyTemplate`：

| 变量 | 值 |
| --- | --- |
| `{days}` | 相差天数（绝对值） |
| `{year}` `{month}` `{day}` | 实际生效日期的年 / 月 / 日（数字） |
| `{week}` | 星期几，跟随界面语言（周五 / Fri） |
| `{date}` | 完整日期（带时刻的目标会附上 HH:mm） |

日期类变量取的是 `ComputedResult.effective`（annual 模式会自动滚到下一次），
不是用户填的原始字段 —— 否则 `{year}` 在跨年后会停在去年。
界面上用 `TextVariables.vue` 把这份清单渲染成一排按钮，点一下追加到文案末尾，
用户不用记语法也不会拼错；副标题与状态文案共用同一套。

### 滑动条抓手

`el-slider` 的抓手 20px、轨道 6px，值落在最左/最右时抓手有半个圆伸到轨道外。
以前 `TextStyleEditor` 给 `.slider-field` 和 `.el-slider` 加了 `overflow: hidden` 去压内部溢出，
结果抓手在两端被切成半个圆。现在：

- 去掉那两条 `overflow: hidden`；
- `.slider-field__slider` 左右各留 8px padding、`overflow: visible`，抓手缩到 14px；
- 抓手加一圈 `color-mix()` 的淡色晕影，压在端点时轮廓依然完整。

`ui-check.cjs` 会顺着抓手往上遍历所有祖先，只要有一个 `overflow != visible` 且抓手越界就判失败。

### 设置界面左上角的标识

以前是一块写着「CD」的渐变方块，跟任务栏/开始菜单里的图标完全不是一个东西。
现在直接 `import appIconUrl from '../../../../resources/icon.png'`，用真图标（Vite 会把
PNG 打包进 `out/renderer/assets/`，CSP 的 `img-src 'self'` 放行）。
`ui-check.cjs` 断言它是 `IMG` 且 `naturalWidth > 0`，防止哪天又变回色块。

### 设置界面的信息架构（这一轮的调整）

- 「日期与文案」从「倒数日」组挪到「外观与风格」组，紧挨「外观」—— 它改的是卡片上显示什么。
- 页面标题「全局日期设置」→「默认日期」，编辑页里的「跟随全局日期设置」→「跟随默认日期」。
- 全局页卡片头上那些「跟随全局」标签全部删掉：那是**全局**设置页，没有比它更「全局」的东西可跟。
- 列表行不再显示「此项已覆盖外观」—— 属于调试信息，用户不需要在列表里看到。
- 侧栏左下角只留「关于」：关闭按钮删掉（窗口右上角和 Esc 都能关，再摆一个纯占位），
  「关于」从导航组里搬到这儿，少一个只有一项的分组；「恢复默认设置」也搬进「关于」页。
  `AboutPanel` 仍是 `v-else` 兜底分支，所以 `currentLabel` 单独给 `section === 'about'` 补了标题。
- 「关于」页尾部三张卡片：首次设置引导、重置设置（恢复默认设置）、退出程序（彻底退出）。
  后两张都用 `.danger-row`：左边一句后果说明、右边一个按钮 —— 后果必须摆在明面上，
  不能藏起来。恢复默认设置的重置逻辑仍在 `SettingsApp`（要一并清空撤销栈），
  AboutPanel 只 `emit('reset')`。
- 重置卡里「具体会重置哪些」收进**标题**旁的问号（`.panel-card__title` + `.panel-card__help`）：
  常显的那句话负责让人别手滑，细目属于「决定前才看」的内容。
  文案要跟着导航分组改名走（「外观与风格」「窗口与系统」），别再写已经不存在的「日期与文案」「系统集成」。
- 恢复默认设置要**两次确认**：第一次说清后果，第二次只问「真的吗」（`type: 'error'`、
  不许点遮罩关闭）。一次点击就抹掉列表与预设，多挡一道不算过分。
- 圆角控件的命中区也会被裁成圆角：指针沿弧边或段间细缝移动时，落到弧外侧就掉回背景
  （cursor: auto），在目标光标与箭头之间反复跳，直到停下才稳定。现在两套纯 CSS 处理
  （不做 mousemove 轮询，无额外 JS 开销）：
  1) 叶子按钮（`.el-button`、`.settings-nav__item`、`.text-vars__chip`、`.ov-list__row`、
     `.ov-block__tool`、`.ov-block__resize`、`.ov-card-link`、`.slider-field__value`、
     `.cd-section__toggle`、`.ov-seg button`）补一层方形透明 `::after` 命中层，
     `inset: -1px` 把 1px 描边外圈也一起补平（绝对定位基准是 padding box，写 0 会漏掉描边）；
     视觉仍是圆角。**但无边框、又处在 `overflow:auto` 容器里的项要收回 `inset: 0`**
     （`.settings-nav__item`、`.ov-list__row`），否则外扩 1px 会撑出滚动条；`.settings-nav` 与
     `.settings-side` 设为 `overflow: hidden`，导航永不出现滚动条。
  2) 含子交互体/成组控件（输入框/文本域/数字框、开关、勾选/单选、`el-radio-button`、
     下拉、取色器、`.settings-switch__seg`、`.ov-seg`、`.text-vars`、`.ov-list`）
     把目标 cursor 提到矩形外层节点上；段间细缝也保持目标光标，子控件自己的 cursor 照旧生效。
     变量分组小标题 `.text-vars__group` 单独保持箭头。
- 「彻底退出」从「系统」搬到「关于」并改名（原来叫「退出程序」）：
  系统页放的是配置类开关，而这是结束整个进程 —— 语义上属于「关于这个程序」，
  放远一点也免得手滑。

### 备份 / 恢复与到期提醒

- `config:export` / `config:import`：主进程走 `dialog` + `src/main/backup.ts`。
  备份文件带 `app / version / exportedAt / config` 外壳；导入兼容「只有 config」和「直接是配置」，
  只校验 `countdowns` 是数组，其余字段交给 `mergeConfig` 兜底。导入后重建组件窗口并重排托盘。
- `src/main/reminders.ts`：每 15 分钟检查一次，`computeCountdown` 结果为 `today` 的启用项弹一次
  系统通知，`notified` 记录 `id → 日期`，同一天不重复。`runtime.notifyOnToday` 是开关（默认 true）。
  内存记录在重启后清空是有意的：否则关掉应用再打开就永远收不到当天提醒。

## 1.2.0 的结构调整

### 顶栏动作区统一

四个动作固定为「图标 + 文字 + plain」，顺序 **撤销 / 重置本页 / 预览 / 显示倒数日**。
不再按页面出现或消失 —— 不适用时置灰（重置本页在列表/预设/关于页、预览在无预览的页面），
避免同一个位置时而只有图标、时而带文字。撤销栈空时按钮也置灰。

### 显示模式下放到单项

- `CountdownItem.displayMode: DisplayMode | ''`（空串 = 跟随全局），
  `ResolvedCountdown.displayMode` 是解析后的结果。
- `useCountdownCard` 的 `precisionMode` 改从 `resolved` 取，不再直接读 `config.behavior`。
- 编辑页新增「显示」分区，选项里有「跟随全局（当前：…）」；`computeItem` 与 `snapshotOf` 都要带上它，
  否则脏标记会误报。
- **单位字的全局设置搬到了「日期与文案」**（行为页只留显示格式）；编辑页的单项单位字覆盖不动。

### 布局并入行为，「系统集成」改名「系统」

- 侧栏删掉「布局」，`SectionId` 里也删掉 `'layout'`；行为页渲染 `BehaviorPanel` + `LayoutPanel`，
  外面包一层 `.panel-stack`（`.settings-content > *` 是 `flex: none`，包一层不影响布局）。
- 窗口类开关收进 LayoutPanel 的「窗口」卡片：**始终显示在最前 / 允许拖动 / 鼠标点击穿透 / 窗口透明**。
  「置顶」从此和窗口类设置待在一起，不再孤零零躺在行为页。
- 行为页的「重置本页」同时重置 `behavior` 与 `runtime.window`；透明值变了还要走
  `setTransparency()` 重建窗口，直接 patch 那个字段不会重建。

### 通知拆成两层

- `runtime.notifications`：总开关（相当于通知权限），默认 `true`。
- `CountdownItem.notifyOnToday`：**默认 false，不跟随全局**，在编辑页里逐项打开。
- `reminders.ts` 先看总开关，再看单项开关；旧的 `runtime.notifyOnToday` 不再读取。

### 托盘菜单

- **真 bug**：`buildMenu` 里「显示 / 隐藏倒数日」是无条件 `push` 的，`trayMenu.toggleVisible`
  从来没人读 —— 所以在设置里取消勾选毫无反应。现在包在 `if (tray.toggleVisible !== false)` 里。
- 新增 `TrayMenuConfig.clickThrough`：托盘右键多一个「鼠标点击穿透」勾选项，
  「系统」页也有对应的「这个菜单项要不要显示」开关（和其它菜单项一致）。

### 组件窗口不进任务栏

- `createWidgetWindow` 里拦截 `close`：非退出流程时 `preventDefault()` + `hide()` + `widgetVisible=false`。
  即使外壳给了它任务栏按钮，从那里关掉也只会隐藏，不会销毁窗口（销毁后托盘文案会错乱）。
- `show` 事件里再补一次 `enforceSkipTaskbar()`：任务栏按钮的注册发生在 show 之后，
  只在创建时设一次并不可靠。

### 其它

- **移除外观页顶部的一键配色**：与「预设主题」页职责重复，入口只留在预设页；相关 i18n 与 CSS 一并删掉。
- **透明窗口文案改写**成因果句：「开启后卡片外围能透出桌面……如果卡片后面出现一块浅色方块，关掉它即可」。
- 预设缩略图/详情全部走真组件（`CountdownPreview` 的 `still` + `scale`），不再手搓假卡片。
- 脚本同步：`布局` / `系统集成` 的导航目标改为 `行为` / `系统`；`units-check` 的单位字目标页改为
  `日期与文案`，显示模式改由 `updateConfig` 写入；`visual-audit` 的页面表同步。

> 本轮同样只过了 `tsc` / `vue-tsc` / `electron-vite build`，GUI 脚本需要在本机跑
> （沙箱拦 `reg.exe`，且注入了 `ELECTRON_RUN_AS_NODE=1`）。

---

## 双模式窗口与总览网格（2026-12）

设置窗口从前只有一种身份：标题写死「倒数日 · 设置」，导航里却装着「倒数日列表」这个核心业务页。
用户反馈「反应不过来整个窗口就是一个设置」，根因就在这里。现在拆成两种模式。

### 结构

```
侧栏左上角：[图标] [ 总览 | 设置 ]   ← 模式切换器，唯一入口，高 32px

mode = 'main'      总览（落地页）｜ 全部倒数日 ｜ —— 关于
mode = 'settings'  外观与风格：外观 / 预设主题 / 卡片文字
                   窗口与系统：桌面与窗口 / 启动与系统 / 备份与恢复
```

- `SettingsApp.vue` 里一个 `mode` 状态门控侧栏，**不是**新窗口、也不是新 HTML 入口 ——
  预览草稿的生命周期（设置窗口隐藏才丢弃）因此一行都不用改。
- 窗口标题跟着模式走：`倒数日` / `倒数日 · 设置`。`document.title` 与原生标题一起改。
- 每次改页面都走 `goTo()`，它会在离开列表编辑页且草稿有改动时先问一句；
  从总览跳到设置页走 `goFromOverview()`，它**同时切模式**，否则会出现
  「外观面板 + 主界面导航、连返回键都没有」的坏状态。
- 顶栏只剩页面标题：不再常驻「显示倒数日」，也不再有「← 返回总览」。
  显示/隐藏只在总览状态卡里出现，模式切换只在左上角。
- 原来的品牌块（图标 + 名称 + 副标题，约 60px）只有信息没有操作，已换成「图标 + 分段控件」，
  副标题删除，页脚整块取消，「关于」移到设置导航末尾。
- 导航项带 `data-nav="<SectionId>"`，模式段带 `data-mode="main|settings"`，
  自动化按属性定位，不再按文字匹配。
- 导航项统一 `width: 100%` + `box-sizing: border-box`：「关于」挂在 `.settings-nav__tail`
  里，那个容器是普通 div、按钮是 inline-block，不撑满时会比上面那些 flex 子项窄一截。

### 总览：可编辑网格

- 12 列 × 76px 行高，块**只存列号/行号**，像素在渲染时按容器宽度换算 —— 窗口缩放不跑位。
- 默认三块：状态卡（12×3）、倒数日速览（7×3）、常用开关（5×3）。
- 编辑态：工具栏挂在**顶栏右侧**、与页面标题同级（`Teleport to="#ov-toolbar-slot"`，
  容器常驻 DOM，切换页面只加 `.is-hidden`）。内容是「编辑布局」或「添加块 / 恢复默认 / 完成」。
  不动网格：右下缩放手柄、齿轮、移除 ×，`Alt + 方向键` 一格一格移动；不再显示左上角拖拽图标。
- **拖动/缩放分两层**：块本身跟手走像素；`.ov-ghost` 预测框吸在格子上并带 120ms 过渡，
  右上角标 `5×3`。松手才落位重排。释放时同时移除 `.is-dragging`，变更后的样式带回过渡，
  块会从指针位置补间到吸附位置。
- **整张卡都是拖动面**：`pointerdown` 挂在块根节点上，块内任意位置按下都能拖（左上角不再摆拖拽图标；
  曾经那个图标只是视觉提示，还占标题位置）。指针移动不满 3px 视为「点击」—— 阈值之前不动布局，
  否则一次点选会走完「落位 + 重排」，整页跳一下。
- **编辑态锁住卡内交互**：内容区 `.ov-block__body` 加 `inert` + `pointer-events: none`，
  开关点不动、按钮按不动、悬停也不出提示。拖卡片时指针正好压在开关上，误触一次就改了配置。
  编辑工具（齿轮 / 移除 / 缩放柄）在内容区之外，`pointerdown.stop` 与拖动隔开，
  否则按一下齿轮会先起拖、松手时再落位一次。
- **编辑态只做轻微内缩（2px），不重排网格。** 曾经为了让「块四周都能看到线」，编辑态把每块
  内缩 3px、外面再加 6px 留白，还按留白重算列宽 —— 一进编辑整页重排、所有块同时缩一圈，
  用户描述为「突然缩小，很不适」。后来一版改成完全不缩，用户又要求「还是要有轻微缩小」。
  现在：列宽 = `(gridWidth - 11*gap)/12`、高度 = `rows*stepY - gap` 与视图态同一套；
  只在编辑态由 `boxOf()` 给每块四边各扣 `EDIT_INSET = 2`（left/top +2、w/h −4），
  既有进入编辑态的视觉提示，又让块边与分区线分开。缝宽因此 12 → 16，线离两侧块各 8px。
- **网格线一律落在容器之间的正中间**（不再有单独的「缝线/分区线」层）：
  竖线在列边界的缝隙中心 `x = gridOffX + k*stepX - gap/2`，横线在行边界缝隙中心
  `y = gridOffY + r*stepY - gap/2`，各自铺满整张画布。容器夹在两条线正中，左右/上下
  到最近线的距离严格相等（`gap/2 + 2`，即编辑态 8px），不再贴着线。
- **编辑态命中层 `.ov-hit`**：每块背后垫一层覆盖整格（不内缩、无圆角）的透明矩形，
  `cursor: grab`、按下直接起拖；卡片圆角外与 2px 内缩环上原本会掉回箭头。拖拽中隐藏命中层，
  `.ov-grid.is-dragging` 整体保持 `grabbing`。命中层在 DOM 中排在卡片之前，卡片点击/工具不受影响。

- **全画布背景（编辑态）**：底板 + 淡色全格线由 `Teleport to=".settings-content"` 挂到内容区：
  `position: absolute; top/left: 0; width: 100%`，铺满「顶栏下、侧栏右」的整个内容区并随页面滚动；
  线的位置只跟窗口宽度、内容总高走，块拖动/增删/缩放都不改变线位。
  **画布高度只能按真实流内容算**（`.ov` 的 `offsetHeight` + 内容区上下 padding，取 `max(clientHeight, ceil(natural))`），
  **不能用 `content.scrollHeight`** —— 画布是 `.settings-content` 的绝对定位子节点，会被算进滚动高度；
  一旦内容临时超长（拖动预览多一行 / 加块）把画布撑高，之后即使块收回去画布仍顶着滚动高度，
  滚动条只出现、不消失。现在内容超出才有滚动条，收回去滚动条立即消失、scrollTop 归 0。
  `.settings-content` 加 `position: relative; isolation: isolate`，画布 `z-index: -1` 垫在内容之下，
  不参与布局、不挡点击。背景色走 `--cd-sink`（凹槽色），网格线用 `--cd-line`（opacity .75 +
  `crispEdges`，1px 线对齐设备像素避免被抗锯齿冲淡）：竖线 13 条纵贯画布、横线按行距
  横贯画布全宽，全部落在容器之间的缝隙正中。旧的 `.ov-board` 与 `.ov-lines` 分区线已删。
- **进出编辑态内容总高严格不变**（滚动条该有就有、该没有就不会冒出来）：
  编辑态不再 `rowCount + 1`（落点行只在**拖动时**由预测框长出来），网格盒子与行高也不变
  （旧版的 `margin-bottom: -2*PAD` 补偿已随 `PAD` 一起删掉）。原来编辑态多一行提示语 +
  一整行落点行，一共 +114px，一进编辑就挤出一条滚动条、退出又消失，整页跟着跳。
  提示语已改成「编辑布局」按钮的 tooltip。
- 块、拖动起点、缩放上限、预测框统一走 `boxOf()` 一处算式 —— 三份实现必然漂移。
- **落位算法**：把被拖的块钉住，其余块先下推、再绕开它上浮。
  不能直接用「纯压实」—— 那样往下拖会被立刻推回原位，表现为拖了没反应。
- 拖动过程中**只移动被拖的那一块**，松手才重排；实时重排会让整页跟着跳，对不准目标。
- 布局存 `localStorage['cd.overview.layout']`，**不进 config.json**：这是界面偏好，
  不需要迁移，也不该被「恢复默认设置」顺手清掉。另给导出/导入（走原生对话框）。
- 布局改动**不进撤销栈**：撤销栈守的是配置，混进界面偏好会让 Ctrl+Z 不可预期。
  同理**总览页不显示顶栏那颗「撤销」按钮**（`section !== 'overview'`）：拖块换位置本来就
  撤不了，按钮摆在那里只会误导；键盘 Ctrl+Z 仍然可用，覆盖状态卡里真正改配置的开关。
- **浮层展开动画**：`.ov-add` / `.ov-format` 共用 `.ov-pop`，入场是
  `translateY(-5px) scale(.97)` → 不动 + 淡入，从锚点那一侧长出来（`transform-origin` 分左右）。
  切换块时 `:key="popover.id"` 换实例，动画会重放。
- **「添加块」菜单挂在按钮身上**：按钮在顶栏（Teleport 到 `#ov-toolbar-slot`），菜单跟着它
  一起 Teleport，包在 `.ov-add-wrap`（`position: relative`）里，以按钮右下角为锚点
  （`top: calc(100% + 6px); right: 0`）。以前菜单写在内容区的 `.ov` 里（`right:0; top:34px`），
  和按钮不在同一个坐标系 —— 会落在网格右上方，看着像错位。
  另外点别处（`.ov-add-wrap` 以外）会把菜单收起来，以前它会一直挂着。

### 块与格式

| 块 | 默认 | 齿轮里的参数 |
| --- | --- | --- |
| `status` 当前显示 | ★ | 显示按钮、密度、日期、天数 |
| `list` 速览 | ★ | 密度、日期、星期、天数 |
| `quick` 常用开关 | ★ | 显示项 |
| `stats` 统计 | ☆ | —（只读数字 + 「查看全部」） |
| `upcoming` 接下来到期 | ☆ | 密度、日期、天数 |
| `hotkey` 快捷键与托盘 | ☆ | —（整卡跳「启动与系统」） |
| `onboarding` 使用引导 | ☆ | —（整卡重开引导） |

- **每个块都能改标题**：`OverviewBlock.title`，浮层顶部一个输入框，留空即回落到默认标题
  （写回 `undefined` 而不是空串，空标题会让块头整片塌掉）。上限 24 字，空白折叠成一个空格。
- **`quick` 的显示项可配**：`OverviewBlock.items: QuickItemId[]`，六个条目
  （桌面卡片 / 总在最前 / 开机自启 / 当天提醒 / 吸附右上角 / 备份与恢复），浮层里多选。
  顺序固定走 `QUICK_ITEMS`，这是「留哪些」不是「怎么排」；至少留一条（最后一条的复选框禁用），
  配成空数组时 `sanitizeItems` 回退成全显示 —— 一个什么都不显示的空壳块没有意义。
  条目文案走 `QUICK_ITEM_LABEL` 一份映射，块和浮层不再各写一遍 key。
- **`caps` 里带 `density` 才有密度控件**：`stats` / `quick` / `hotkey` / `onboarding` 的
  内容根本不随密度变化，以前齿轮里摆着一段点了没反应的「紧凑 / 详细」，现在不出现。
  `stats` 同理不再有「日期样式」（它不参与日期格式化）。
- **静态卡片都有去处**：统计块右下角一格是「查看全部」（不再是「已过去」那条只读数字），
  快捷键块与使用引导块整卡就是按钮（原来是一段说明 + 一颗小按钮，说明比按钮还抢眼）。
  说明文案同步砍短：`hotkey.hint` 只留「显示 / 隐藏桌面卡片」，引导只留一句问句。
- **`status` 的按钮可配**：`OverviewBlock.actions: StatusActionId[]`（`toggle` / `switchItem` /
  `appearance`），浮层里「显示按钮」多选，规则与 `items` 一致：固定顺序、至少留一颗
  （最后一颗的复选框禁用）、空数组 `sanitizeActions` 回退成全部。改完卡片立即重渲染并落盘。
- **格式浮层容量与定位**：固定宽 320px（六组内容都摆得下，三颗分段按钮不换行；各块切换不跳宽）。
  `.ov-format` 是 `position: fixed`，打开后 `nextTick` 量真实尺寸再摆位（量好之前 `visibility: hidden`，
  避免第一帧出现在错处）：横向以齿轮为中心并夹在左右 8px 内；纵向优先向下，下方放不下且上方更宽裕时
  翻到上方；两侧都放不下就选大的一侧，`maxHeight` 截断 + 内部滚动。窗口缩放、内容区滚动（capture
  监听）时按齿轮新位置重摆，不会悬在旧位置。
- **「桌面卡片是否显示」只有一份状态**：`composables/useWidgetVisibility.ts` 模块级 `visible`，
  状态卡与常用开关共用同一个 ref —— 任一处切换立刻处处生效；轮询（1.5s）只跑一条，有消费者才开。
  以前状态卡自己轮询、常用开关把 `config.runtime.widgetVisible` 抄进本地 ref 再不更新，
  两边各说各话；而且 `widgetVisible` 只是期望值，卡片被托盘/快捷键/任务栏关掉它不会变。

- 密度两档（紧凑 / 详细）；格式三组：日期样式（中文 / 短横线 / 只到日）、
  星期（跟随全局 / 显示 / 隐藏）、天数写法（还有 N 天 / N 天 / N）。
- 格式只作用于总览：走 `formatOverviewDate()`，**桌面卡片仍走 `formatDateLabel()`**，
  配置结构与迁移都没动。`scripts/overview-check.cjs` 里有一条断言专门守这个隔离。
- 块设置浮层只在编辑态出现。常态常驻齿轮会把总览弄成第二个设置页。
- `status` 块不可移除：它是总览唯一的「显示/隐藏桌面卡片」入口。

### 备份与恢复

单开一页（`panels/BackupPanel.vue`），两块分区：**设置备份**（导出/导入设置、打开配置文件位置）、
**总览布局**（导出/导入布局、恢复默认布局）。布局不在 config.json 里，所以两种备份分开。
总览「常用开关」块里的按钮只跳转到这一页，不再自己弹保存框。

### 状态必须读真值

`config.runtime.widgetVisible` 是**期望值**：卡片被用户从任务栏关掉之后它仍是 `true`。
状态卡一律走 `window.cd.getWidgetStatus()`（主进程 `isWidgetWindowAlive()` + `isVisible()`），
并在挂载期间每 1.5 秒补一次 —— 可见性没有推送事件。

### 开机自启：读写都要带同一组参数

`src/main/login-item.ts` 是唯一入口（IPC `runtime:setStartAtLogin`、托盘菜单、`hostInfo()` 都走它）。

- **读必须带 `{ path: process.execPath, args: ['--hidden'] }`**：Windows 上不传 `args` 时 Electron 会拿
  Run 键里的命令行与「空参数」严格比对，而写入时带了 `--hidden` → 永远读回 `openAtLogin: false`，
  设置里一开就弹回去（「非开发模式无法开启」的根因）。托盘那边以前还有 `if (!app.isPackaged) return`
  的守卫，开发模式只改配置不回读，所以只有打包后才暴露。
- **值名对齐**：Electron 默认写 Run 值到 AppUserModelId（`com.countingdown.widget`），旧安装器写
  `CountingDown` → 安装时勾了自启、应用里却显示未开启，再开一次登录会启动两次。现在读取两种名字
  都认（`launchItems` 按路径匹配旧名），写入统一写 AppUserModelId，并顺手删掉旧名；安装器也改成
  写同一个名字，安装/卸载都清理旧名。
- 返回值一律是**写入后的注册表真值**（`getStartAtLogin()`），写失败时 UI 跟着真实状态走，不假装开启。

### 验证

`node scripts/overview-check.cjs`（需 Electron 二进制）。覆盖落地页、标题、三块、编辑态、
工具栏是否在顶栏、预测框（存在/尺寸标注/块与框分离）、**编辑态四边各内缩 2px**（`editInset`）、
**全画布网格背景**（`canvas`：铺满内容区宽高、定位贴内容区左上且随滚动、竖线对齐列步距/横线对齐行距、
纵/横贯通；`canvasLines` > 0；无 `.ov-board`、`.ov-block__grip` 为 0）、
网格线居中（`gridCenter`：线坐标 = 网格原点 + k*步距 − gap/2；容器四边到最近线距离相等且 ≥ gap/2；无 `.ov-lines`）、
**滚动条动态计算**（`scrollDynamic`：加块超出视口才出滚动条、删块后滚动条消失且 scrollTop=0、画布高度回到 clientHeight）、
**进出编辑态内容总高与滚动条状态不变**、
**撤销按钮在总览页不出现而在设置页照常**、**导航按钮等宽**、**浮层入场动画**、
**快捷项勾掉即隐藏且落盘**、**块标题改写**、**编辑态真实鼠标点开关无效但卡片可拖**、
**开机自启开关读写往返一致**、**状态卡与常用开关双向同步**、**状态卡按钮可裁剪并落盘**、
**格式浮层翻转/贴边/限高滚动**、
增删块、Alt+方向键、pointer 拖拽、
缩放、格式浮层、日期样式隔离、备份页导出/导入布局、总览跳设置、设置模式文案、返回主界面、
列表页仍可用、1200/1040/960 三档窗口几何零重叠（环境拒绝改窗口尺寸时会显式记 `skipped`）。

> 量测前脚本会注入 `transition/animation: none`：窗口不在前台时 Chromium 会冻结过渡，
> 抓到的是首帧（网格高度停在视图态的值），断言会变成假阳性。验浮层动画前会把它撤掉。
> 「编辑态点开关无效」必须走 `webContents.sendInputEvent` 注入**真实鼠标事件** ——
> `element.click()` 绕过命中测试，`inert` / `pointer-events: none` 挡不住它。
> 事件坐标还要先把卡片 `scrollIntoView`，落在视口外的鼠标事件等于没点。

脚本里把 `dialog.showSaveDialog / showOpenDialog` 直接替掉（同进程内），所以导出/导入
能在无人值守下跑完，不用改产品代码。

布局收敛只有一个入口：`packBlocks()`。新增 / 删除 / 拖拽 / 缩放 / 导入都走它，
规则是「被钉住的块原样落位，其余块先下推、再上浮」。只上浮不拆重叠，导入重叠文件会叠成一团；
钉住的块若也参与压实，拖到哪都会跳回顶部。

> **既有 GUI 脚本的现状**：`ui-check.cjs` / `verify-list.cjs` 等 12 个脚本仍按文字定位
> `.settings-nav__item`，且其中数个在 2026-11 的导航改动后就已经失效（引用了
> `.settings-nav__head-label`、`.settings-nav__group`、「日期与文案」等当前不存在的选择器/文案）。
> 它们需要一次独立的重写，不是本轮的迁移工作。
