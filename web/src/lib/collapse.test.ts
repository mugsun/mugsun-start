import { describe, expect, it } from 'vitest'
import { canCollapse, COLLAPSED_COUNT, visibleAlwaysOn } from './collapse'
import { formatBytes, loc } from './l10n'

describe('collapse and l10n helpers', () => {
  it('collapses always-on modules only on compact viewports when exceeding threshold', () => {
    const list = [1, 2, 3, 4, 5, 6]
    expect(canCollapse(6, true)).toBe(true)
    expect(canCollapse(6, false)).toBe(false)
    expect(visibleAlwaysOn(list, true, false)).toHaveLength(COLLAPSED_COUNT)
    expect(visibleAlwaysOn(list, true, true)).toHaveLength(6)
  })

  it('resolves localized objects and formats bytes cleanly', () => {
    expect(loc({ zh: '中文', en: 'English' }, 'zh-CN')).toBe('中文')
    expect(loc({ zh: '中文', en: 'English' }, 'en')).toBe('English')
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(2048)).toBe('2.0 KB')
    expect(formatBytes(2 * 1024 * 1024)).toBe('2.00 MB')
  })
})
