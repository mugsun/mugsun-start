// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BOOT_ERROR_CSS, bootstrap } from './bootstrap'
import indexHtml from '../index.html?raw'
import { API_BASE_MISSING_MESSAGE, resolveApiMode } from './api/mode'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.documentElement.className = ''
})

describe('bootstrap', () => {
  it('displays API_BASE_MISSING_MESSAGE as plain text when boot fails', async () => {
    document.body.innerHTML = '<div id="app"></div>'
    const root = document.getElementById('app')!
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await bootstrap(root, async () => {
      resolveApiMode({ production: true })
    })
    const alert = root.querySelector('[role="alert"]')!
    expect(alert).not.toBeNull()
    expect(alert.textContent).toBe(API_BASE_MISSING_MESSAGE)
  })

  it('inserts error via textContent without parsing HTML', async () => {
    document.body.innerHTML = '<div id="app"></div>'
    const root = document.getElementById('app')!
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await bootstrap(root, async () => {
      throw new Error('<img src=x onerror=alert(1)>')
    })
    expect(root.querySelector('img')).toBeNull()
    expect(root.textContent).toBe('<img src=x onerror=alert(1)>')
  })

  it('injects docs.mugsun.com 3-color boot error CSS once and aligns with index.html anti-FOUC script', async () => {
    const match = /<script>([\s\S]*?)<\/script>/.exec(indexHtml)
    expect(match).not.toBeNull()
    const runPrePaint = (host: string, cookie: string, stored: string | null, prefersDark: boolean) => {
      document.documentElement.className = ''
      document.head.innerHTML = '<meta name="theme-color" content="#ffffff" />'
      if (stored === null) localStorage.removeItem('start-mugsun-theme')
      else localStorage.setItem('start-mugsun-theme', stored)
      const fn = new Function('location', 'document', 'localStorage', 'matchMedia', match![1])
      const fakeDoc = {
        cookie,
        documentElement: document.documentElement,
        querySelector: (s: string) => document.querySelector(s)
      }
      fn({ hostname: host }, fakeDoc, localStorage, () => ({ matches: prefersDark }))
    }

    // 1. localhost reads localStorage dark
    runPrePaint('localhost', '', 'dark', false)
    expect(document.documentElement.classList.contains('dark')).toBe(true)
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe('#070707')

    // 2. start.mugsun.com defaults to dark even when OS prefers light (matches mugsun.com docs)
    runPrePaint('start.mugsun.com', '', null, false)
    expect(document.documentElement.classList.contains('dark')).toBe(true)

    // 3. start.mugsun.com cookie light overrides stale localStorage dark
    runPrePaint('start.mugsun.com', 'mugsun_theme=light', 'dark', true)
    expect(document.documentElement.classList.contains('dark')).toBe(false)
    expect(document.documentElement.classList.contains('light')).toBe(true)

    // 4. start.mugsun.com cookie dark overrides stale localStorage light
    runPrePaint('start.mugsun.com', 'foo=1; mugsun_theme=dark', 'light', false)
    expect(document.documentElement.classList.contains('dark')).toBe(true)

    document.head.innerHTML = ''
    document.body.innerHTML = '<div id="app"></div>'
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await bootstrap(document.getElementById('app'), async () => {
      throw new Error('boom')
    })
    expect(document.head.querySelectorAll('style#boot-error-style')).toHaveLength(1)
    expect(document.getElementById('boot-error-style')!.textContent).toBe(BOOT_ERROR_CSS)
    expect(BOOT_ERROR_CSS).toContain('#f4f3f0')
    expect(BOOT_ERROR_CSS).toContain('#070707')
    expect(BOOT_ERROR_CSS).toContain('#b4501c')
    expect(BOOT_ERROR_CSS).toContain('#f9901f')
  })
})
