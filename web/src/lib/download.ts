import { ApiError, type DownloadProgress, type GenerateRequest, type PrepareGenerateResult, type StartApi } from '@/api'
import { resolveDownloadUrl } from '@/api/http'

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

export interface DownloadFlowDeps {
  api: Pick<StartApi, 'prepareGenerate' | 'generate'>
  apiBase: string
  usingMock: boolean
  triggerNativeDownload?: (url: string, filename: string) => void
  triggerBlobDownload?: (blob: Blob, filename: string) => void
  onSlowChange: (slow: boolean) => void
  onProgress?: (progress: DownloadProgress | null) => void
  onPrepared?: (res: PrepareGenerateResult) => void
  slowDelayMs?: number
}

export interface DownloadOutcome {
  mode: 'native' | 'mock-blob' | 'legacy-fallback'
  filename: string
  sizeBytes: number | null
  fileCount: number | null
  prepared?: PrepareGenerateResult
}

/**
 * 统一下载编排：
 * 1. 先调用极轻预检 POST /api/v1/generate/prepare（slowTimer 仅覆盖等待预检返回的 4 秒阈值，拿到响应立即清掉）；
 * 2. 真实 API 模式下拿到 200 后立刻触发隐藏 <a href download> 弹出浏览器原生下载条（零 JS 内存缓冲）；
 * 3. Mock 模式下预检通过后再拉取 mock blob 触发保存，完整支持全部 ?mock= 故障注入与纯前端 E2E；
 * 4. 若服务端返回 404（旧版后端无预检端点），自动优雅回退到带 ReadableStream 进度回调的 POST /starter.zip。
 */
export async function runDownloadFlow(
  req: GenerateRequest,
  locale: string,
  deps: DownloadFlowDeps
): Promise<DownloadOutcome> {
  const fireNative = deps.triggerNativeDownload ?? triggerNativeDownload
  const fireBlob = deps.triggerBlobDownload ?? triggerBlobDownload

  deps.onSlowChange(false)
  deps.onProgress?.(null)

  let prepared: PrepareGenerateResult | null = null
  const slowTimer = setTimeout(() => deps.onSlowChange(true), deps.slowDelayMs ?? PREPARE_SLOW_MS)
  try {
    prepared = await deps.api.prepareGenerate(req, { locale })
  } catch (e) {
    if (!(e instanceof ApiError && e.status === 404)) {
      throw e
    }
  } finally {
    clearTimeout(slowTimer)
    deps.onSlowChange(false)
  }

  try {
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

    // 优雅兜底：旧版服务端返回 404 时自动回退到带 ReadableStream 进度回调的 POST /starter.zip
    const r = await deps.api.generate(req, {
      locale,
      onProgress: (p) => deps.onProgress?.(p)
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
