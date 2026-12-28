export type SiteTheme = 'dark' | 'light'
export type SiteLocale = 'zh-CN' | 'en'

export const THEME_COOKIE_NAME = 'mugsun_theme'
export const LANG_COOKIE_NAME = 'mugsun_lang'
export const THEME_STORAGE_KEY = 'start-mugsun-theme'
export const LOCALE_STORAGE_KEY = 'start-mugsun-locale'
export const CANONICAL_SITE_ORIGIN = 'https://mugsun.com'

/** 仅在官方主站或子域（mugsun.com / *.mugsun.com）上启用跨子域共享 Cookie 与默认深色主题 */
export function isMugsunProdHost(host: string): boolean {
  const h = host.trim().toLowerCase()
  return h === 'mugsun.com' || h.endsWith('.mugsun.com')
}

/**
 * 解析顶栏主站源地址：
 * 1. 显式配置 VITE_SITE_URL 时优先采用（去掉尾部斜杠）
 * 2. 未配置但运行在 start.mugsun.com 时自动启用 https://mugsun.com
 * 3. localhost / 自托管域名返回空串，降级为简洁「文档」外链
 */
export function resolveSiteOrigin(envSiteUrl?: string, hostname?: string): string {
  const env = (envSiteUrl ?? '').trim()
  if (env) return env.replace(/\/+$/, '')
  const h = (hostname ?? '').trim().toLowerCase()
  if (h === 'start.mugsun.com') return CANONICAL_SITE_ORIGIN
  return ''
}

export function readStorageSafe(key: string): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null
  } catch {
    return null
  }
}

export function writeStorageSafe(key: string, value: string): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(key, value)
  } catch {
    /* ignore */
  }
}

export function readCookie(name: string, cookieStr?: string): string | null {
  const raw = cookieStr ?? (typeof document !== 'undefined' ? document.cookie : '')
  if (!raw) return null
  const prefix = `${name}=`
  for (const part of raw.split(';')) {
    const trimmed = part.trim()
    if (trimmed.startsWith(prefix)) {
      const value = trimmed.slice(prefix.length)
      try {
        return decodeURIComponent(value)
      } catch {
        return value
      }
    }
  }
  return null
}

export function buildSharedCookieString(name: string, value: string): string {
  return `${name}=${encodeURIComponent(value)}; Domain=.mugsun.com; Path=/; Max-Age=31536000; SameSite=Lax; Secure`
}

export function writeSharedCookie(name: string, value: string, host?: string): boolean {
  const h = host ?? (typeof location !== 'undefined' ? location.hostname : '')
  if (!isMugsunProdHost(h)) return false
  if (typeof document !== 'undefined') {
    document.cookie = buildSharedCookieString(name, value)
  }
  return true
}

export function parseThemeValue(raw: string | null | undefined): SiteTheme | null {
  if (raw === 'dark' || raw === 'light') return raw
  return null
}

export function parseLocaleValue(raw: string | null | undefined): SiteLocale | null {
  if (!raw) return null
  const low = raw.trim().toLowerCase()
  if (low === 'en' || low.startsWith('en-')) return 'en'
  if (low === 'zh' || low === 'zh-cn' || low.startsWith('zh-')) return 'zh-CN'
  return null
}

export interface ResolveThemeOptions {
  host?: string
  cookieStr?: string
  storedTheme?: string | null
  prefersDark?: boolean
}

/**
 * 解析初始主题：
 * - 在 *.mugsun.com：cookie mugsun_theme → localStorage['start-mugsun-theme'] → 默认 'dark'
 * - 在 localhost / 自托管：localStorage['start-mugsun-theme'] → prefers-color-scheme
 */
export function resolveInitialTheme(opts: ResolveThemeOptions = {}): SiteTheme {
  const host = opts.host ?? (typeof location !== 'undefined' ? location.hostname : '')
  const prod = isMugsunProdHost(host)
  if (prod) {
    const fromCookie = parseThemeValue(readCookie(THEME_COOKIE_NAME, opts.cookieStr))
    if (fromCookie) return fromCookie
  }
  const storedRaw = opts.storedTheme !== undefined ? opts.storedTheme : readStorageSafe(THEME_STORAGE_KEY)
  const fromStorage = parseThemeValue(storedRaw)
  if (fromStorage) return fromStorage
  if (prod) return 'dark'
  const prefersDark =
    opts.prefersDark !== undefined
      ? opts.prefersDark
      : typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-color-scheme: dark)').matches
        : false
  return prefersDark ? 'dark' : 'light'
}

export interface ResolveLocaleOptions {
  host?: string
  search?: string
  cookieStr?: string
  storedLocale?: string | null
  navigatorLanguage?: string | null
}

/**
 * 解析初始语言：
 * 1. URL query ?lang=en / ?lang=zh-CN（最高优先级，用于主站英文入口跨子域直达）
 * 2. 在 *.mugsun.com 时读 cookie mugsun_lang
 * 3. localStorage['start-mugsun-locale']
 * 4. navigator.language（服务端/无 navigator 默认 zh-CN）
 */
export function resolveInitialLocale(opts: ResolveLocaleOptions = {}): SiteLocale {
  const search = opts.search ?? (typeof location !== 'undefined' ? location.search : '')
  if (search) {
    const fromQuery = parseLocaleValue(new URLSearchParams(search).get('lang'))
    if (fromQuery) return fromQuery
  }
  const host = opts.host ?? (typeof location !== 'undefined' ? location.hostname : '')
  if (isMugsunProdHost(host)) {
    const fromCookie = parseLocaleValue(readCookie(LANG_COOKIE_NAME, opts.cookieStr))
    if (fromCookie) return fromCookie
  }
  const storedRaw = opts.storedLocale !== undefined ? opts.storedLocale : readStorageSafe(LOCALE_STORAGE_KEY)
  const fromStorage = parseLocaleValue(storedRaw)
  if (fromStorage) return fromStorage

  const navLang =
    opts.navigatorLanguage !== undefined
      ? opts.navigatorLanguage
      : typeof navigator !== 'undefined'
        ? navigator.language
        : null
  if (navLang === null) return 'zh-CN'
  return navLang.toLowerCase().startsWith('zh') ? 'zh-CN' : 'en'
}

/** 将历史 docs.mugsun.com 链接规范化为官方主站 mugsun.com，自托管自定义文档域名保持不变 */
export function canonicalizeDocsUrl(url: string): string {
  return url.replace(/^https:\/\/docs\.mugsun\.com(?=\/|$)/i, CANONICAL_SITE_ORIGIN)
}

/** 按当前语言返回规范文档地址（mugsun.com 英文态自动补 /en 前缀） */
export function localizedDocsUrl(url: string, locale: string): string {
  const canonical = canonicalizeDocsUrl(url)
  if (!locale.toLowerCase().startsWith('en')) return canonical
  try {
    const parsed = new URL(canonical)
    if (parsed.origin.toLowerCase() !== CANONICAL_SITE_ORIGIN) return canonical
    if (parsed.pathname === '/en' || parsed.pathname.startsWith('/en/')) return canonical
    parsed.pathname = parsed.pathname === '/' ? '/en/' : `/en${parsed.pathname}`
    return parsed.toString()
  } catch {
    return canonical
  }
}
