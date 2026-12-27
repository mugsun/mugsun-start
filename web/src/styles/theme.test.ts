import { describe, it, expect } from 'vitest'
import css from './theme.css?raw'

const block = (sel: string) => css.slice(css.indexOf(sel + ' {'), css.indexOf('}', css.indexOf(sel + ' {')))

const sourceRawFiles = import.meta.glob<string>(
  ['../*.{css,ts,vue,svg}', '../**/*.{css,ts,vue,svg}', '!../**/*.test.ts'],
  { query: '?raw', eager: true, import: 'default' }
)
const faviconRawFiles = import.meta.glob<string>('../../public/favicon.svg', {
  query: '?raw',
  eager: true,
  import: 'default'
})

describe('theme tokens', () => {
  it('defines Enterprise Crisp Blue #2B5AE0 light/dark tokens and WCAG danger reds', () => {
    const light = block(':root:root')
    const dark = block('html.dark:root')

    expect(light).toContain('--brand: #2b5ae0;')
    expect(light).toContain('--brand-hover: #214ac2;')
    expect(light).toContain('--brand-active: #1b3da3;')
    expect(light).toContain('--brand-tint: #eff4ff;')
    expect(light).toContain('--bg: #f4f6f9;')
    expect(light).toContain('--surface: #ffffff;')
    expect(light).toContain('--surface-code: #f3f6fb;')
    expect(light).toContain('--el-color-primary: #2b5ae0;')

    expect(dark).toContain('--brand: #3864df;')
    expect(dark).toContain('--brand-hover: #3f6be3;')
    expect(dark).toContain('--brand-active: #2e56c9;')
    expect(dark).toContain('--brand-link: #7ea2f8;')
    expect(dark).toContain('--bg: #0b0d12;')
    expect(dark).toContain('--surface: #141720;')
    expect(dark).toContain('--surface-code: #0e1118;')
    expect(dark).toContain('--el-color-primary: #3864df;')

    for (const v of ['--el-color-danger', '--el-color-error']) {
      expect(light).toContain(`${v}: #c53030;`)
      expect(dark).toContain(`${v}: #f78989;`)
    }
  })

  it('never leaks warm orange or Element Plus default blue anywhere in web/src or favicon.svg', () => {
    const forbidden = ['#b4501c', '#9c4316', '#cf5c24', '#e07840', '#409eff', '#f4ae68', '#ffe2b3']
    const allFiles: Array<[string, string]> = [
      ...Object.entries(sourceRawFiles),
      ...Object.entries(faviconRawFiles)
    ]
    expect(allFiles.length).toBeGreaterThan(20)

    const violations: string[] = []
    for (const [file, content] of allFiles) {
      const lower = content.toLowerCase()
      for (const hex of forbidden) {
        if (lower.includes(hex)) violations.push(`${file} contains ${hex}`)
      }
    }
    expect(violations).toEqual([])
  })

  it('keeps solid primary fill on loading buttons and precision highlight on primary CTA', () => {
    expect(css).toMatch(/\.el-button\.is-loading::before\s*\{[^}]*display:\s*none/)
    expect(css).toContain('inset 0 1px 0 rgba(255, 255, 255, 0.16), 0 1px 2px rgba(43, 90, 224, 0.18)')
  })
})
