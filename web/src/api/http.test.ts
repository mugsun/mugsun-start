import { describe, it, expect, vi } from 'vitest'
import {
  acceptLanguage,
  compactRequest,
  createHttpApi,
  downloadFileName,
  isAbort,
  parseContentDisposition,
  parseRetryAfter,
  resolveDownloadUrl,
  type FetchLike
} from './http'
import { ApiError } from './types'

describe('http helpers', () => {
  it('normalizes Accept-Language', () => {
    expect(acceptLanguage('zh-CN')).toBe('zh')
    expect(acceptLanguage('en')).toBe('en')
    expect(acceptLanguage('en-US')).toBe('en')
  })

  it('preserves explicit empty starters array and non-empty infraServices while removing empty arrays/strings', () => {
    const out = compactRequest({
      projectType: 'starter-service',
      groupId: 'com.acme',
      artifactId: 'billing',
      bizPackage: '',
      modules: [],
      starters: [],
      infraServices: [],
      deliveryOptions: { dockerCompose: false, dockerfile: true, githubCi: true }
    })
    expect(out.starters).toEqual([])
    expect(out.modules).toBeUndefined()
    expect(out.infraServices).toBeUndefined()
    expect(out.bizPackage).toBeUndefined()
    expect(out.deliveryOptions).toEqual({ dockerCompose: false, dockerfile: true, githubCi: true })

    const withInfra = compactRequest({
      projectType: 'fullstack',
      infraServices: ['minio', 'powerjob']
    })
    expect(withInfra.infraServices).toEqual(['minio', 'powerjob'])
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

  it('distinguishes blank and omitted API bases in outgoing preview and download JSON', async () => {
    const bodies: unknown[] = []
    const client = createHttpApi('/', async (url, init) => {
      bodies.push(JSON.parse(String(init?.body)))
      if (url === '/starter.zip') {
        return new Response('v1', { headers: { 'Content-Type': 'application/zip' } })
      }
      return Response.json({})
    })
    const req = { projectType: 'mobile-app', appOptions: { apiBaseUrl: '', companyName: '' } }
    const options = { locale: 'en' }
    await client.preview(req, options)
    await client.previewFile(req, 'v1', options)
    await client.generate(req, options)
    await client.preview({ projectType: req.projectType, appOptions: {} }, options)
    const expected = { projectType: req.projectType, appOptions: { apiBaseUrl: '' } }
    expect(bodies).toStrictEqual([expected, { request: expected, path: 'v1' }, expected, { projectType: req.projectType }])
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

  it('resolves prepare downloadUrl safely and rejects unsafe URL schemes', () => {
    expect(resolveDownloadUrl('/', '/starter.zip?rev=abc123&type=fullstack')).toBe('/starter.zip?rev=abc123&type=fullstack')
    expect(resolveDownloadUrl('', '/starter.zip?rev=abc123')).toBe('/starter.zip?rev=abc123')
    expect(resolveDownloadUrl('https://start.mugsun.com/', '/starter.zip?rev=abc123')).toBe('https://start.mugsun.com/starter.zip?rev=abc123')
    expect(resolveDownloadUrl('https://start.mugsun.com', 'starter.zip?rev=abc123')).toBe('https://start.mugsun.com/starter.zip?rev=abc123')
    expect(resolveDownloadUrl('/', 'https://cdn.mugsun.com/starter.zip?rev=abc123')).toBe('https://cdn.mugsun.com/starter.zip?rev=abc123')
    expect(() => resolveDownloadUrl('/', 'javascript:alert(1)')).toThrow(ApiError)
    expect(() => resolveDownloadUrl('/', '//evil.example/starter.zip')).toThrow(ApiError)
    expect(() => resolveDownloadUrl('/', '')).toThrow(ApiError)
  })

  it('calls POST /api/v1/generate/prepare and streams progress in generate() fallback', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = []
    const fetchStub: FetchLike = async (url, init) => {
      calls.push({ url, init })
      if (url === '/api/v1/generate/prepare') {
        return new Response(
          JSON.stringify({
            downloadUrl: '/starter.zip?rev=deadbeef0001&type=fullstack',
            filename: 'acme-erp.zip',
            sizeBytes: 5_242_880,
            fileCount: 1906,
            rev: 'deadbeef0001',
            warnings: [],
            nextSteps: { zh: ['unzip acme-erp.zip'], en: ['unzip acme-erp.zip'] },
            cliCommand: 'npx create-mugsun acme-erp',
            curlCommand: "curl -fSL -o acme-erp.zip 'https://start.mugsun.com/starter.zip?type=fullstack'"
          }),
          { status: 200, headers: { 'Content-Type': 'application/json', 'X-Request-Id': '01PREP' } }
        )
      }
      if (url === '/starter.zip') {
        const chunk1 = new Uint8Array([80, 75, 3, 4])
        const chunk2 = new Uint8Array([1, 2, 3, 4, 5, 6])
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(chunk1)
            controller.enqueue(chunk2)
            controller.close()
          }
        })
        return new Response(stream, {
          status: 200,
          headers: {
            'Content-Type': 'application/zip',
            'Content-Length': '10',
            'Content-Disposition': 'attachment; filename="acme-erp.zip"',
            'X-Request-Id': '01STREAM'
          }
        })
      }
      return new Response('not found', { status: 404 })
    }

    const client = createHttpApi('/', fetchStub)
    const prep = await client.prepareGenerate({ projectType: 'fullstack', artifactId: 'acme-erp' }, { locale: 'zh-CN' })
    expect(prep.filename).toBe('acme-erp.zip')
    expect(prep.sizeBytes).toBe(5_242_880)
    expect(prep.requestId).toBe('01PREP')
    expect(calls[0].url).toBe('/api/v1/generate/prepare')
    expect(new Headers(calls[0].init?.headers).get('Accept-Language')).toBe('zh')

    const progressEvents: Array<{ loaded: number; total: number | null }> = []
    const zip = await client.generate(
      { projectType: 'fullstack', artifactId: 'acme-erp' },
      { locale: 'zh-CN', onProgress: (p) => progressEvents.push(p) }
    )
    expect(zip.fileName).toBe('acme-erp.zip')
    expect(zip.blob.size).toBe(10)
    expect(progressEvents).toEqual([
      { loaded: 0, total: 10 },
      { loaded: 4, total: 10 },
      { loaded: 10, total: 10 }
    ])
  })

  it('calls POST /api/v1/generate/overlay and rejects malformed overlay payload with BAD_RESPONSE', async () => {
    const okClient = createHttpApi('/', async (url, init) => {
      expect(url).toBe('/api/v1/generate/overlay')
      expect(init?.method).toBe('POST')
      return new Response(
        JSON.stringify({
          requestId: '01OVL',
          filename: 'demo.zip',
          rootDir: 'demo',
          rev: 'rev123',
          fallbackDownloadUrl: '/starter.zip?rev=rev123',
          sizeBytes: 4096,
          fileCount: 2,
          warnings: [],
          nextSteps: { zh: ['unzip demo.zip'], en: ['unzip demo.zip'] },
          cliCommand: 'npx create-mugsun demo',
          curlCommand: 'curl -fSL -o demo.zip https://start.mugsun.com/starter.zip',
          bundles: [{ id: 'boot', url: '/api/v1/bundles/boot/rev123.zip', sha256: 'a'.repeat(64), sizeBytes: 2048, prefix: '' }],
          keepEntries: { boot: ['mvnw'] },
          overlayFiles: [{ path: 'README.md', contentBase64: 'SGVsbG8=', executable: false }]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json', 'X-Request-Id': '01OVL' } }
      )
    })

    const ovl = await okClient.generateOverlay({ projectType: 'backend', artifactId: 'demo' }, { locale: 'zh-CN' })
    expect(ovl.rootDir).toBe('demo')
    expect(ovl.bundles).toHaveLength(1)
    expect(ovl.overlayFiles).toHaveLength(1)

    const badClient = createHttpApi('/', async () =>
      new Response(JSON.stringify({ filename: 'demo.zip' }), { status: 200, headers: { 'Content-Type': 'application/json' } })
    )
    await expect(badClient.generateOverlay({ projectType: 'backend' }, { locale: 'en' })).rejects.toMatchObject({
      code: 'BAD_RESPONSE'
    })
  })
})

it('preserves an explicitly blank mobile API base while omitting empty optional fields', () => {
  for (const projectType of ['mobile-app', 'fullstack']) {
    const appOptions = { apiBaseUrl: '', companyName: '', contactEmail: undefined, cleanDemo: false }
    expect(compactRequest({ projectType, appOptions }).appOptions).toEqual({ apiBaseUrl: '', cleanDemo: false })
  }
})
