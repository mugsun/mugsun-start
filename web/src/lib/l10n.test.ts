import { describe, expect, it } from 'vitest'
import { formatBytes, loc } from './l10n'

describe('l10n helpers', () => {
  it('resolves localized objects and formats bytes cleanly', () => {
    expect(loc({ zh: '中文', en: 'English' }, 'zh-CN')).toBe('中文')
    expect(loc({ zh: '中文', en: 'English' }, 'en')).toBe('English')
    expect(loc({ zh: '仅中文', en: '' }, 'en')).toBe('仅中文')
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(2048)).toBe('2.0 KB')
    expect(formatBytes(2 * 1024 * 1024)).toBe('2.00 MB')
  })
})
