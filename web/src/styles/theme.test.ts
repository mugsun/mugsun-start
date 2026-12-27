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

function relativeLuminance(hex: string): number {
  const clean = hex.replace('#', '')
  const r = parseInt(clean.slice(0, 2), 16) / 255
  const g = parseInt(clean.slice(2, 4), 16) / 255
  const b = parseInt(clean.slice(4, 6), 16) / 255
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

function contrastRatio(fg: string, bg: string): number {
  const l1 = relativeLuminance(fg)
  const l2 = relativeLuminance(bg)
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
}

describe('Studio theme tokens & hygiene', () => {
  it('defines Live-Artifact Split Studio Light/Dark tokens with WCAG AA >= 4.5:1 text contrast', () => {
    const light = block(':root:root')
    const dark = block('html.dark:root')

    expect(light).toContain('--brand: #2b5ae0;')
    expect(light).toContain('--brand-accent: #2b5ae0;')
    expect(light).toContain('--bg: #ffffff;')
    expect(light).toContain('--bg-rail: #f7f8fa;')
    expect(light).toContain('--bg-popover: #ffffff;')
    expect(light).toContain('--switch-thumb-off: #ffffff;')
    expect(light).toContain('--border: #e4e7ec;')
    expect(light).toContain('--text-1: #0f172a;')
    expect(light).toContain('--text-2: #475569;')
    expect(light).toContain('--text-3: #5c6c82;')
    expect(light).toContain('--el-color-primary: #2b5ae0;')

    expect(dark).toContain('--brand: #3864df;')
    expect(dark).toContain('--brand-accent: #7ea2f8;')
    expect(dark).toContain('--bg: #0a0d13;')
    expect(dark).toContain('--bg-rail: #0f1219;')
    expect(dark).toContain('--bg-popover: #151924;')
    expect(dark).toContain('--switch-thumb-off: #94a3b8;')
    expect(dark).toContain('--border: rgba(255, 255, 255, 0.10);')
    expect(dark).toContain('--text-1: #f1f5f9;')
    expect(dark).toContain('--text-2: #94a3b8;')
    expect(dark).toContain('--text-3: #8091a9;')
    expect(dark).toContain('--code-gutter: #74859e;')
    expect(dark).toContain('--el-color-primary: #3864df;')

    for (const v of ['--el-color-danger', '--el-color-error']) {
      expect(light).toContain(`${v}: #c53030;`)
      expect(dark).toContain(`${v}: #f78989;`)
    }

    // Verify WCAG AA >= 4.5:1 on both rail and code canvas surfaces in Light and Dark modes (including dark line numbers)
    expect(contrastRatio('#5c6c82', '#f7f8fa')).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio('#5c6c82', '#ffffff')).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio('#8091a9', '#0f1219')).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio('#8091a9', '#0a0d13')).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio('#74859e', '#0a0d13')).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio('#ffffff', '#2b5ae0')).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio('#ffffff', '#3864df')).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio('#7ea2f8', '#0f1219')).toBeGreaterThanOrEqual(4.5)
  })

  it('never leaks legacy warm orange, Element blue, admin gray #f4f6f9, or dead CSS aliases', () => {
    const forbiddenHex = [
      '#b4501c',
      '#9c4316',
      '#cf5c24',
      '#e07840',
      '#409eff',
      '#f4ae68',
      '#ffe2b3',
      '#f4f6f9',
      '#eff4ff',
      '#0b0d12'
    ]
    const forbiddenTokens = [
      '--bg-page',
      '--bg-surface',
      '--card-bg',
      '--surface-code',
      '--brand-tint',
      '--grid-dot',
      '--text-primary',
      '--text-regular',
      '--text-secondary',
      '--text-muted',
      '--border-subtle',
      '--border-default'
    ]
    const allFiles: Array<[string, string]> = [
      ...Object.entries(sourceRawFiles),
      ...Object.entries(faviconRawFiles)
    ]
    expect(allFiles.length).toBeGreaterThan(20)

    const violations: string[] = []
    for (const [file, content] of allFiles) {
      const lower = content.toLowerCase()
      for (const hex of forbiddenHex) {
        if (lower.includes(hex)) violations.push(`${file} contains ${hex}`)
      }
      for (const tok of forbiddenTokens) {
        if (content.includes(tok)) violations.push(`${file} contains legacy token ${tok}`)
      }
      if (/\barial\b/i.test(content)) violations.push(`${file} contains Arial fallback`)
      const halfPx = content.match(/font-size:\s*\d+\.\d+px/g)
      if (halfPx) violations.push(`${file} contains half-pixel font-size: ${halfPx.join(', ')}`)
    }
    expect(violations).toEqual([])
  })

  it('keeps solid primary fill on loading buttons and zero drop shadows on primary CTA', () => {
    expect(css).toMatch(/\.el-button\.is-loading::before\s*\{[^}]*display:\s*none/)
    expect(css).not.toContain('0 1px 2px rgba(43, 90, 224')
  })
})
