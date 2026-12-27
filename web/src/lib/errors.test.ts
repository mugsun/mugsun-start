import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/api'
import { generateErrorMessage } from './errors'

const t = (key: string, values?: Record<string, unknown>) => `${key}:${JSON.stringify(values ?? {})}`

describe('generateErrorMessage', () => {
  it('handles RATE_LIMITED, TIMEOUT, NETWORK, TEMPLATE_UNAVAILABLE, and safe server messages', () => {
    expect(generateErrorMessage(new ApiError(429, 'RATE_LIMITED', '', '01A', [], 5), t, 'zh-CN')).toContain('bar.rateLimited')
    expect(generateErrorMessage(new ApiError(0, 'TIMEOUT', 'Timeout'), t, 'zh-CN')).toContain('bar.timeout')
    expect(generateErrorMessage(new ApiError(503, 'TEMPLATE_UNAVAILABLE', '', '01B'), t, 'zh-CN')).toContain('bar.templateUnavailable')
    expect(generateErrorMessage(new ApiError(400, 'UNKNOWN_STARTER', '未知 Starter', '01C'), t, 'zh-CN')).toContain('bar.serverMessage')

    const spy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(generateErrorMessage(new ApiError(400, 'UNKNOWN_MODULE', 'java.lang.Exception', '01D'), t, 'zh-CN')).toContain('bar.unknownModule')
    spy.mockRestore()
  })
})
