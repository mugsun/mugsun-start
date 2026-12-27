import { afterEach, describe, expect, it, vi } from 'vitest'
import type { FetchLike } from '@/api/http'
import type { OverlayBundleRef } from '@/api/types'
import {
  BUNDLE_CACHE_NAME,
  BundleIntegrityError,
  __clearMemoryBundleCacheForTest,
  loadBundles,
  sha256Hex,
  sha256PureHex,
  type BundleLoadProgress
} from './bundleCache'

const enc = new TextEncoder()

/** 内存模拟标准浏览器 Cache / CacheStorage（含 match/put/delete/keys） */
function createMockCacheStorage(initial: Record<string, Uint8Array> = {}) {
  const store = new Map<string, Response>()
  const normalizeUrl = (input: RequestInfo | URL): string => {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    return new URL(raw, 'https://start.mugsun.com').toString()
  }

  for (const [k, bytes] of Object.entries(initial)) {
    store.set(normalizeUrl(k), new Response(bytes.slice(), { status: 200 }))
  }

  const cache: Cache = {
    async match(request) {
      const hit = store.get(normalizeUrl(request))
      return hit ? hit.clone() : undefined
    },
    async put(request, response) {
      store.set(normalizeUrl(request), response.clone())
    },
    async delete(request) {
      return store.delete(normalizeUrl(request))
    },
    async keys() {
      return [...store.keys()].map((u) => new Request(u))
    },
    add: vi.fn(),
    addAll: vi.fn(),
    matchAll: vi.fn()
  }

  const cacheStorage = {
    open: vi.fn(async (name: string) => {
      expect(name).toBe(BUNDLE_CACHE_NAME)
      return cache
    }),
    has: vi.fn(),
    delete: vi.fn(),
    keys: vi.fn(),
    match: vi.fn()
  } as unknown as CacheStorage

  return { cacheStorage, store, normalizeUrl }
}

function makeStreamResponse(chunks: Uint8Array[], totalLength?: number): Response {
  const total = totalLength ?? chunks.reduce((s, c) => s + c.byteLength, 0)
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const c of chunks) controller.enqueue(c)
      controller.close()
    }
  })
  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'application/zip',
      'Content-Length': String(total)
    }
  })
}

afterEach(() => {
  __clearMemoryBundleCacheForTest()
  vi.restoreAllMocks()
})

describe('bundleCache SHA-256 & Cache API persistence', () => {
  it('pure-TS SHA-256 fallback matches WebCrypto across standard vectors and block boundaries', async () => {
    expect(sha256PureHex(new Uint8Array(0))).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
    expect(sha256PureHex(enc.encode('abc'))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')

    for (const len of [0, 1, 55, 56, 63, 64, 65, 128, 4097]) {
      const sample = Uint8Array.from({ length: len }, (_, i) => (i * 131 + 7) & 0xff)
      expect(sha256PureHex(sample)).toBe(await sha256Hex(sample))
    }
  })

  it('fetches missing bundles concurrently with live aggregate progress, verifies SHA-256, caches them, and hits cache next time', async () => {
    const bootBytes = enc.encode('BOOT_BUNDLE_PAYLOAD_1234567890')
    const pcBytes = enc.encode('PC_BUNDLE_PAYLOAD_ABCDEFGHIJKL')
    const bootSha = await sha256Hex(bootBytes)
    const pcSha = await sha256Hex(pcBytes)

    const bundles: OverlayBundleRef[] = [
      { id: 'boot', url: '/api/v1/bundles/boot/rev100.zip', sha256: bootSha, sizeBytes: bootBytes.byteLength, prefix: 'backend' },
      { id: 'pc', url: '/api/v1/bundles/pc/rev100.zip', sha256: pcSha, sizeBytes: pcBytes.byteLength, prefix: 'frontend' }
    ]

    const { cacheStorage, store } = createMockCacheStorage()
    const fetchMock = vi.fn<FetchLike>(async (url) => {
      if (url.includes('/boot/')) {
        return makeStreamResponse([bootBytes.subarray(0, 10), bootBytes.subarray(10)])
      }
      return makeStreamResponse([pcBytes.subarray(0, 12), pcBytes.subarray(12)])
    })

    const progressLog: BundleLoadProgress[] = []
    const first = await loadBundles(bundles, {
      apiBase: '/',
      fetchFn: fetchMock,
      cacheStorage,
      onProgress: (p) => progressLog.push(p)
    })

    expect(first.fetchedFromNetwork).toBe(true)
    expect(first.downloadedBytes).toBe(bootBytes.byteLength + pcBytes.byteLength)
    expect(first.bundles.map((b) => b.fromCache)).toEqual([false, false])
    expect(first.bundles[0].bytes).toEqual(bootBytes)
    expect(first.bundles[1].bytes).toEqual(pcBytes)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(store.size).toBe(2)
    expect(progressLog.length).toBeGreaterThanOrEqual(3)
    expect(progressLog[progressLog.length - 1]).toEqual({
      loaded: bootBytes.byteLength + pcBytes.byteLength,
      total: bootBytes.byteLength + pcBytes.byteLength,
      fromCache: false
    })

    // 第二次拉取全部命中 Cache API，0 网络请求
    const secondProgress: BundleLoadProgress[] = []
    const second = await loadBundles(bundles, {
      apiBase: '/',
      fetchFn: fetchMock,
      cacheStorage,
      onProgress: (p) => secondProgress.push(p)
    })

    expect(second.fetchedFromNetwork).toBe(false)
    expect(second.downloadedBytes).toBe(0)
    expect(second.bundles.map((b) => b.fromCache)).toEqual([true, true])
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(secondProgress).toEqual([])
  })

  it('evicts old rev caches for the same repo while keeping other repos intact', async () => {
    const oldBoot = enc.encode('OLD_BOOT_V1')
    const existingPc = enc.encode('EXISTING_PC_V1')
    const newBoot = enc.encode('NEW_BOOT_V2')
    const newBootSha = await sha256Hex(newBoot)

    const { cacheStorage, store, normalizeUrl } = createMockCacheStorage({
      '/api/v1/bundles/boot/rev001.zip': oldBoot,
      '/api/v1/bundles/pc/rev001.zip': existingPc
    })

    const fetchMock = vi.fn<FetchLike>(async () => makeStreamResponse([newBoot]))
    await loadBundles(
      [{ id: 'boot', url: '/api/v1/bundles/boot/rev002.zip', sha256: newBootSha, sizeBytes: newBoot.byteLength, prefix: 'backend' }],
      { apiBase: '/', fetchFn: fetchMock, cacheStorage }
    )

    expect(store.has(normalizeUrl('/api/v1/bundles/boot/rev001.zip'))).toBe(false)
    expect(store.has(normalizeUrl('/api/v1/bundles/boot/rev002.zip'))).toBe(true)
    expect(store.has(normalizeUrl('/api/v1/bundles/pc/rev001.zip'))).toBe(true)
  })

  it('auto-evicts corrupt cached entry on SHA-256 mismatch and refetches valid bytes', async () => {
    const validBytes = enc.encode('VALID_BOOT_BYTES')
    const validSha = await sha256Hex(validBytes)
    const corruptBytes = enc.encode('CORRUPTED_CACHE!')

    const { cacheStorage } = createMockCacheStorage({
      '/api/v1/bundles/boot/rev100.zip': corruptBytes
    })
    const fetchMock = vi.fn<FetchLike>(async () => makeStreamResponse([validBytes]))

    const res = await loadBundles(
      [{ id: 'boot', url: '/api/v1/bundles/boot/rev100.zip', sha256: validSha, sizeBytes: validBytes.byteLength, prefix: '' }],
      { apiBase: '/', fetchFn: fetchMock, cacheStorage }
    )

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(res.fetchedFromNetwork).toBe(true)
    expect(res.bundles[0].bytes).toEqual(validBytes)

    // 下次应命中已修复的新缓存
    const hit = await loadBundles(
      [{ id: 'boot', url: '/api/v1/bundles/boot/rev100.zip', sha256: validSha, sizeBytes: validBytes.byteLength, prefix: '' }],
      { apiBase: '/', fetchFn: fetchMock, cacheStorage }
    )
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(hit.fetchedFromNetwork).toBe(false)
  })

  it('rejects tampered network response with BundleIntegrityError and refuses to cache it', async () => {
    const validBytes = enc.encode('EXPECTED_CONTENT')
    const expectedSha = await sha256Hex(validBytes)
    const tamperedBytes = enc.encode('TAMPERED_CONTENT')

    const { cacheStorage, store } = createMockCacheStorage()
    const fetchMock = vi.fn<FetchLike>(async () => makeStreamResponse([tamperedBytes]))

    await expect(
      loadBundles(
        [{ id: 'boot', url: '/api/v1/bundles/boot/rev999.zip', sha256: expectedSha, sizeBytes: tamperedBytes.byteLength, prefix: '' }],
        { apiBase: '/', fetchFn: fetchMock, cacheStorage }
      )
    ).rejects.toBeInstanceOf(BundleIntegrityError)

    expect(store.size).toBe(0)
  })

  it('gracefully falls back to in-memory Map when Cache API is unavailable or throws SecurityError', async () => {
    const bytes = enc.encode('MEMORY_FALLBACK_BUNDLE')
    const expectedBytes = bytes.slice()
    const sha = await sha256Hex(bytes)
    const mem = new Map<string, Uint8Array>([['/api/v1/bundles/boot/rev001.zip', enc.encode('OLD_MEM')]])
    const brokenCaches = {
      open: vi.fn().mockRejectedValue(new DOMException('Blocked', 'SecurityError'))
    } as unknown as CacheStorage
    const fetchMock = vi.fn<FetchLike>(async () => makeStreamResponse([bytes.slice()]))

    const first = await loadBundles(
      [{ id: 'boot', url: '/api/v1/bundles/boot/rev002.zip', sha256: sha, sizeBytes: bytes.byteLength, prefix: '' }],
      { apiBase: '/', fetchFn: fetchMock, cacheStorage: brokenCaches, memoryCache: mem }
    )
    expect(first.fetchedFromNetwork).toBe(true)
    expect(mem.has('/api/v1/bundles/boot/rev001.zip')).toBe(false)
    expect(mem.has('/api/v1/bundles/boot/rev002.zip')).toBe(true)

    // 修改返回字节不应污染内存缓存副本
    first.bundles[0].bytes[0] ^= 0xff
    const second = await loadBundles(
      [{ id: 'boot', url: '/api/v1/bundles/boot/rev002.zip', sha256: sha, sizeBytes: bytes.byteLength, prefix: '' }],
      { apiBase: '/', fetchFn: fetchMock, cacheStorage: null, memoryCache: mem }
    )
    expect(second.fetchedFromNetwork).toBe(false)
    expect(second.bundles[0].bytes).toEqual(expectedBytes)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
