import { describe, expect, it } from 'vitest'
import { DEFAULT_MODULE_ICON, moduleIcon, projectTypeIcon } from './moduleIcons'

describe('moduleIcons', () => {
  it('resolves known icons and falls back cleanly for unknown keys', () => {
    expect(moduleIcon('map')).not.toBe(DEFAULT_MODULE_ICON)
    expect(moduleIcon('ai')).not.toBe(DEFAULT_MODULE_ICON)
    expect(moduleIcon('unknown-key')).toBe(DEFAULT_MODULE_ICON)
    expect(projectTypeIcon('fullstack')).not.toBe(DEFAULT_MODULE_ICON)
    expect(projectTypeIcon('mobile-app')).not.toBe(DEFAULT_MODULE_ICON)
    expect(projectTypeIcon('other')).toBe(DEFAULT_MODULE_ICON)
  })
})
