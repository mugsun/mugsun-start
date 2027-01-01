import { afterEach, describe, expect, it, vi } from 'vitest'
import { unzipSync } from 'fflate'
import { ApiError, type DownloadProgress, type OverlayResponse, type PrepareGenerateResult } from '@/api'
import { createHttpApi } from '@/api/http'
import { MOCK_BASE, mockFetch, setMockMode } from '@/api/mock'
import { BundleIntegrityError } from './bundleCache'
import { runDownloadFlow } from './download'
import { ZipSpliceError, bytesToBase64, parseZipDirectory, UNIX_MODE_EXEC } from './zipSplice'

const enc = new TextEncoder()
const dec = new TextDecoder()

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

const sampleOverlay: OverlayResponse = {
  requestId: '01OVL',
  filename: 'acme-erp.zip',
  rootDir: 'acme-erp',
  rev: 'a1b2c3d4e5f6',
  fallbackDownloadUrl: '/starter.zip?rev=a1b2c3d4e5f6&type=fullstack&artifactId=acme-erp',
  sizeBytes: 4_500_000,
  fileCount: 1715,
  warnings: [],
  nextSteps: { zh: ['unzip acme-erp.zip && cd acme-erp'], en: ['unzip acme-erp.zip && cd acme-erp'] },
  cliCommand: 'npx create-mugsun acme-erp --type fullstack',
  curlCommand: "curl -fSL -o acme-erp.zip 'https://start.mugsun.com/starter.zip?type=fullstack'",
  bundles: [
    {
      id: 'boot',
      url: '/api/v1/bundles/boot/a1b2c3d4e5f6.zip',
      sha256: 'a'.repeat(64),
      sizeBytes: 2_500_000,
      prefix: 'backend'
    }
  ],
  keepEntries: {},
  overlayFiles: [
    { path: 'README.md', contentBase64: bytesToBase64(enc.encode('# Acme ERP\n')), executable: false },
    { path: 'backend/mvnw', contentBase64: bytesToBase64(enc.encode('#!/bin/sh\necho ok\n')), executable: true }
  ]
}

afterEach(() => {
  setMockMode(null)
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('runDownloadFlow (overlay splice + graceful fallback)', () => {
  it('splices locally from cached bundles (mode=spliced-cached) and triggers valid ZIP Blob save', async () => {
    const savedBlobs: Array<{ blob: Blob; filename: string }> = []
    const triggerNativeDownload = vi.fn()
    const generateOverlay = vi.fn().mockResolvedValue({ ...sampleOverlay, bundles: [], keepEntries: {} })
    const prepareGenerate = vi.fn()

    const outcome = await runDownloadFlow(
      { projectType: 'starter-service', artifactId: 'acme-erp' },
      'zh-CN',
      {
        api: { generateOverlay, prepareGenerate, generate: vi.fn() },
        apiBase: '/',
        usingMock: false,
        triggerNativeDownload,
        triggerBlobDownload: (blob, filename) => savedBlobs.push({ blob, filename }),
        onSlowChange: vi.fn()
      }
    )

    expect(outcome.mode).toBe('spliced-cached')
    expect(outcome.filename).toBe('acme-erp.zip')
    expect(outcome.fileCount).toBe(1715)
    expect(prepareGenerate).not.toHaveBeenCalled()
    expect(triggerNativeDownload).not.toHaveBeenCalled()
    expect(savedBlobs).toHaveLength(1)

    const bytes = new Uint8Array(await savedBlobs[0].blob.arrayBuffer())
    const files = unzipSync(bytes)
    expect(dec.decode(files['acme-erp/README.md'])).toBe('# Acme ERP\n')
    expect(parseZipDirectory(bytes).entries.get('acme-erp/backend/mvnw')?.externalAttr).toBe(UNIX_MODE_EXEC)
  })

  it('reports live base-bundle cache progress on first-time cache miss (mode=spliced-fetched)', async () => {
    const progressLog: Array<DownloadProgress | null> = []
    const savedBlobs: Blob[] = []

    const outcome = await runDownloadFlow(
      { projectType: 'fullstack', artifactId: 'acme-erp' },
      'zh-CN',
      {
        api: {
          generateOverlay: vi.fn().mockResolvedValue(sampleOverlay),
          prepareGenerate: vi.fn(),
          generate: vi.fn()
        },
        apiBase: '/',
        usingMock: false,
        loadBundlesFn: vi.fn().mockImplementation(async (_bundles, opts) => {
          opts.onProgress?.({ loaded: 2_100_000, total: 4_500_000, fromCache: false })
          opts.onProgress?.({ loaded: 4_500_000, total: 4_500_000, fromCache: false })
          return { bundles: [], fetchedFromNetwork: true, downloadedBytes: 4_500_000 }
        }),
        triggerNativeDownload: vi.fn(),
        triggerBlobDownload: (b) => savedBlobs.push(b),
        onSlowChange: vi.fn(),
        onProgress: (p) => progressLog.push(p)
      }
    )

    expect(outcome.mode).toBe('spliced-fetched')
    expect(savedBlobs).toHaveLength(1)
    expect(progressLog).toEqual([
      null,
      { loaded: 2_100_000, total: 4_500_000, phase: 'bundles' },
      { loaded: 4_500_000, total: 4_500_000, phase: 'bundles' },
      { loaded: 4_500_000, total: 4_500_000, phase: 'splicing' },
      null
    ])
  })

  it('silently falls back to fallbackDownloadUrl on SHA-256 mismatch or Web Worker / ZIP64 splice error', async () => {
    const triggerNativeDownload = vi.fn()
    const triggerBlobDownload = vi.fn()

    // 1. SHA-256 篡改
    const shaFallback = await runDownloadFlow(
      { projectType: 'fullstack', artifactId: 'acme-erp' },
      'zh-CN',
      {
        api: {
          generateOverlay: vi.fn().mockResolvedValue(sampleOverlay),
          prepareGenerate: vi.fn(),
          generate: vi.fn()
        },
        apiBase: 'https://start.mugsun.com/',
        usingMock: false,
        loadBundlesFn: vi.fn().mockRejectedValue(new BundleIntegrityError('boot', 'a'.repeat(64), 'b'.repeat(64))),
        triggerNativeDownload,
        triggerBlobDownload,
        onSlowChange: vi.fn()
      }
    )

    expect(shaFallback.mode).toBe('fallback-native')
    expect(triggerNativeDownload).toHaveBeenCalledWith(
      'https://start.mugsun.com/starter.zip?rev=a1b2c3d4e5f6&type=fullstack&artifactId=acme-erp',
      'acme-erp.zip'
    )
    expect(triggerBlobDownload).not.toHaveBeenCalled()

    // 2. Worker / ZIP64 异常
    triggerNativeDownload.mockClear()
    const workerFallback = await runDownloadFlow(
      { projectType: 'fullstack', artifactId: 'acme-erp' },
      'zh-CN',
      {
        api: {
          generateOverlay: vi.fn().mockResolvedValue(sampleOverlay),
          prepareGenerate: vi.fn(),
          generate: vi.fn()
        },
        apiBase: '/',
        usingMock: false,
        loadBundlesFn: vi.fn().mockResolvedValue({ bundles: [], fetchedFromNetwork: false, downloadedBytes: 0 }),
        spliceZipFn: vi.fn().mockRejectedValue(new ZipSpliceError('ZIP64_UNSUPPORTED', 'zip64')),
        triggerNativeDownload,
        triggerBlobDownload,
        onSlowChange: vi.fn()
      }
    )

    expect(workerFallback.mode).toBe('fallback-native')
    expect(triggerNativeDownload).toHaveBeenCalledWith(
      '/starter.zip?rev=a1b2c3d4e5f6&type=fullstack&artifactId=acme-erp',
      'acme-erp.zip'
    )
  })

  it('gracefully falls back to prepareGenerate -> native GET when overlay returns 404', async () => {
    const generateOverlay = vi.fn().mockRejectedValue(new ApiError(404, 'NOT_FOUND', 'Not Found', '01NOOVL'))
    const prepareGenerate = vi.fn().mockResolvedValue(samplePrepared)
    const triggerNativeDownload = vi.fn()
    const onPrepared = vi.fn()

    const outcome = await runDownloadFlow(
      { projectType: 'fullstack', artifactId: 'acme-erp' },
      'zh-CN',
      {
        api: { generateOverlay, prepareGenerate, generate: vi.fn() },
        apiBase: '/',
        usingMock: false,
        triggerNativeDownload,
        triggerBlobDownload: vi.fn(),
        onPrepared,
        onSlowChange: vi.fn()
      }
    )

    expect(outcome).toMatchObject({ mode: 'native', filename: 'acme-erp.zip', sizeBytes: 5_242_880 })
    expect(onPrepared).toHaveBeenCalledWith(samplePrepared)
    expect(triggerNativeDownload).toHaveBeenCalledWith(samplePrepared.downloadUrl, 'acme-erp.zip')
  })

  it('propagates 429 RATE_LIMITED, 400 INVALID_PARAMETER, and 503 TEMPLATE_UNAVAILABLE from overlay without fallback', async () => {
    const prepareGenerate = vi.fn()
    const triggerNativeDownload = vi.fn()
    const triggerBlobDownload = vi.fn()

    for (const err of [
      new ApiError(429, 'RATE_LIMITED', 'too many', '01RL', [], 5),
      new ApiError(400, 'INVALID_PARAMETER', 'bad', '01BAD', [{ field: 'bizPackage', reason: 'keyword' }]),
      new ApiError(503, 'TEMPLATE_UNAVAILABLE', 'snapshot missing', '01UNAV')
    ]) {
      await expect(
        runDownloadFlow(
          { projectType: 'fullstack' },
          'zh-CN',
          {
            api: { generateOverlay: vi.fn().mockRejectedValue(err), prepareGenerate, generate: vi.fn() },
            apiBase: '/',
            usingMock: false,
            triggerNativeDownload,
            triggerBlobDownload,
            onSlowChange: vi.fn()
          }
        )
      ).rejects.toMatchObject({ status: err.status, code: err.code })
    }

    expect(prepareGenerate).not.toHaveBeenCalled()
    expect(triggerNativeDownload).not.toHaveBeenCalled()
    expect(triggerBlobDownload).not.toHaveBeenCalled()
  })

  it('only sets slow while waiting for generateOverlay (>4s) and clears immediately once overlay responds', async () => {
    vi.useFakeTimers()
    let resolveOverlay!: (v: OverlayResponse) => void
    const overlayPromise = new Promise<OverlayResponse>((r) => {
      resolveOverlay = r
    })
    const slowStates: boolean[] = []
    const triggerBlobDownload = vi.fn()

    const flow = runDownloadFlow(
      { projectType: 'starter-service' },
      'zh-CN',
      {
        api: { generateOverlay: () => overlayPromise, prepareGenerate: vi.fn(), generate: vi.fn() },
        apiBase: '/',
        usingMock: false,
        triggerNativeDownload: vi.fn(),
        triggerBlobDownload,
        onSlowChange: (v) => slowStates.push(v)
      }
    )

    vi.advanceTimersByTime(3999)
    expect(slowStates).not.toContain(true)
    vi.advanceTimersByTime(1)
    expect(slowStates).toContain(true)

    resolveOverlay({ ...sampleOverlay, bundles: [], keepEntries: {} })
    await flow
    expect(slowStates[slowStates.length - 1]).toBe(false)
    expect(triggerBlobDownload).toHaveBeenCalledTimes(1)
  })

  it('gracefully falls back to POST /starter.zip with ReadableStream progress when both overlay and prepare return 404', async () => {
    const progressLog: Array<DownloadProgress | null> = []
    const blob = new Blob(['PK\x03\x04mockzip'], { type: 'application/zip' })
    const triggerNativeDownload = vi.fn()
    const triggerBlobDownload = vi.fn()

    const outcome = await runDownloadFlow(
      { projectType: 'fullstack', artifactId: 'legacy-app' },
      'zh-CN',
      {
        api: {
          generateOverlay: vi.fn().mockRejectedValue(new ApiError(404, 'NOT_FOUND', 'Not Found', '01NOOVL')),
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
    expect(progressLog).toEqual([
      null,
      { loaded: 512, total: 1024, phase: 'legacy' },
      { loaded: 1024, total: 1024, phase: 'legacy' },
      null
    ])
  })

  it('runs real spliceZip in Mock mode via POST /api/v1/generate/overlay and outputs a genuine unzippable ZIP', async () => {
    const mockApi = createHttpApi(MOCK_BASE, mockFetch)
    const saved: Array<{ blob: Blob; filename: string }> = []

    const outcome = await runDownloadFlow(
      { projectType: 'fullstack', groupId: 'com.acme', artifactId: 'acme-erp', baseDir: 'acme-erp', database: 'postgresql' },
      'zh-CN',
      {
        api: mockApi,
        apiBase: '',
        usingMock: true,
        triggerNativeDownload: vi.fn(),
        triggerBlobDownload: (blob, filename) => saved.push({ blob, filename }),
        onSlowChange: vi.fn()
      }
    )

    expect(outcome.mode).toBe('spliced-cached')
    expect(outcome.filename).toBe('acme-erp.zip')
    expect(saved).toHaveLength(1)

    const bytes = new Uint8Array(await saved[0].blob.arrayBuffer())
    const extracted = unzipSync(bytes)
    expect(dec.decode(extracted['acme-erp/README.md'])).toContain('acme-erp')
    expect(dec.decode(extracted['acme-erp/backend/pom.xml'])).toContain('<module>acme-erp-biz</module>')
    expect(dec.decode(extracted['acme-erp/backend/acme-erp-biz/pom.xml'])).toContain('<groupId>com.acme</groupId>')
    expect(parseZipDirectory(bytes).entries.get('acme-erp/backend/mvnw')?.externalAttr).toBe(UNIX_MODE_EXEC)
  })
})
