import { describe, expect, it, vi } from 'vitest'
import { guardMessage, MAX_SERVER_MESSAGE, safeServerMessage } from './messageGuard'

describe('messageGuard', () => {
  it('blocks 5xx, INTERNAL_ERROR, GENERATION_FAILED, stack traces, and local file paths', () => {
    expect(guardMessage('请稍后重试', { locale: 'zh-CN', status: 500, code: 'INTERNAL_ERROR' })).toBe('serverError')
    expect(guardMessage('失败', { locale: 'zh-CN', status: 400, code: 'GENERATION_FAILED' })).toBe('serverError')
    expect(guardMessage('java.lang.NullPointerException: x', { locale: 'en', status: 400 })).toBe('stack')
    expect(guardMessage('Error at com.mugsun.Foo.bar(Foo.java:10)', { locale: 'en', status: 400 })).toBe('stack')
    expect(guardMessage('Missing /home/alice/project/secret', { locale: 'en', status: 400 })).toBe('stack')
    expect(guardMessage('Cannot read C:\\Users\\admin\\file', { locale: 'en', status: 400 })).toBe('stack')
    expect(guardMessage('Line1\nLine2', { locale: 'en', status: 400 })).toBe('stack')
  })

  it('enforces language consistency and max length', () => {
    expect(guardMessage('   ', { locale: 'zh-CN', status: 400 })).toBe('empty')
    expect(guardMessage('a'.repeat(MAX_SERVER_MESSAGE + 1), { locale: 'en', status: 400 })).toBe('tooLong')
    expect(guardMessage('English only message', { locale: 'zh-CN', status: 400 })).toBe('language')
    expect(guardMessage('中文消息', { locale: 'en', status: 400 })).toBe('language')
    expect(guardMessage('Group ID 格式不正确', { locale: 'zh-CN', status: 400 })).toBeNull()
    expect(guardMessage('Invalid Group ID format.', { locale: 'en', status: 400 })).toBeNull()
  })

  it('logs hidden message to console and returns null', () => {
    const spy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(safeServerMessage('java.lang.RuntimeException: boom', { locale: 'en', status: 400, requestId: '01X' })).toBeNull()
    expect(spy).toHaveBeenCalledOnce()
    spy.mockRestore()
  })
})
