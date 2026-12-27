import { ApiError } from '@/api'
import { safeServerMessage } from './messageGuard'

type T = (key: string, values?: Record<string, unknown>) => string

/**
 * 错误码 → 前端兜底文案（当服务端 message 未通过安全守卫或为空时使用）。
 * 对齐 docs/api-contract.md §8.2 ErrorCode 枚举。
 */
const FALLBACK_KEY: Record<string, string> = {
  UNKNOWN_MODULE: 'bar.unknownModule',
  UNKNOWN_STARTER: 'bar.unknownStarter',
  UNKNOWN_INFRA_SERVICE: 'bar.unknownInfraService',
  UNSUPPORTED_OPTION: 'bar.unsupported',
  INVALID_PARAMETER: 'bar.invalidOther',
  OPTION_NOT_APPLICABLE: 'bar.optionNotApplicable',
  BINARY_FILE_NOT_PREVIEWABLE: 'studio.binaryError',
  FILE_NOT_FOUND: 'studio.notFound',
  TEMPLATE_UNAVAILABLE: 'bar.templateUnavailable'
}

export function generateErrorMessage(e: unknown, t: T, locale: string): string {
  const err = e instanceof ApiError ? e : null
  const id = err?.requestId || '-'
  if (!err) return t('bar.failed', { id })
  if (err.code === 'RATE_LIMITED') {
    return err.retryAfter !== undefined ? t('bar.rateLimited', { s: err.retryAfter }) : t('bar.rateLimitedNoWait')
  }
  if (err.code === 'TIMEOUT') return t('bar.timeout')
  if (err.code === 'NETWORK' || err.code === 'BAD_RESPONSE' || err.status === 0) return t('bar.failed', { id })
  if (err.code === 'INVALID_PARAMETER') return t('bar.invalidOther', { id })
  if (err.code === 'TEMPLATE_UNAVAILABLE') return t('bar.templateUnavailable', { id })
  const msg = safeServerMessage(err.message, { locale, status: err.status, code: err.code, requestId: err.requestId })
  if (msg) return t('bar.serverMessage', { msg, id })
  return t(FALLBACK_KEY[err.code] ?? 'bar.failed', { id })
}
