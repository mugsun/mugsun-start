import { createI18n } from 'vue-i18n'
import zh from './zh'
import en from './en'
import {
  LANG_COOKIE_NAME,
  LOCALE_STORAGE_KEY,
  parseLocaleValue,
  resolveInitialLocale,
  writeSharedCookie,
  writeStorageSafe
} from '@/lib/siteCookie'

export type Locale = 'zh-CN' | 'en'

function initial(): Locale {
  const resolved = resolveInitialLocale()
  if (typeof location !== 'undefined' && location.search) {
    const fromQuery = parseLocaleValue(new URLSearchParams(location.search).get('lang'))
    if (fromQuery) {
      writeStorageSafe(LOCALE_STORAGE_KEY, fromQuery)
      writeSharedCookie(LANG_COOKIE_NAME, fromQuery)
    }
  }
  return resolved
}

export const i18n = createI18n({
  legacy: false,
  locale: initial(),
  fallbackLocale: 'zh-CN',
  messages: { 'zh-CN': zh, en }
})

export function setLocale(l: Locale) {
  i18n.global.locale.value = l
  if (typeof document !== 'undefined') document.documentElement.lang = l
  writeStorageSafe(LOCALE_STORAGE_KEY, l)
  writeSharedCookie(LANG_COOKIE_NAME, l)
  // 若用户手切语言且 URL 仍带 ?lang=...，顺手清除该参数避免刷新回退
  try {
    if (typeof location !== 'undefined' && typeof history !== 'undefined' && location.search) {
      const qs = new URLSearchParams(location.search)
      if (qs.has('lang')) {
        qs.delete('lang')
        const nextQuery = qs.toString()
        const nextUrl = `${location.pathname}${nextQuery ? `?${nextQuery}` : ''}${location.hash}`
        history.replaceState(null, '', nextUrl)
      }
    }
  } catch {
    /* ignore */
  }
}
