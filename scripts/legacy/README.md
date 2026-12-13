# scripts/legacy —— 已归档的验证脚本

这 14 个脚本在 **2026-12 的「主界面 / 设置」双模式重构之前**就已经失效，不是被那次重构弄坏的。

## 证据

| 脚本 | 引用的东西 | 实际情况 |
| --- | --- | --- |
| `ui-check.cjs` | `.settings-nav__head-label`、「日期与文案」 | 这类名在当前源码里从来不存在（真实类名 `.settings-nav__head`），文案也在 2026-11-20 的 i18n 改动里换过 |
| `verify-list.cjs` | `.settings-nav__group`、`.preview-wrap` | 模板用的是 `.settings-nav__section`，预览栏早已删除 |
| `appearance-check.cjs` | `[data-cd-advanced]`、`.settings-preview` → `.settings-rail` | 两个选择器都不存在；「完整参数」现在是 `el-button` 文本切换 |
| `drag-check.cjs` / `overlap-check.cjs` / `visual-audit.cjs` | 按文字点导航（「行为」「布局」「日期与文案」） | 这些页面名早已改成「窗口」「文案与显示」，随后又改成「桌面与窗口」「卡片文字」 |

时间线：`ui-check.cjs` 最后修改 2026-10-25，`i18n/index.ts` 改于 2026-11-20。脚本落后源码近一个月，
之后又经历双模式重构 —— 它们不是「需要迁移」，而是「需要重写」。

## 替代品

| 主题 | 新脚本 |
| --- | --- |
| 双模式导航、标题、搜索、返回 | `scripts/nav-check.cjs` |
| 总览网格、编辑态、拖拽/缩放/增删、格式、导入导出 | `scripts/overview-check.cjs` |
| 外观页结构与「完整参数」 | `scripts/appearance-page-check.cjs` |
| 预设页与套用 | `scripts/preset-page-check.cjs` |
| 列表页与单项编辑 | `scripts/list-editor-check.cjs` |

新脚本一律：

- 按 `data-nav="<SectionId>"` 定位导航，不按文字；
- 用 `webContents.getURL()` 区分窗口，不按标题（主界面标题就叫「倒数日」，与组件窗口同名）；
- 等条件而不是等固定毫秒（`waitFor`），新建这类要过 IPC 往返的路径尤其需要。

## 这里的脚本还有用吗

有，作为**历史断言清单**：里面记录过很多今天仍然成立的行为（单位字不受显示模式限制、
窗口销毁后能叫回来、预设三个来源的写入范围、吸顶预览、控件零重叠……）。
要恢复其中某一条，按当前 DOM 重写进新脚本，别直接跑旧文件。

运行注意：本机若 `ELECTRON_RUN_AS_NODE=1`，`require('electron')` 拿到的是路径字符串而不是模块，
需要用 `env -u ELECTRON_RUN_AS_NODE ./node_modules/electron/dist/electron.exe scripts/xxx.cjs`。
