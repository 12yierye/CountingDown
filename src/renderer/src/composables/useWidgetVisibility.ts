import { onBeforeUnmount, onMounted, ref } from 'vue'
import type { Ref } from 'vue'

/**
 * 总览里「桌面卡片是否显示」的唯一状态源。
 *
 * 状态卡与常用开关都能切换它，以前两边各存各的：
 *   - 状态卡自己每 2 秒轮询一次 `getWidgetStatus()`，慢半拍；
 *   - 常用开关在 setup 里把 `config.runtime.widgetVisible` 抄进一个本地 ref，之后再没更新过。
 * 于是在一边切换，另一边纹丝不动。而且 `widgetVisible` 只是「期望值」：卡片被托盘、
 * 快捷键或任务栏关掉之后，配置里仍然是 true，只有 `getWidgetStatus()` 的运行时真值作准。
 *
 * 现在模块级只留这一份 `visible`：两个块共用同一个 ref，任一处切换立刻处处生效；
 * 轮询也只跑一条，有消费者才开、全部卸载就停。
 */
const POLL_MS = 1500

const visible = ref(true)
let timer: ReturnType<typeof setInterval> | null = null
let consumers = 0

async function refresh(): Promise<void> {
  try {
    const status = await window.cd.getWidgetStatus()
    visible.value = status.visible
  } catch {
    /* 主进程正在退出 / 窗口关闭中：保留上一次的值，别把卡片误画成已隐藏 */
  }
}

export function useWidgetVisibility(): {
  visible: Ref<boolean>
  refresh: () => Promise<void>
  setVisible: (next: boolean) => Promise<boolean>
} {
  onMounted(() => {
    consumers += 1
    if (!timer) {
      void refresh()
      timer = setInterval(() => void refresh(), POLL_MS)
    }
  })

  onBeforeUnmount(() => {
    consumers = Math.max(0, consumers - 1)
    if (!consumers && timer) {
      clearInterval(timer)
      timer = null
    }
  })

  return {
    visible,
    refresh,
    async setVisible(next: boolean): Promise<boolean> {
      // 主进程返回的是切换后的真实可见性（预览期间不允许隐藏时会返回 true）
      const result = await window.cd.setWidgetVisible(next)
      visible.value = result
      return result
    }
  }
}
