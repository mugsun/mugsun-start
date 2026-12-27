import { describe, it, expect, vi } from 'vitest'
import {
  acceptLanguage,
  compactRequest,
  createHttpApi,
  downloadFileName,
  isAbort,
  parseContentDisposition,
  parseRetryAfter,
  type FetchLike
} from './http'
import { ApiError } from './types'

describe('http helpers', () => {
  it('normalizes Accept-Language', () => {
    expect(acceptLanguage('zh-CN')).toBe('zh')
    expect(acceptLanguage('en')).toBe('en')
    expect(acceptLanguage('en-US')).toBe('en')
  })

  it('preserves explicit empty starters array while removing empty strings', () => {
    const out = compactRequest({
      projectType: 'starter-service',
      groupId: 'com.acme',
      artifactId: 'billing',
      bizPackage: '',
      modules: [],
      starters: [],
      deliveryOptions: { dockerCompose: false, dockerfile: true, githubCi: true }
    })
    expect(out.starters).toEqual([])
    expect(out.modules).toBeUndefined()
    expect(out.bizPackage).toBeUndefined()
    expect(out.deliveryOptions).toEqual({ dockerCompose: false, dockerfile: true, githubCi: true })
  })

  it('parses Retry-After and Content-Disposition safely', () => {
    expect(parseRetryAfter('5')).toBe(5)
    expect(parseRetryAfter('invalid')).toBeUndefined()
    expect(parseContentDisposition(`attachment; filename="demo.zip"; filename*=UTF-8''acme-erp.zip`)).toBe('acme-erp.zip')
    expect(parseContentDisposition(`attachment; filename="a/b\\c.zip"`)).toBe('a_b_c.zip')
    expect(downloadFileName(null, { baseDir: 'my-app', artifactId: 'demo' })).toBe('my-app.zip')
    expect(downloadFileName(null, { appOptions: { appSlug: 'shop-app' } })).toBe('shop-app.zip')
  })

  it('supports same-origin "/" base URL and JSON POST for preview, previewFile, and generate', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = []
    const fetchStub: FetchLike = async (url, init) => {
      calls.push({ url, init })
      if (url === '/api/v1/preview/file') {
        return new Response(
          JSON.stringify({ requestId: '01REQ', path: 'pom.xml', language: 'xml', content: '<project/>', truncated: false, sizeBytes: 10 }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      }
      if (url === '/starter.zip') {
        return new Response('PK...', {
          status: 200,
          headers: { 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="acme.zip"', 'X-Request-Id': '01ZIP' }
        })
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } })
    }

    const client = createHttpApi('/', fetchStub)
    const file = await client.previewFile({ projectType: 'starter-service', starters: ['web'] }, 'pom.xml', { locale: 'en' })
    expect(file.path).toBe('pom.xml')
    expect(calls[0].url).toBe('/api/v1/preview/file')
    expect(new Headers(calls[0].init?.headers).get('Accept-Language')).toBe('en')

    const zip = await client.generate({ projectType: 'fullstack', artifactId: 'acme', baseDir: 'acme' }, { locale: 'zh-CN' })
    expect(zip.fileName).toBe('acme.zip')
    expect(zip.requestId).toBe('01ZIP')
    expect(calls[1].url).toBe('/starter.zip')
    expect(new Headers(calls[1].init?.headers).get('Content-Type')).toBe('application/json')
  })

  it('maps 429 Retry-After and non-zip Content-Type to ApiError', async () => {
    const rateLimited = createHttpApi('http://localhost:8090', async () =>
      new Response(JSON.stringify({ code: 'RATE_LIMITED', message: 'slow down', requestId: '01RL', details: [] }), {
        status: 429,
        headers: { 'Content-Type': 'application/json', 'Retry-After': '7' }
      })
    )
    await expect(rateLimited.preview({ projectType: 'fullstack' }, { locale: 'en' })).rejects.toMatchObject({
      status: 429,
      code: 'RATE_LIMITED',
      retryAfter: 7,
      requestId: '01RL'
    })

    const badZip = createHttpApi('http://localhost:8090', async () =>
      new Response('<html>oops</html>', { status: 200, headers: { 'Content-Type': 'text/html', 'X-Request-Id': '01BAD' } })
    )
    await expect(badZip.generate({ projectType: 'fullstack' }, { locale: 'en' })).rejects.toBeInstanceOf(ApiError)
  })

  it('aborts cleanly on external AbortSignal and times out on slow responses', async () => {
    const slowFetch: FetchLike = (_u, init) =>
      new Promise((_res, rej) => {
        init?.signal?.addEventListener('abort', () => rej(new DOMException('Aborted', 'AbortError')))
      })
    const client = createHttpApi('http://localhost:8090', slowFetch)
    const ctrl = new AbortController()
    const p = client.getMetadata({ locale: 'zh-CN', signal: ctrl.signal })
    ctrl.abort()
    await expect(p).rejects.toSatisfy((e: unknown) => isAbort(e))

    vi.useFakeTimers()
    const tp = client.getMetadata({ locale: 'zh-CN', timeoutMs: 50 })
    vi.advanceTimersByTime(60)
    await expect(tp).rejects.toMatchObject({ code: 'TIMEOUT' })
    vi.useRealTimers()
  })
})
