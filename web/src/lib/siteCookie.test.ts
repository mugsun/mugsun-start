// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import {
  buildSharedCookieString,
  canonicalizeDocsUrl,
  isMugsunProdHost,
  LANG_COOKIE_NAME,
  localizedDocsUrl,
  parseLocaleValue,
  parseThemeValue,
  readCookie,
  resolveInitialLocale,
  resolveInitialTheme,
  resolveSiteOrigin,
  THEME_COOKIE_NAME,
  writeSharedCookie
} from './siteCookie'

afterEach(() => {
  document.cookie = `${THEME_COOKIE_NAME}=; Max-Age=0; Path=/`
  document.cookie = `${LANG_COOKIE_NAME}=; Max-Age=0; Path=/`
})

describe('siteCookie & cross-subdomain helpers', () => {
  it('detects official mugsun.com / *.mugsun.com hosts strictly without suffix spoofing', () => {
    expect(isMugsunProdHost('mugsun.com')).toBe(true)
    expect(isMugsunProdHost('start.mugsun.com')).toBe(true)
    expect(isMugsunProdHost('DOCS.MUGSUN.COM')).toBe(true)
    expect(isMugsunProdHost('localhost')).toBe(false)
    expect(isMugsunProdHost('127.0.0.1')).toBe(false)
    expect(isMugsunProdHost('fakemugsun.com')).toBe(false)
    expect(isMugsunProdHost('mugsun.com.evil.test')).toBe(false)
    expect(isMugsunProdHost('')).toBe(false)
  })

  it('resolves siteOrigin from VITE_SITE_URL first, then start.mugsun.com auto-enable, else empty fallback', () => {
    expect(resolveSiteOrigin('https://mugsun.com/', 'localhost')).toBe('https://mugsun.com')
    expect(resolveSiteOrigin('  https://portal.acme.internal///  ', 'localhost')).toBe('https://portal.acme.internal')
    expect(resolveSiteOrigin('', 'start.mugsun.com')).toBe('https://mugsun.com')
    expect(resolveSiteOrigin(undefined, 'START.MUGSUN.COM')).toBe('https://mugsun.com')
    expect(resolveSiteOrigin('', 'localhost')).toBe('')
    expect(resolveSiteOrigin(undefined, 'start.acme.internal')).toBe('')
  })

  it('reads cookies cleanly and only writes shared .mugsun.com cookies on prod hosts', () => {
    expect(readCookie('mugsun_theme', 'foo=bar; mugsun_theme=light; mugsun_lang=en')).toBe('light')
    expect(readCookie('mugsun_lang', 'mugsun_lang=zh-CN')).toBe('zh-CN')
    expect(readCookie('missing', 'foo=bar')).toBeNull()

    expect(buildSharedCookieString('mugsun_theme', 'dark')).toBe(
      'mugsun_theme=dark; Domain=.mugsun.com; Path=/; Max-Age=31536000; SameSite=Lax; Secure'
    )
    expect(writeSharedCookie('mugsun_theme', 'dark', 'localhost')).toBe(false)
    expect(writeSharedCookie('mugsun_theme', 'dark', 'start.mugsun.com')).toBe(true)
  })

  it('resolves initial theme: prod uses cookie -> storage -> default dark; non-prod uses storage -> prefers-color-scheme', () => {
    // *.mugsun.com: cookie wins over stale localStorage
    expect(
      resolveInitialTheme({
        host: 'start.mugsun.com',
        cookieStr: 'mugsun_theme=light',
        storedTheme: 'dark',
        prefersDark: true
      })
    ).toBe('light')
    expect(
      resolveInitialTheme({
        host: 'start.mugsun.com',
        cookieStr: 'mugsun_theme=dark',
        storedTheme: 'light',
        prefersDark: false
      })
    ).toBe('dark')
    // *.mugsun.com: falls back to localStorage when cookie missing
    expect(
      resolveInitialTheme({
        host: 'start.mugsun.com',
        cookieStr: '',
        storedTheme: 'light',
        prefersDark: true
      })
    ).toBe('light')
    // *.mugsun.com: defaults to dark (matching mugsun.com docs) even when OS is light
    expect(
      resolveInitialTheme({
        host: 'start.mugsun.com',
        cookieStr: '',
        storedTheme: null,
        prefersDark: false
      })
    ).toBe('dark')
    expect(
      resolveInitialTheme({
        host: 'start.mugsun.com',
        cookieStr: '',
        storedTheme: 'auto',
        prefersDark: false
      })
    ).toBe('dark')

    // localhost / self-host: ignores mugsun_theme cookie, follows storage then prefers-color-scheme
    expect(
      resolveInitialTheme({
        host: 'localhost',
        cookieStr: 'mugsun_theme=dark',
        storedTheme: null,
        prefersDark: false
      })
    ).toBe('light')
    expect(
      resolveInitialTheme({
        host: 'localhost',
        cookieStr: '',
        storedTheme: null,
        prefersDark: true
      })
    ).toBe('dark')
    expect(
      resolveInitialTheme({
        host: 'localhost',
        cookieStr: '',
        storedTheme: 'dark',
        prefersDark: false
      })
    ).toBe('dark')
  })

  it('resolves initial locale: ?lang= query -> prod cookie -> storage -> navigator', () => {
    // ?lang=en wins over everything (cookie + storage + zh navigator)
    expect(
      resolveInitialLocale({
        host: 'start.mugsun.com',
        search: '?lang=en&type=backend',
        cookieStr: 'mugsun_lang=zh-CN',
        storedLocale: 'zh-CN',
        navigatorLanguage: 'zh-CN'
      })
    ).toBe('en')
    expect(
      resolveInitialLocale({
        host: 'localhost',
        search: '?lang=zh-CN',
        storedLocale: 'en',
        navigatorLanguage: 'en-US'
      })
    ).toBe('zh-CN')

    // prod cookie wins over localStorage
    expect(
      resolveInitialLocale({
        host: 'start.mugsun.com',
        search: '',
        cookieStr: 'mugsun_lang=en',
        storedLocale: 'zh-CN',
        navigatorLanguage: 'zh-CN'
      })
    ).toBe('en')

    // localhost ignores cookie and reads localStorage -> navigator
    expect(
      resolveInitialLocale({
        host: 'localhost',
        search: '',
        cookieStr: 'mugsun_lang=en',
        storedLocale: 'zh-CN',
        navigatorLanguage: 'en-US'
      })
    ).toBe('zh-CN')
    expect(
      resolveInitialLocale({
        host: 'localhost',
        search: '',
        cookieStr: '',
        storedLocale: null,
        navigatorLanguage: 'en-US'
      })
    ).toBe('en')
    expect(
      resolveInitialLocale({
        host: 'localhost',
        search: '',
        cookieStr: '',
        storedLocale: null,
        navigatorLanguage: null
      })
    ).toBe('zh-CN')
  })

  it('parses theme/locale values strictly and canonicalizes/localizes docs URLs', () => {
    expect(parseThemeValue('dark')).toBe('dark')
    expect(parseThemeValue('light')).toBe('light')
    expect(parseThemeValue('auto')).toBeNull()
    expect(parseLocaleValue('en')).toBe('en')
    expect(parseLocaleValue('en-US')).toBe('en')
    expect(parseLocaleValue('zh-CN')).toBe('zh-CN')
    expect(parseLocaleValue('fr')).toBeNull()

    expect(canonicalizeDocsUrl('https://docs.mugsun.com/')).toBe('https://mugsun.com/')
    expect(canonicalizeDocsUrl('https://docs.mugsun.com/start/')).toBe('https://mugsun.com/start/')
    expect(canonicalizeDocsUrl('https://docs.acme.internal/start/')).toBe('https://docs.acme.internal/start/')

    expect(localizedDocsUrl('https://docs.mugsun.com/', 'zh-CN')).toBe('https://mugsun.com/')
    expect(localizedDocsUrl('https://docs.mugsun.com/', 'en')).toBe('https://mugsun.com/en/')
    expect(localizedDocsUrl('https://docs.mugsun.com/start/', 'en')).toBe('https://mugsun.com/en/start/')
    expect(localizedDocsUrl('https://mugsun.com/en/start/', 'en')).toBe('https://mugsun.com/en/start/')
    expect(localizedDocsUrl('https://docs.acme.internal/start/', 'en')).toBe('https://docs.acme.internal/start/')
  })
})
