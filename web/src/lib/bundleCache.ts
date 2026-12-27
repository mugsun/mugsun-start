import { resolveDownloadUrl, type FetchLike } from '@/api/http'
import type { OverlayBundleRef } from '@/api/types'

/**
 * 浏览器基础分片持久化缓存与 SHA-256 完整性校验。
 * - 优先使用 Cache API（mugsun-start-bundles-v1），不可用时无感降级至进程内存 Map；
 * - 命中缓存后校验 SHA-256，不匹配自动删缓存重拉；
 * - 缓存未命中时通过 fetch + ReadableStream 并发拉取并上报聚合实时字节进度；
 * - 校验通过后异步写入缓存并自动清理同 repo 的旧 rev 缓存防占满存储配额。
 */

export const BUNDLE_CACHE_NAME = 'mugsun-start-bundles-v1'

export class BundleIntegrityError extends Error {
  constructor(
    public readonly bundleId: string,
    public readonly expectedSha256: string,
    public readonly actualSha256: string
  ) {
    super(`SHA-256 mismatch for bundle "${bundleId}": expected ${expectedSha256}, got ${actualSha256}`)
    this.name = 'BundleIntegrityError'
  }
}

export interface BundleLoadProgress {
  loaded: number
  total: number
  fromCache: boolean
}

export interface LoadedBundle {
  id: OverlayBundleRef['id']
  prefix: string
  bytes: Uint8Array
  fromCache: boolean
}

export interface BundleLoadResult {
  bundles: LoadedBundle[]
  fetchedFromNetwork: boolean
  downloadedBytes: number
}

export interface BundleCacheOptions {
  apiBase: string
  fetchFn?: FetchLike
  cacheStorage?: CacheStorage | null
  memoryCache?: Map<string, Uint8Array>
  signal?: AbortSignal
  onProgress?: (progress: BundleLoadProgress) => void
}

const defaultMemoryCache = new Map<string, Uint8Array>()

/* ---------- 纯 TS FIPS 180-4 SHA-256 兜底（非 HTTPS 局域网无 crypto.subtle 时启用） ---------- */
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
])

function toHex(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.byteLength; i++) {
    out += bytes[i].toString(16).padStart(2, '0')
  }
  return out
}

export function sha256PureHex(data: Uint8Array): string {
  const len = data.byteLength
  const bitLenHi = Math.floor(len / 0x20000000)
  const bitLenLo = (len << 3) >>> 0
  const paddedLen = ((len + 9 + 63) >> 6) << 6
  const buf = new Uint8Array(paddedLen)
  buf.set(data, 0)
  buf[len] = 0x80
  const view = new DataView(buf.buffer)
  view.setUint32(paddedLen - 8, bitLenHi, false)
  view.setUint32(paddedLen - 4, bitLenLo, false)

  let h0 = 0x6a09e667
  let h1 = 0xbb67ae85
  let h2 = 0x3c6ef372
  let h3 = 0xa54ff53a
  let h4 = 0x510e527f
  let h5 = 0x9b05688c
  let h6 = 0x1f83d9ab
  let h7 = 0x5be0cd19
  const w = new Uint32Array(64)

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false)
    }
    for (let i = 16; i < 64; i++) {
      const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3)
      const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10)
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0
    }
    let a = h0
    let b = h1
    let c = h2
    let d = h3
    let e = h4
    let f = h5
    let g = h6
    let h = h7
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))
      const ch = (e & f) ^ (~e & g)
      const t1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))
      const maj = (a & b) ^ (a & c) ^ (b & c)
      const t2 = (S0 + maj) >>> 0
      h = g
      g = f
      f = e
      e = (d + t1) >>> 0
      d = c
      c = b
      b = a
      a = (t1 + t2) >>> 0
    }
    h0 = (h0 + a) >>> 0
    h1 = (h1 + b) >>> 0
    h2 = (h2 + c) >>> 0
    h3 = (h3 + d) >>> 0
    h4 = (h4 + e) >>> 0
    h5 = (h5 + f) >>> 0
    h6 = (h6 + g) >>> 0
    h7 = (h7 + h) >>> 0
  }

  const out = new Uint8Array(32)
  const outView = new DataView(out.buffer)
  outView.setUint32(0, h0, false)
  outView.setUint32(4, h1, false)
  outView.setUint32(8, h2, false)
  outView.setUint32(12, h3, false)
  outView.setUint32(16, h4, false)
  outView.setUint32(20, h5, false)
  outView.setUint32(24, h6, false)
  outView.setUint32(28, h7, false)
  return toHex(out)
}

export async function sha256Hex(data: Uint8Array): Promise<string> {
  const subtle = typeof globalThis.crypto !== 'undefined' ? globalThis.crypto.subtle : undefined
  if (subtle && typeof subtle.digest === 'function') {
    const buf =
      data.buffer instanceof ArrayBuffer && data.byteOffset === 0 && data.byteLength === data.buffer.byteLength
        ? data.buffer
        : data.slice().buffer
    const digest = await subtle.digest('SHA-256', buf)
    return toHex(new Uint8Array(digest))
  }
  return sha256PureHex(data)
}

export function normalizeSha256(expected: string): string {
  const clean = expected.trim().toLowerCase()
  if (!/^[0-9a-f]{64}$/.test(clean)) {
    throw new Error(`Invalid expected SHA-256 hex: ${expected}`)
  }
  return clean
}

function getBaseOrigin(): string {
  if (typeof location !== 'undefined' && location.origin && location.origin !== 'null') {
    return location.origin
  }
  return 'https://local.invalid'
}

export function parseBundleRepoRev(url: string): { repo: string; rev: string; pathname: string } | null {
  try {
    const parsed = new URL(url, getBaseOrigin())
    const m = /\/bundles\/([^/]+)\/([^/]+)\.zip$/i.exec(parsed.pathname)
    if (!m) return null
    return { repo: m[1], rev: m[2], pathname: parsed.pathname }
  } catch {
    return null
  }
}

async function openBundleCache(storage: CacheStorage | null | undefined): Promise<Cache | null> {
  const cs = storage === undefined ? (typeof caches !== 'undefined' ? caches : null) : storage
  if (!cs || typeof cs.open !== 'function') return null
  try {
    return await cs.open(BUNDLE_CACHE_NAME)
  } catch {
    return null
  }
}

async function readCachedBytes(
  cache: Cache | null,
  mem: Map<string, Uint8Array>,
  resolvedUrl: string
): Promise<Uint8Array | null> {
  if (cache) {
    try {
      const hit = await cache.match(resolvedUrl)
      if (hit) {
        const ab = await hit.arrayBuffer()
        return new Uint8Array(ab)
      }
    } catch {
      /* 降级到内存缓存 */
    }
  }
  const memHit = mem.get(resolvedUrl)
  // 返回独立副本，避免后续 Transferable 转移导致内存缓存被 detach
  return memHit ? memHit.slice() : null
}

async function deleteCachedEntry(cache: Cache | null, mem: Map<string, Uint8Array>, resolvedUrl: string): Promise<void> {
  mem.delete(resolvedUrl)
  if (!cache) return
  try {
    await cache.delete(resolvedUrl)
  } catch {
    /* 忽略存储异常 */
  }
}

async function persistBundleAndEvictOldRevs(
  cache: Cache | null,
  mem: Map<string, Uint8Array>,
  resolvedUrl: string,
  bytes: Uint8Array,
  sha256: string
): Promise<void> {
  const currentMeta = parseBundleRepoRev(resolvedUrl)
  const copy = bytes.slice()

  if (cache) {
    try {
      await cache.put(
        resolvedUrl,
        new Response(copy, {
          status: 200,
          headers: {
            'Content-Type': 'application/zip',
            'Cache-Control': 'public, max-age=31536000, immutable',
            'X-Mugsun-Bundle-Sha256': sha256
          }
        })
      )
      if (currentMeta) {
        const keys = await cache.keys()
        for (const req of keys) {
          const other = parseBundleRepoRev(req.url)
          if (other && other.repo === currentMeta.repo && other.pathname !== currentMeta.pathname) {
            await cache.delete(req)
          }
        }
      }
      return
    } catch {
      /* 配额满或隐私模式降级到内存缓存 */
    }
  }

  mem.set(resolvedUrl, copy)
  if (currentMeta) {
    for (const k of [...mem.keys()]) {
      if (k === resolvedUrl) continue
      const other = parseBundleRepoRev(k)
      if (other && other.repo === currentMeta.repo && other.pathname !== currentMeta.pathname) {
        mem.delete(k)
      }
    }
  }
}

async function fetchStreamBytes(
  fetchFn: FetchLike,
  url: string,
  signal: AbortSignal | undefined,
  onChunk: (loaded: number, totalFromHeader: number | null) => void
): Promise<Uint8Array> {
  const res = await fetchFn(url, {
    method: 'GET',
    headers: { Accept: 'application/zip' },
    signal
  })
  if (!res.ok) {
    throw new Error(`Failed to fetch base bundle (${res.status}): ${url}`)
  }
  const clHeader = res.headers.get('Content-Length')?.trim() ?? ''
  const headerTotal = /^\d+$/.test(clHeader) ? Number(clHeader) : null

  if (!res.body || typeof res.body.getReader !== 'function') {
    const ab = await res.arrayBuffer()
    const bytes = new Uint8Array(ab)
    onChunk(bytes.byteLength, headerTotal ?? bytes.byteLength)
    return bytes
  }

  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let loaded = 0
  onChunk(0, headerTotal)
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (value && value.byteLength > 0) {
      chunks.push(value)
      loaded += value.byteLength
      onChunk(loaded, headerTotal)
    }
  }

  if (chunks.length === 1 && chunks[0].byteOffset === 0 && chunks[0].byteLength === chunks[0].buffer.byteLength) {
    return chunks[0]
  }
  const out = new Uint8Array(loaded)
  let offset = 0
  for (const c of chunks) {
    out.set(c, offset)
    offset += c.byteLength
  }
  return out
}

/**
 * 并发加载所需基础分片：
 * 1. 先查 Cache API（或降级内存缓存）并校验 SHA-256；损坏条目自动删除重拉；
 * 2. 缺失分片并发流式拉取并上报聚合字节进度，SHA-256 校验通过后落盘并清理同 repo 旧 rev。
 */
export async function loadBundles(bundles: OverlayBundleRef[], options: BundleCacheOptions): Promise<BundleLoadResult> {
  if (bundles.length === 0) {
    return { bundles: [], fetchedFromNetwork: false, downloadedBytes: 0 }
  }

  const fetchFn: FetchLike = options.fetchFn ?? ((u, i) => fetch(u, i))
  const mem = options.memoryCache ?? defaultMemoryCache
  const cache = await openBundleCache(options.cacheStorage)

  interface PendingSlot {
    index: number
    ref: OverlayBundleRef
    resolvedUrl: string
    expectedSha: string
  }

  const results: Array<LoadedBundle | null> = new Array(bundles.length).fill(null)
  const missing: PendingSlot[] = []

  // 第一阶段：并发检查本地缓存并做 SHA-256 完整性校验
  await Promise.all(
    bundles.map(async (ref, index) => {
      const resolvedUrl = resolveDownloadUrl(options.apiBase, ref.url)
      const expectedSha = normalizeSha256(ref.sha256)
      const cached = await readCachedBytes(cache, mem, resolvedUrl)
      if (cached) {
        const actualSha = await sha256Hex(cached)
        if (actualSha === expectedSha) {
          results[index] = { id: ref.id, prefix: ref.prefix, bytes: cached, fromCache: true }
          return
        }
        // 缓存损坏：删除后转入网络重拉
        await deleteCachedEntry(cache, mem, resolvedUrl)
      }
      missing.push({ index, ref, resolvedUrl, expectedSha })
    })
  )

  if (missing.length === 0) {
    return {
      bundles: results as LoadedBundle[],
      fetchedFromNetwork: false,
      downloadedBytes: 0
    }
  }

  // 第二阶段：并发流式拉取缺失分片并聚合上报实时字节进度
  const loadedPerSlot = new Array<number>(missing.length).fill(0)
  const totalPerSlot = missing.map((m) => (Number.isFinite(m.ref.sizeBytes) && m.ref.sizeBytes > 0 ? m.ref.sizeBytes : 0))

  const reportProgress = () => {
    if (!options.onProgress) return
    let loadedSum = 0
    let totalSum = 0
    for (let i = 0; i < missing.length; i++) {
      loadedSum += loadedPerSlot[i]
      totalSum += Math.max(totalPerSlot[i], loadedPerSlot[i])
    }
    options.onProgress({ loaded: loadedSum, total: totalSum, fromCache: false })
  }

  reportProgress()

  let downloadedBytes = 0
  await Promise.all(
    missing.map(async (slot, slotIdx) => {
      const bytes = await fetchStreamBytes(fetchFn, slot.resolvedUrl, options.signal, (loaded, headerTotal) => {
        loadedPerSlot[slotIdx] = loaded
        if (headerTotal !== null && headerTotal > 0) {
          totalPerSlot[slotIdx] = headerTotal
        }
        reportProgress()
      })
      const actualSha = await sha256Hex(bytes)
      if (actualSha !== slot.expectedSha) {
        throw new BundleIntegrityError(slot.ref.id, slot.expectedSha, actualSha)
      }
      downloadedBytes += bytes.byteLength
      // 落盘缓存并自动清理同 repo 旧 rev（存储失败不阻断下载）
      await persistBundleAndEvictOldRevs(cache, mem, slot.resolvedUrl, bytes, slot.expectedSha)
      results[slot.index] = { id: slot.ref.id, prefix: slot.ref.prefix, bytes, fromCache: false }
    })
  )

  return {
    bundles: results as LoadedBundle[],
    fetchedFromNetwork: true,
    downloadedBytes
  }
}

/** 仅测试用：清理默认进程内存缓存 */
export function __clearMemoryBundleCacheForTest(): void {
  defaultMemoryCache.clear()
}
