import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, type DownloadProgress, type PrepareGenerateResult } from '@/api'
import { runDownloadFlow } from './download'

const samplePrepared: PrepareGenerateResult = {
  downloadUrl: '/starter.zip?rev=a1b2c3d4e5f6&type=fullstack&artifactId=acme-erp',
  filename: 'acme-erp.zip',
  sizeBytes: 5_242_880,
  fileCount: 1906,
  rev: 'a1b2c3d4e5f6',
  warnings: [],
  nextSteps: { zh: ['unzip acme-erp.zip && cd acme-erp'], en: ['unzip acme-erp.zip && cd acme-erp'] },
  cliCommand: 'npx create-mugsun acme-erp --type fullstack',
  curlCommand: "curl -fSL -o acme-erp.zip 'https://start.mugsun.com/starter.zip?type=fullstack'"
}

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('runDownloadFlow', () => {
  it('triggers instant native <a href download> after prepareGenerate in real API mode without buffering blob', async () => {
    const prepareGenerate = vi.fn().mockResolvedValue(samplePrepared)
    const generate = vi.fn()
    const triggerNativeDownload = vi.fn()
    const triggerBlobDownload = vi.fn()
    const onPrepared = vi.fn()
    const slowStates: boolean[] = []

    const outcome = await runDownloadFlow(
      { projectType: 'fullstack', artifactId: 'acme-erp' },
      'zh-CN',
      {
        api: { prepareGenerate, generate },
        apiBase: '/',
        usingMock: false,
        triggerNativeDownload,
        triggerBlobDownload,
        onPrepared,
        onSlowChange: (v) => slowStates.push(v)
      }
    )

    expect(outcome).toMatchObject({
      mode: 'native',
      filename: 'acme-erp.zip',
      sizeBytes: 5_242_880,
      fileCount: 1906
    })
    expect(prepareGenerate).toHaveBeenCalledTimes(1)
    expect(generate).not.toHaveBeenCalled()
    expect(onPrepared).toHaveBeenCalledWith(samplePrepared)
    expect(triggerNativeDownload).toHaveBeenCalledWith('/starter.zip?rev=a1b2c3d4e5f6&type=fullstack&artifactId=acme-erp', 'acme-erp.zip')
    expect(triggerBlobDownload).not.toHaveBeenCalled()
    expect(slowStates.every((v) => v === false)).toBe(true)
  })

  it('resolves cross-origin apiBase on native download URL', async () => {
    const triggerNativeDownload = vi.fn()
    await runDownloadFlow(
      { projectType: 'fullstack', artifactId: 'acme-erp' },
      'en',
      {
        api: { prepareGenerate: vi.fn().mockResolvedValue(samplePrepared), generate: vi.fn() },
        apiBase: 'https://api.mugsun.com/',
        usingMock: false,
        triggerNativeDownload,
        triggerBlobDownload: vi.fn(),
        onSlowChange: vi.fn()
      }
    )
    expect(triggerNativeDownload).toHaveBeenCalledWith(
      'https://api.mugsun.com/starter.zip?rev=a1b2c3d4e5f6&type=fullstack&artifactId=acme-erp',
      'acme-erp.zip'
    )
  })

  it('propagates 429 RATE_LIMITED and 400 INVALID_PARAMETER from prepareGenerate without starting download', async () => {
    const triggerNativeDownload = vi.fn()
    const triggerBlobDownload = vi.fn()

    await expect(
      runDownloadFlow(
        { projectType: 'fullstack' },
        'zh-CN',
        {
          api: {
            prepareGenerate: vi.fn().mockRejectedValue(new ApiError(429, 'RATE_LIMITED', 'too many', '01RL', [], 5)),
            generate: vi.fn()
          },
          apiBase: '/',
          usingMock: false,
          triggerNativeDownload,
          triggerBlobDownload,
          onSlowChange: vi.fn()
        }
      )
    ).rejects.toMatchObject({ status: 429, code: 'RATE_LIMITED', retryAfter: 5 })

    await expect(
      runDownloadFlow(
        { projectType: 'fullstack' },
        'zh-CN',
        {
          api: {
            prepareGenerate: vi.fn().mockRejectedValue(
              new ApiError(400, 'INVALID_PARAMETER', 'bad', '01BAD', [{ field: 'bizPackage', reason: 'keyword' }])
            ),
            generate: vi.fn()
          },
          apiBase: '/',
          usingMock: false,
          triggerNativeDownload,
          triggerBlobDownload,
          onSlowChange: vi.fn()
        }
      )
    ).rejects.toMatchObject({ status: 400, code: 'INVALID_PARAMETER' })

    expect(triggerNativeDownload).not.toHaveBeenCalled()
    expect(triggerBlobDownload).not.toHaveBeenCalled()
  })

  it('only sets slow while waiting for prepareGenerate (>4s) and clears immediately once prepare responds', async () => {
    vi.useFakeTimers()
    let resolvePrepare!: (v: PrepareGenerateResult) => void
    const preparePromise = new Promise<PrepareGenerateResult>((r) => {
      resolvePrepare = r
    })
    const slowStates: boolean[] = []
    const triggerNativeDownload = vi.fn()

    const flow = runDownloadFlow(
      { projectType: 'fullstack' },
      'zh-CN',
      {
        api: { prepareGenerate: () => preparePromise, generate: vi.fn() },
        apiBase: '/',
        usingMock: false,
        triggerNativeDownload,
        triggerBlobDownload: vi.fn(),
        onSlowChange: (v) => slowStates.push(v)
      }
    )

    vi.advanceTimersByTime(3999)
    expect(slowStates).not.toContain(true)
    vi.advanceTimersByTime(1)
    expect(slowStates).toContain(true)

    resolvePrepare(samplePrepared)
    await flow
    expect(slowStates[slowStates.length - 1]).toBe(false)
    expect(triggerNativeDownload).toHaveBeenCalledTimes(1)
  })

  it('gracefully falls back to POST /starter.zip with ReadableStream progress when prepare returns 404', async () => {
    const progressLog: Array<DownloadProgress | null> = []
    const blob = new Blob(['PK\x03\x04mockzip'], { type: 'application/zip' })
    const triggerNativeDownload = vi.fn()
    const triggerBlobDownload = vi.fn()

    const outcome = await runDownloadFlow(
      { projectType: 'fullstack', artifactId: 'legacy-app' },
      'zh-CN',
      {
        api: {
          prepareGenerate: vi.fn().mockRejectedValue(new ApiError(404, 'NOT_FOUND', 'Not Found', '01OLD')),
          generate: vi.fn().mockImplementation(async (_req, opts) => {
            opts.onProgress?.({ loaded: 512, total: 1024 })
            opts.onProgress?.({ loaded: 1024, total: 1024 })
            return { blob, fileName: 'legacy-app.zip', requestId: '01ZIP' }
          })
        },
        apiBase: '/',
        usingMock: false,
        triggerNativeDownload,
        triggerBlobDownload,
        onSlowChange: vi.fn(),
        onProgress: (p) => progressLog.push(p)
      }
    )

    expect(outcome).toMatchObject({ mode: 'legacy-fallback', filename: 'legacy-app.zip', sizeBytes: blob.size })
    expect(triggerNativeDownload).not.toHaveBeenCalled()
    expect(triggerBlobDownload).toHaveBeenCalledWith(blob, 'legacy-app.zip')
    expect(progressLog).toEqual([null, { loaded: 512, total: 1024 }, { loaded: 1024, total: 1024 }, null])
  })

  it('uses mock blob save after prepareGenerate in Mock mode so offline demo & E2E stay 100% functional', async () => {
    const blob = new Blob(['mock'], { type: 'application/zip' })
    const triggerNativeDownload = vi.fn()
    const triggerBlobDownload = vi.fn()
    const generate = vi.fn().mockResolvedValue({ blob, fileName: 'acme-erp.zip', requestId: '01MOCK' })

    const outcome = await runDownloadFlow(
      { projectType: 'fullstack', artifactId: 'acme-erp' },
      'zh-CN',
      {
        api: { prepareGenerate: vi.fn().mockResolvedValue(samplePrepared), generate },
        apiBase: '',
        usingMock: true,
        triggerNativeDownload,
        triggerBlobDownload,
        onSlowChange: vi.fn()
      }
    )

    expect(outcome.mode).toBe('mock-blob')
    expect(triggerNativeDownload).not.toHaveBeenCalled()
    expect(generate).toHaveBeenCalledTimes(1)
    expect(triggerBlobDownload).toHaveBeenCalledWith(blob, 'acme-erp.zip')
  })
})
