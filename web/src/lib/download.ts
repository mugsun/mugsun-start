import {
  ApiError,
  isAbort,
  type DownloadProgress,
  type GenerateRequest,
  type OverlayResponse,
  type PrepareGenerateResult,
  type StartApi
} from '@/api'
import { resolveDownloadUrl } from '@/api/http'
import { loadBundles, type BundleCacheOptions, type BundleLoadResult } from './bundleCache'
import { spliceZipInWorker, type SpliceWorkerOptions, type ZipSpliceInput } from './zipSplice'

export const PREPARE_SLOW_MS = 4_000

export function triggerNativeDownload(url: string, filename: string): void {
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.rel = 'noopener'
  a.style.display = 'none'
  document.body.appendChild(a)
  a.click()
  a.remove()
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  triggerNativeDownload(url, filename)
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export type DownloadMode =
  | 'spliced-cached'
  | 'spliced-fetched'
  | 'fallback-native'
  | 'native'
  | 'mock-blob'
  | 'legacy-fallback'

export interface DownloadFlowDeps {
  api: Pick<StartApi, 'prepareGenerate' | 'generate'> & Partial<Pick<StartApi, 'generateOverlay'>>
  apiBase: string
  usingMock: boolean
  triggerNativeDownload?: (url: string, filename: string) => void
  triggerBlobDownload?: (blob: Blob, filename: string) => void
  loadBundlesFn?: (bundles: OverlayResponse['bundles'], options: BundleCacheOptions) => Promise<BundleLoadResult>
  spliceZipFn?: (input: ZipSpliceInput, options?: SpliceWorkerOptions) => Promise<Uint8Array>
  onSlowChange: (slow: boolean) => void
  onProgress?: (progress: DownloadProgress | null) => void
  onPrepared?: (res: PrepareGenerateResult) => void
  onOverlay?: (res: OverlayResponse) => void
  slowDelayMs?: number
}

export interface DownloadOutcome {
  mode: DownloadMode
  filename: string
  sizeBytes: number | null
  fileCount: number | null
  spliceMs?: number
  prepared?: PrepareGenerateResult
  overlay?: OverlayResponse
}

function isOverlayEndpointUnavailable(e: unknown): boolean {
  if (!(e instanceof ApiError)) return false
  return e.status === 404 || e.status === 405 || e.status === 501 || e.code === 'BAD_RESPONSE'
}

/**
 * 统一下载编排（边缘静态分片 + 增量补丁 + 浏览器 Web Worker 秒拼 + 100% 优雅回退）：
 * 1. 优先调用 POST /api/v1/generate/overlay（~20ms；400/429/503 等业务或限流错误直接透传，不吞错）；
 * 2. 命中 Cache API 基础分片（或无分片）时，Web Worker <50ms 原始字节直拼并立刻 Blob 保存；
 * 3. 首次缓存未命中时，并发流式拉取基础分片并实时回报字节进度，SHA-256 校验落盘后 <50ms 拼出保存；
 * 4. 若 overlay 返回 404/不可用、或 SHA-256 校验失败、或基础分片/Worker/浏览器异常，
 *    无缝静默回退至 fallbackDownloadUrl（或 prepare → 原生 GET /starter.zip → POST /starter.zip）。
 */
export async function runDownloadFlow(
  req: GenerateRequest,
  locale: string,
  deps: DownloadFlowDeps
): Promise<DownloadOutcome> {
  const fireNative = deps.triggerNativeDownload ?? triggerNativeDownload
  const fireBlob = deps.triggerBlobDownload ?? triggerBlobDownload
  const bundleLoader = deps.loadBundlesFn ?? loadBundles
  const splicer = deps.spliceZipFn ?? spliceZipInWorker

  deps.onSlowChange(false)
  deps.onProgress?.(null)

  // 1. 优先尝试 overlay 秒拼协议
  let overlay: OverlayResponse | null = null
  if (typeof deps.api.generateOverlay === 'function') {
    const slowTimer = setTimeout(() => deps.onSlowChange(true), deps.slowDelayMs ?? PREPARE_SLOW_MS)
    try {
      overlay = await deps.api.generateOverlay(req, { locale })
    } catch (e) {
      if (!isOverlayEndpointUnavailable(e)) {
        throw e
      }
    } finally {
      clearTimeout(slowTimer)
      deps.onSlowChange(false)
    }
  }

  try {
    if (overlay) {
      deps.onOverlay?.(overlay)

      // 2. 尝试本地基础分片缓存 + Web Worker 原始字节秒拼
      try {
        const bundleRes = await bundleLoader(overlay.bundles, {
          apiBase: deps.apiBase,
          onProgress: (p) => {
            deps.onProgress?.({ loaded: p.loaded, total: p.total, phase: 'bundles' })
          }
        })

        if (bundleRes.fetchedFromNetwork) {
          deps.onProgress?.({
            loaded: bundleRes.downloadedBytes,
            total: bundleRes.downloadedBytes,
            phase: 'splicing'
          })
        }

        const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now()
        const zipBytes = await splicer(
          {
            rootDir: overlay.rootDir,
            bundles: bundleRes.bundles.map((b) => ({ id: b.id, prefix: b.prefix, bytes: b.bytes })),
            keepEntries: overlay.keepEntries,
            overlayFiles: overlay.overlayFiles
          },
          { transferInputs: true }
        )
        const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now()
        const spliceMs = Math.round((t1 - t0) * 10) / 10

        const blob = new Blob([zipBytes as BlobPart], { type: 'application/zip' })
        fireBlob(blob, overlay.filename)

        return {
          mode: bundleRes.fetchedFromNetwork ? 'spliced-fetched' : 'spliced-cached',
          filename: overlay.filename,
          sizeBytes: blob.size,
          fileCount: overlay.fileCount,
          spliceMs,
          overlay
        }
      } catch (spliceErr) {
        if (isAbort(spliceErr)) throw spliceErr
        deps.onProgress?.(null)

        // 3. 无缝静默回退至 fallbackDownloadUrl（绝不让用户下载失败）
        if (!deps.usingMock && overlay.fallbackDownloadUrl) {
          try {
            const resolvedFallback = resolveDownloadUrl(deps.apiBase, overlay.fallbackDownloadUrl)
            fireNative(resolvedFallback, overlay.filename)
            return {
              mode: 'fallback-native',
              filename: overlay.filename,
              sizeBytes: overlay.sizeBytes,
              fileCount: overlay.fileCount,
              overlay
            }
          } catch {
            /* fallbackDownloadUrl 无效时落入 prepareGenerate 兜底 */
          }
        } else if (deps.usingMock) {
          const r = await deps.api.generate(req, { locale })
          const filename = overlay.filename || r.fileName
          fireBlob(r.blob, filename)
          return {
            mode: 'mock-blob',
            filename,
            sizeBytes: r.blob.size > 0 ? r.blob.size : overlay.sizeBytes,
            fileCount: overlay.fileCount,
            overlay
          }
        }
      }
    }

    // 4. overlay 不可用（404/旧版服务端）或无可用 fallbackDownloadUrl：回退至 prepare → 原生 GET /starter.zip
    let prepared: PrepareGenerateResult | null = null
    const prepTimer = setTimeout(() => deps.onSlowChange(true), deps.slowDelayMs ?? PREPARE_SLOW_MS)
    try {
      prepared = await deps.api.prepareGenerate(req, { locale })
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 404)) {
        throw e
      }
    } finally {
      clearTimeout(prepTimer)
      deps.onSlowChange(false)
    }

    if (prepared) {
      deps.onPrepared?.(prepared)
      if (!deps.usingMock) {
        const resolvedUrl = resolveDownloadUrl(deps.apiBase, prepared.downloadUrl)
        fireNative(resolvedUrl, prepared.filename)
        return {
          mode: 'native',
          filename: prepared.filename,
          sizeBytes: prepared.sizeBytes,
          fileCount: prepared.fileCount,
          prepared
        }
      }
      const r = await deps.api.generate(req, { locale })
      const filename = prepared.filename || r.fileName
      fireBlob(r.blob, filename)
      return {
        mode: 'mock-blob',
        filename,
        sizeBytes: prepared.sizeBytes > 0 ? prepared.sizeBytes : r.blob.size,
        fileCount: prepared.fileCount,
        prepared
      }
    }

    // 5. 最终兜底：旧版服务端 prepare 也返回 404 时回退到流式 POST /starter.zip
    const r = await deps.api.generate(req, {
      locale,
      onProgress: (p) => deps.onProgress?.({ ...p, phase: 'legacy' })
    })
    fireBlob(r.blob, r.fileName)
    return {
      mode: 'legacy-fallback',
      filename: r.fileName,
      sizeBytes: r.blob.size,
      fileCount: null
    }
  } finally {
    deps.onProgress?.(null)
  }
}
