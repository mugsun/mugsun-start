import type { Locale, LocalizedText } from './types.js';

export function detectLocale(
  langFlag?: string,
  env: NodeJS.ProcessEnv = process.env,
): Locale {
  if (langFlag) {
    const normalized = langFlag.trim().toLowerCase();
    if (normalized === 'en' || normalized.startsWith('en-') || normalized.startsWith('en_')) {
      return 'en';
    }
    if (normalized === 'zh' || normalized.startsWith('zh-') || normalized.startsWith('zh_')) {
      return 'zh';
    }
  }
  const envLang = (env.LC_ALL || env.LC_MESSAGES || env.LANG || '').trim().toLowerCase();
  if (envLang.startsWith('en')) {
    return 'en';
  }
  return 'zh';
}

export function acceptLanguageHeader(locale: Locale): string {
  return locale === 'en' ? 'en-US,en;q=0.9' : 'zh-CN,zh;q=0.9';
}

export function pickText(
  text: LocalizedText | string | null | undefined,
  locale: Locale,
): string {
  if (!text) return '';
  if (typeof text === 'string') return text;
  return text[locale] || text.zh || text.en || '';
}

export function t(locale: Locale, zh: string, en: string): string {
  return locale === 'en' ? en : zh;
}
