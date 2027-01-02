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

describe('Swiss Editorial Specification Sheet theme tokens & anti-AI hygiene', () => {
  it('defines exact docs.mugsun.com 3-color Light/Dark tokens with WCAG AA >= 4.5:1 contrast', () => {
    const light = block(':root:root')
    const dark = block('html.dark:root')

    expect(light).toContain('--bg: #ffffff;')
    expect(light).toContain('--well: #f4f3f0;')
    expect(light).toContain('--ink: #0c0c0c;')
    expect(light).toContain('--faint: #5c5a57;')
    expect(light).toContain('--sun: #f9901f;')
    expect(light).toContain('--sun-pale: #b4501c;')
    expect(light).toContain('--btn-bg: #0c0c0c;')
    expect(light).toContain('--btn-fg: #ffffff;')
    expect(light).toContain('--btn-hover: #3d2a14;')

    expect(dark).toContain('--bg: #070707;')
    expect(dark).toContain('--well: #0e0e10;')
    expect(dark).toContain('--surface-modal: #141416;')
    expect(dark).toContain('--ink: #ffffff;')
    expect(dark).toContain('--sun: #f9901f;')
    expect(dark).toContain('--sun-pale: #ffd9a0;')
    expect(dark).toContain('--btn-bg: #ffffff;')
    expect(dark).toContain('--btn-fg: #0a0a0a;')
    expect(dark).toContain('--btn-hover: #ffe9c9;')

    for (const v of ['--el-color-danger', '--el-color-error']) {
      expect(light).toContain(`${v}: #b42318;`)
      expect(dark).toContain(`${v}: #fca5a5;`)
    }

    // Verify WCAG AA >= 4.5:1 across pure white, warm stone well, pure obsidian, and obsidian modal
    expect(contrastRatio('#5c5a57', '#ffffff')).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio('#5c5a57', '#f4f3f0')).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio('#b4501c', '#ffffff')).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio('#b4501c', '#f4f3f0')).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio('#ffffff', '#0c0c0c')).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio('#0a0a0a', '#ffffff')).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio('#ffd9a0', '#070707')).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio('#ffd9a0', '#141416')).toBeGreaterThanOrEqual(4.5)
  })

  it('does not fade the database region or explanatory copy when storage is optional', () => {
    const db = sourceRawFiles['../components/DatabaseSelector.vue']
    expect(db).toBeDefined()
    expect(db).not.toMatch(/\.is-dimmed[^{]*\{[^}]*opacity\s*:/)
    expect(db).toMatch(/\.db-note\s*\{[^}]*color: var\(--faint\)/)
  })

  it('bans Tailwind blue/slate clichés, Element blue, Arial fallback, half-pixel fonts, and v-html across web/src & favicon', () => {
    const forbiddenHex = [
      '#2b5ae0',
      '#3864df',
      '#7ea2f8',
      '#409eff',
      '#eff4ff',
      '#f4f6f9',
      '#f7f8fa',
      '#0a0d13',
      '#0f1219',
      '#151924'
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
        if (lower.includes(hex)) violations.push(`${file} contains banned AI/blue-slate color ${hex}`)
      }
      if (/\barial\b/i.test(content)) violations.push(`${file} contains Arial fallback`)
      const halfPx = content.match(/font-size:\s*\d+\.\d+px/g)
      if (halfPx) violations.push(`${file} contains half-pixel font-size: ${halfPx.join(', ')}`)
      if (file.endsWith('.vue') && /\bv-html\b/.test(content)) {
        violations.push(`${file} uses forbidden v-html`)
      }
    }
    expect(violations).toEqual([])
  })

  it('uses official Mugsun sunrise SVG mark in favicon.svg (zero corporate blue)', () => {
    const fav = Object.values(faviconRawFiles)[0] ?? ''
    expect(fav).toContain('<svg')
    expect(fav.toLowerCase()).not.toContain('#2b5ae0')
    expect(fav.toLowerCase()).not.toContain('#409eff')
  })
})
