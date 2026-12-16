import { app } from 'electron'

/**
 * 开机自启的读写。
 *
 * Windows 上有两条容易踩的规则：
 *
 * 1. **读的时候要带写的时候那组参数**。`getLoginItemSettings()` 不传 `args` 时，
 *    会拿运行键里的命令行和「空参数」严格比对；写入时带了 `--hidden`，
 *    于是永远读回 `openAtLogin: false`，设置里一开就弹回去。
 * 2. **值名要对齐**。Electron 默认把 Run 值写在 AppUserModelId 名下
 *    （`com.countingdown.widget`），而 1.3.0 的安装器写在 `CountingDown` 名下。
 *    两边对不上时：安装时勾了自启、应用里却显示未开启；再点一次开就会多出
 *    第二条启动项，登录时启动两次。这里读取时两种都认，写入时统一写到
 *    AppUserModelId，并顺手清掉旧名（安装器侧也同步改成同一个名字）。
 */
export const STARTUP_ARGS = ['--hidden']

/** 1.3.0 及更早的安装器写入的 Run 值名 */
export const LEGACY_STARTUP_NAME = 'CountingDown'

function sameExe(a: string, b: string): boolean {
  if (!a || !b) return false
  return a.replace(/\\/g, '/').toLowerCase() === b.replace(/\\/g, '/').toLowerCase()
}

function loginOptions(): { path: string; args: string[] } {
  return { path: process.execPath, args: [...STARTUP_ARGS] }
}

/** 当前是否真的会开机启动：新名（当前 exe + 参数全对）或旧名（同路径）任一命中 */
export function getStartAtLogin(): boolean {
  try {
    const state = app.getLoginItemSettings(loginOptions())
    if (state.openAtLogin) return true
    return (state.launchItems ?? []).some(
      (item) => item.name === LEGACY_STARTUP_NAME && sameExe(item.path, process.execPath)
    )
  } catch {
    return false
  }
}

/** 设置开机自启，返回写入后的真实状态（让 UI 跟着注册表走，而不是跟着请求走） */
export function setStartAtLogin(enabled: boolean): boolean {
  const next = Boolean(enabled)
  try {
    // 旧名那条无论开关都清掉：留着它，登录时会按它再启动一次
    app.setLoginItemSettings({ openAtLogin: false, name: LEGACY_STARTUP_NAME })
    app.setLoginItemSettings({
      openAtLogin: next,
      path: process.execPath,
      args: [...STARTUP_ARGS]
    })
  } catch {
    /* 写不进去（权限 / 策略）就返回实际状态，避免 UI 假装已经开启 */
  }
  return getStartAtLogin()
}
