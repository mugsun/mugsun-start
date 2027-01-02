import type {
  CallOptions,
  DownloadProgress,
  ErrorBody,
  GenerateOptions,
  GenerateRequest,
  GenerateResult,
  Metadata,
  OverlayResponse,
  PrepareGenerateResult,
  PreviewFileResult,
  PreviewResult,
  StartApi
} from './types'
import { ApiError } from './types'

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>

export const TIMEOUT = {
  metadata: 10_000,
  preview: 15_000,
  previewFile: 10_000,
  overlay: 15_000,
  prepare: 15_000,
  generate: 60_000
}

export const isAbort = (e: unknown) => e instanceof DOMException && e.name === 'AbortError'

/** zh-CN → zh，其余 → en（与 docs/api-contract.md §1 Accept-Language 约定一致） */
export const acceptLanguage = (locale: string) => (locale.toLowerCase().startsWith('zh') ? 'zh' : 'en')

/**
 * 规范化请求体：保留显式传入的布尔值与 starters 空数组（starter-service 显式空 starters 允许仅带核心工具），
 * 去掉 undefined / null / 空字符串（appOptions 内保留非空字段与显式 boolean）。
 */
export function compactRequest(req: GenerateRequest): GenerateRequest {
  const out: GenerateRequest = { projectType: req.projectType }
  const copyStr = (k: 'groupId' | 'artifactId' | 'name' | 'description' | 'packageName' | 'bizPackage' | 'version' | 'baseDir' | 'database') => {
    const v = req[k]
    if (typeof v === 'string' && v !== '') out[k] = v
  }
  copyStr('groupId')
  copyStr('artifactId')
  copyStr('name')
  copyStr('description')
  copyStr('packageName')
  copyStr('bizPackage')
  copyStr('version')
  copyStr('baseDir')
  copyStr('database')

  if (Array.isArray(req.modules) && req.modules.length > 0) out.modules = [...req.modules]
  if (Array.isArray(req.starters)) out.starters = [...req.starters]
  if (Array.isArray(req.infraServices) && req.infraServices.length > 0) out.infraServices = [...req.infraServices]
  if (typeof req.includeApp === 'boolean') out.includeApp = req.includeApp

  if (req.appOptions) {
    const app: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(req.appOptions)) {
      if (v === undefined || v === null || (v === '' && k !== 'apiBaseUrl')) continue
      app[k] = v
    }
    if (Object.keys(app).length > 0) out.appOptions = app
  }
  if (req.deliveryOptions) {
    const del: Record<string, boolean> = {}
    for (const [k, v] of Object.entries(req.deliveryOptions)) {
      if (typeof v === 'boolean') del[k] = v
    }
    if (Object.keys(del).length > 0) out.deliveryOptions = del
  }
  return out
}

/** 转为 JSON 请求体 */
export const toJsonBody = (req: GenerateRequest) => JSON.stringify(compactRequest(req))

/** Retry-After：后端只发整数秒；非法值返回 undefined，界面走默认提示 */
export function parseRetryAfter(v: string | null): number | undefined {
  const s = v?.trim() ?? ''
  return /^\d{1,6}$/.test(s) ? Number(s) : undefined
}

/** Content-Disposition 文件名：优先 filename*（RFC 5987），否则 filename */
export function parseContentDisposition(v: string | null): string | undefined {
  if (!v) return undefined
  const star = /filename\*\s*=\s*([^']*)'[^']*'([^;]+)/i.exec(v)
  const safe = (n: string | undefined) => (n ? n.replace(/[/\\]/g, '_') : undefined)
  if (star) {
    try {
      return safe(decodeURIComponent(star[2].trim().replace(/^"|"$/g, '')))
    } catch {
      /* 落到 filename */
    }
  }
  const plain = /filename\s*=\s*("([^"]*)"|[^;]+)/i.exec(v)
  return safe(plain ? (plain[2] ?? plain[1]).trim() : undefined)
}

/** 下载文件名：优先响应头，回退 baseDir / artifactId / appSlug + .zip */
export function downloadFileName(header: string | null, req: Pick<GenerateRequest, 'baseDir' | 'artifactId' | 'appOptions'>): string {
  const fallback = req.baseDir?.trim() || req.artifactId?.trim() || req.appOptions?.appSlug?.trim() || 'mugsun-demo'
  return parseContentDisposition(header) ?? `${fallback}.zip`
}

/**
 * 解析预检返回的 downloadUrl（相对路径拼到 apiBase；绝对 http/https 原样返回）。
 * 拒绝 protocol-relative `//` 与 `javascript:` 等非安全协议。
 */
export function resolveDownloadUrl(base: string, downloadUrl: string): string {
  const raw = (downloadUrl ?? '').trim()
  if (!raw || raw.startsWith('//')) {
    throw new ApiError(0, 'BAD_RESPONSE', 'Invalid download URL')
  }
  if (/^https?:\/\//i.test(raw)) return raw
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(raw)) {
    throw new ApiError(0, 'BAD_RESPONSE', 'Unsupported download URL scheme')
  }
  const b = base.replace(/\/$/, '')
  return raw.startsWith('/') ? `${b}${raw}` : `${b}/${raw}`
}

/** 读取流式响应并回报下载进度（旧端点 404 回退路径专用） */
async function readBlobWithProgress(
  res: Response,
  onProgress?: (progress: DownloadProgress) => void
): Promise<Blob> {
  if (!onProgress || !res.body || typeof res.body.getReader !== 'function') {
    return res.blob()
  }
  const clHeader = res.headers.get('Content-Length')?.trim() ?? ''
  const total = /^\d+$/.test(clHeader) ? Number(clHeader) : null
  const reader = res.body.getReader()
  const chunks: BlobPart[] = []
  let loaded = 0
  onProgress({ loaded: 0, total })
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (value && value.byteLength > 0) {
      chunks.push(value.slice())
      loaded += value.byteLength
      onProgress({ loaded, total })
    }
  }
  return new Blob(chunks, { type: 'application/zip' })
}

/** 把非 2xx 响应解析为 ApiError（docs/api-contract.md §8），容忍非 JSON 体 */
export async function toApiError(res: Response): Promise<ApiError> {
  const headerId = res.headers.get('X-Request-Id') ?? undefined
  let body: Partial<ErrorBody> = {}
  try {
    if ((res.headers.get('Content-Type') ?? '').includes('json')) body = (await res.json()) as Partial<ErrorBody>
  } catch {
    /* 非法 JSON 时用兜底 */
  }
  return new ApiError(
    res.status,
    body.code ?? (res.status === 429 ? 'RATE_LIMITED' : `HTTP_${res.status}`),
    body.message ?? res.statusText ?? '',
    body.requestId ?? headerId,
    Array.isArray(body.details) ? body.details : [],
    res.status === 429 ? parseRetryAfter(res.headers.get('Retry-After')) : undefined
  )
}

/**
 * 带超时和外部取消的请求。read 读取响应体，也在同一个超时和取消范围内；
 * 外部取消抛 AbortError；超时抛 ApiError(TIMEOUT)；其他失败抛 ApiError(NETWORK)。
 */
export async function call<T>(
  fetchFn: FetchLike,
  url: string,
  init: RequestInit,
  o: CallOptions,
  defTimeout: number,
  read: (res: Response) => Promise<T>
): Promise<T> {
  const ctrl = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    ctrl.abort()
  }, o.timeoutMs ?? defTimeout)
  const onAbort = () => ctrl.abort()
  if (o.signal?.aborted) ctrl.abort()
  o.signal?.addEventListener('abort', onAbort)
  const aborted = new Promise<never>((_r, reject) => {
    const fail = () => reject(new DOMException('Aborted', 'AbortError'))
    if (ctrl.signal.aborted) fail()
    else ctrl.signal.addEventListener('abort', fail, { once: true })
  })
  aborted.catch(() => {
    /* 由下面的 race 处理 */
  })
  try {
    const headers = new Headers(init.headers)
    headers.set('Accept-Language', acceptLanguage(o.locale))
    const res = await Promise.race([fetchFn(url, { ...init, headers, signal: ctrl.signal }), aborted])
    if (!res.ok) throw await Promise.race([toApiError(res), aborted])
    return await Promise.race([read(res), aborted])
  } catch (e) {
    if (e instanceof ApiError) throw e
    if (timedOut) throw new ApiError(0, 'TIMEOUT', 'Timeout')
    if (isAbort(e) || o.signal?.aborted) throw new DOMException('Aborted', 'AbortError')
    throw new ApiError(0, 'NETWORK', e instanceof Error ? e.message : 'Network error')
  } finally {
    clearTimeout(timer)
    o.signal?.removeEventListener('abort', onAbort)
  }
}

export function createHttpApi(base: string, fetchFn: FetchLike): StartApi {
  // 同源部署 VITE_API_BASE='/' 时去掉尾部斜杠变成 ''，拼出 '/api/v1/...'
  const b = base.replace(/\/$/, '')
  return {
    getMetadata(o) {
      return call(fetchFn, `${b}/api/v1/metadata`, { headers: { Accept: 'application/json' } }, o, TIMEOUT.metadata, (res) => res.json() as Promise<Metadata>)
    },
    preview(req, o) {
      return call(
        fetchFn,
        `${b}/api/v1/preview`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: toJsonBody(req)
        },
        o,
        TIMEOUT.preview,
        (res) => res.json() as Promise<PreviewResult>
      )
    },
    previewFile(req, path, o) {
      return call(
        fetchFn,
        `${b}/api/v1/preview/file`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ request: compactRequest(req), path })
        },
        o,
        TIMEOUT.previewFile,
        (res) => res.json() as Promise<PreviewFileResult>
      )
    },
    generateOverlay(req, o): Promise<OverlayResponse> {
      return call(
        fetchFn,
        `${b}/api/v1/generate/overlay`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: toJsonBody(req)
        },
        o,
        TIMEOUT.overlay,
        async (res) => {
          const data = (await res.json()) as OverlayResponse
          const headerId = res.headers.get('X-Request-Id') ?? undefined
          if (
            !data ||
            typeof data.filename !== 'string' ||
            typeof data.rootDir !== 'string' ||
            !Array.isArray(data.bundles) ||
            !data.keepEntries ||
            typeof data.keepEntries !== 'object' ||
            !Array.isArray(data.overlayFiles)
          ) {
            throw new ApiError(res.status, 'BAD_RESPONSE', 'Malformed overlay response', headerId)
          }
          return { ...data, requestId: data.requestId || headerId || '' }
        }
      )
    },
    prepareGenerate(req, o): Promise<PrepareGenerateResult> {
      return call(
        fetchFn,
        `${b}/api/v1/generate/prepare`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: toJsonBody(req)
        },
        o,
        TIMEOUT.prepare,
        async (res) => {
          const data = (await res.json()) as PrepareGenerateResult
          const headerId = res.headers.get('X-Request-Id') ?? undefined
          if (!data || typeof data.downloadUrl !== 'string' || typeof data.filename !== 'string') {
            throw new ApiError(res.status, 'BAD_RESPONSE', 'Malformed prepare response', headerId)
          }
          return { ...data, requestId: data.requestId || headerId }
        }
      )
    },
    generate(req, o: GenerateOptions): Promise<GenerateResult> {
      return call(
        fetchFn,
        `${b}/starter.zip`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/zip' },
          body: toJsonBody(req)
        },
        o,
        TIMEOUT.generate,
        async (res) => {
          const requestId = res.headers.get('X-Request-Id') ?? ''
          const ct = res.headers.get('Content-Type') ?? ''
          if (!ct.toLowerCase().startsWith('application/zip')) {
            throw new ApiError(res.status, 'BAD_RESPONSE', `Unexpected Content-Type: ${ct}`, requestId)
          }
          const fileName = downloadFileName(res.headers.get('Content-Disposition'), req)
          const blob = await readBlobWithProgress(res, o.onProgress)
          return { blob, fileName, requestId }
        }
      )
    }
  }
}
