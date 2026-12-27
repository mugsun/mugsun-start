import { describe, it, expect } from 'vitest'
import css from './theme.css?raw'

const block = (sel: string) => css.slice(css.indexOf(sel + ' {'), css.indexOf('}', css.indexOf(sel + ' {')))

describe('theme tokens', () => {
  it('keeps Mugsun brand orange and WCAG danger reds in light/dark themes', () => {
    expect(block(':root:root')).toContain('--brand-1: #b4501c;')
    for (const v of ['--el-color-danger', '--el-color-error']) {
      expect(block(':root:root')).toContain(`${v}: #c53030;`)
      expect(block('html.dark:root')).toContain(`${v}: #f78989;`)
    }
  })

  it('never leaks Element Plus default blue', () => {
    expect(css.toLowerCase()).not.toContain('#409eff')
  })

  it('keeps solid primary fill on loading buttons', () => {
    expect(css).toMatch(/\.el-button\.is-loading::before\s*\{[^}]*display:\s*none/)
  })
})
