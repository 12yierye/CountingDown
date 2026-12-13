/**
 * 总览块的取数与文案。
 *
 * 所有块共用这一份，避免每个块自己算一遍天数、又各自决定「还有 N 天」怎么写。
 * 块的 format 覆盖只影响**这里**的输出，桌面卡片走 `formatDateLabel`，互不干扰。
 */
import type { CountdownItem } from '@shared/types'
import { computeCountdown, formatOverviewDate, resolveTarget } from '@shared/defaults'
import type { OverviewBlock } from '@/settings/overviewLayout'

export interface BlockCountdown {
  state: 'future' | 'today' | 'past'
  /** 未来为正、过去为负 */
  days: number
  absDays: number
  dateLabel: string
}

export function computeBlockView(
  item: CountdownItem,
  block: OverviewBlock | undefined,
  language: string
): BlockCountdown {
  const target = resolveTarget(item.target)
  const result = computeCountdown(target)
  const format = block?.format ?? {}
  return {
    state: result.state,
    days: result.days,
    absDays: Math.abs(result.days),
    dateLabel: formatOverviewDate(
      target,
      result.effective,
      language,
      format.dateStyle ?? 'zh',
      format.weekday !== 'hide'
    )
  }
}

type Translate = (key: string, named?: Record<string, unknown>) => string

/**
 * 天数文案。
 *   phrase —— 与列表页一致的「还有 128 天 / 就在今天 / 已过去 3 天」
 *   number —— 「128 天」
 *   bare   —— 光秃秃的数字，给大字号状态卡用
 */
export function daysText(view: BlockCountdown, block: OverviewBlock | undefined, t: Translate): string {
  const style = block?.format?.daysStyle ?? 'phrase'
  if (style === 'bare') return String(view.absDays)
  if (style === 'number') return t('overview.unitDays', { days: view.absDays })
  if (view.state === 'today') return t('list.today')
  if (view.state === 'past') return t('list.passed', { days: view.absDays })
  return t('list.future', { days: view.days })
}
