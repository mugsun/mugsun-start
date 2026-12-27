import type { L10n } from '@/api'

/** 取当前语言文案；对象缺项时回退到另一种语言；纯字符串原样返回 */
export function loc(v: L10n | string | undefined | null, locale: string): string {
  if (v == null) return ''
  if (typeof v === 'string') return v
  const zh = locale.toLowerCase().startsWith('zh')
  return (zh ? v.zh || v.en : v.en || v.zh) ?? ''
}

/** 将字节数格式化为紧凑可读字符串（B / KB / MB） */
export function formatBytes(bytes: number | undefined | null): string {
  if (bytes == null || !Number.isFinite(bytes) || bytes < 0) return '0 B'
  if (bytes < 1024) return `${Math.round(bytes)} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}
