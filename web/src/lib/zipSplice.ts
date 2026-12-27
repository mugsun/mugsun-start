import { deflateSync } from 'fflate'
import type { OverlayFileEntry } from '@/api/types'

/**
 * 极轻纯 TypeScript 原始字节 ZIP 拼接引擎。
 * 核心原则：不解压、不重压基础分片 ZIP，仅解析 EOCD + Central Directory，
 * 按 Local File Header 偏移直接切片原始压缩字节（STORED/DEFLATE），
 * 与 fflate 压缩后的少量 overlayFiles 按 POSIX 字典序合并，一次性写出标准 32-bit ZIP。
 * 遇到 ZIP64、加密、路径穿越、损坏或缺失条目时立即抛 ZipSpliceError 触发上层优雅回退。
 */

const SIG_LFH = 0x04034b50
const SIG_CDH = 0x02014b50
const SIG_EOCD = 0x06054b50
const SIG_ZIP64_LOCATOR = 0x07064b50

export const METHOD_STORED = 0
export const METHOD_DEFLATE = 8
const FLAG_UTF8 = 0x0800
const VERSION_MADE_BY_UNIX = (3 << 8) | 20
const VERSION_NEEDED = 20

/** 固定 DOS 时间戳：2026-01-01 00:00:00，保证字节级确定性输出 */
export const DOS_TIME_2026_01_01 = 0x0000
export const DOS_DATE_2026_01_01 = ((2026 - 1980) << 9) | (1 << 5) | 1

export const UNIX_MODE_FILE = (0o100644 << 16) >>> 0
export const UNIX_MODE_EXEC = (0o100755 << 16) >>> 0
export const UNIX_MODE_DIR = (0o040755 << 16) >>> 0

const textEncoder = new TextEncoder()
const textDecoder = new TextDecoder('utf-8', { fatal: true })

export type ZipSpliceErrorCode =
  | 'INVALID_ZIP'
  | 'ZIP64_UNSUPPORTED'
  | 'ENCRYPTED_UNSUPPORTED'
  | 'UNSUPPORTED_METHOD'
  | 'MISSING_BUNDLE'
  | 'MISSING_ENTRY'
  | 'INVALID_PATH'
  | 'INVALID_BASE64'
  | 'LIMIT_EXCEEDED'
  | 'WORKER_ERROR'

export class ZipSpliceError extends Error {
  constructor(
    public readonly code: ZipSpliceErrorCode,
    message: string
  ) {
    super(message)
    this.name = 'ZipSpliceError'
  }
}

export interface SpliceBundleInput {
  id: string
  prefix: string
  bytes: Uint8Array
}

export interface ZipSpliceInput {
  rootDir: string
  bundles: SpliceBundleInput[]
  keepEntries: Record<string, string[]>
  overlayFiles: OverlayFileEntry[]
}

export interface ParsedZipEntry {
  name: string
  compressionMethod: number
  crc32: number
  compressedSize: number
  uncompressedSize: number
  externalAttr: number
  localHeaderOffset: number
  modTime: number
  modDate: number
  flags: number
}

export interface ParsedZipDirectory {
  entries: Map<string, ParsedZipEntry>
  cdOffset: number
  totalEntries: number
}

/* ---------- IEEE 802.3 CRC-32 ---------- */
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    table[i] = c >>> 0
  }
  return table
})()

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < data.byteLength; i++) {
    c = CRC32_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8)
  }
  return (c ^ 0xffffffff) >>> 0
}

/* ---------- 严格纯 TS Base64 编解码（主线程 / Worker / Node 行为一致） ---------- */
const B64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const B64_DECODE = (() => {
  const lut = new Int16Array(256).fill(-1)
  for (let i = 0; i < B64_ALPHABET.length; i++) {
    lut[B64_ALPHABET.charCodeAt(i)] = i
  }
  return lut
})()

export function bytesToBase64(bytes: Uint8Array): string {
  const len = bytes.byteLength
  if (len === 0) return ''
  const parts: string[] = []
  let i = 0
  for (; i + 2 < len; i += 3) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2]
    parts.push(
      B64_ALPHABET[(n >>> 18) & 63],
      B64_ALPHABET[(n >>> 12) & 63],
      B64_ALPHABET[(n >>> 6) & 63],
      B64_ALPHABET[n & 63]
    )
  }
  if (i < len) {
    const b0 = bytes[i]
    const b1 = i + 1 < len ? bytes[i + 1] : 0
    const n = (b0 << 16) | (b1 << 8)
    parts.push(
      B64_ALPHABET[(n >>> 18) & 63],
      B64_ALPHABET[(n >>> 12) & 63],
      i + 1 < len ? B64_ALPHABET[(n >>> 6) & 63] : '=',
      '='
    )
  }
  return parts.join('')
}

export function base64ToBytes(b64: string): Uint8Array {
  if (typeof b64 !== 'string') {
    throw new ZipSpliceError('INVALID_BASE64', 'Expected base64 string')
  }
  const clean = b64.replace(/[\r\n\t ]+/g, '')
  const len = clean.length
  if (len === 0) return new Uint8Array(0)
  if (len % 4 !== 0) {
    throw new ZipSpliceError('INVALID_BASE64', 'Invalid base64 length')
  }
  let pad = 0
  if (clean.charCodeAt(len - 1) === 61) pad++
  if (clean.charCodeAt(len - 2) === 61) pad++
  const outLen = (len >>> 2) * 3 - pad
  const out = new Uint8Array(outLen)
  let outPos = 0
  for (let i = 0; i < len; i += 4) {
    const c0 = clean.charCodeAt(i)
    const c1 = clean.charCodeAt(i + 1)
    const c2 = clean.charCodeAt(i + 2)
    const c3 = clean.charCodeAt(i + 3)
    const v0 = c0 < 256 ? B64_DECODE[c0] : -1
    const v1 = c1 < 256 ? B64_DECODE[c1] : -1
    const isLast = i + 4 === len
    const v2 = isLast && c2 === 61 ? 0 : c2 < 256 ? B64_DECODE[c2] : -1
    const v3 = isLast && c3 === 61 ? 0 : c3 < 256 ? B64_DECODE[c3] : -1
    if (v0 < 0 || v1 < 0 || v2 < 0 || v3 < 0) {
      throw new ZipSpliceError('INVALID_BASE64', 'Malformed base64 character')
    }
    if (isLast && c2 === 61 && c3 !== 61) {
      throw new ZipSpliceError('INVALID_BASE64', 'Invalid base64 padding')
    }
    const triple = (v0 << 18) | (v1 << 12) | (v2 << 6) | v3
    if (outPos < outLen) out[outPos++] = (triple >>> 16) & 0xff
    if (outPos < outLen) out[outPos++] = (triple >>> 8) & 0xff
    if (outPos < outLen) out[outPos++] = triple & 0xff
  }
  return out
}

/* ---------- 路径安全校验 ---------- */
function assertSafePath(raw: string, allowTrailingSlash: boolean): string {
  if (!raw || raw.startsWith('/') || raw.includes('\\') || raw.includes('\0') || raw.includes('//')) {
    throw new ZipSpliceError('INVALID_PATH', `Unsafe ZIP path: ${raw}`)
  }
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x1f\x7f]/.test(raw)) {
    throw new ZipSpliceError('INVALID_PATH', `Control character in ZIP path: ${raw}`)
  }
  const hasTrailing = raw.endsWith('/')
  if (hasTrailing && !allowTrailingSlash) {
    throw new ZipSpliceError('INVALID_PATH', `Unexpected trailing slash in file path: ${raw}`)
  }
  const trimmed = hasTrailing ? raw.slice(0, -1) : raw
  if (!trimmed) {
    throw new ZipSpliceError('INVALID_PATH', 'Empty ZIP path')
  }
  const segs = trimmed.split('/')
  for (const s of segs) {
    if (!s || s === '.' || s === '..') {
      throw new ZipSpliceError('INVALID_PATH', `Illegal path segment in: ${raw}`)
    }
  }
  return raw
}

function normalizeRootDir(rootDir: string): string {
  const cleaned = rootDir.replace(/^\/+|\/+$/g, '')
  if (!cleaned || cleaned.includes('/')) {
    return assertSafePath(cleaned, false)
  }
  return assertSafePath(cleaned, false)
}

function normalizePrefix(prefix: string): string {
  const cleaned = prefix.replace(/^\/+|\/+$/g, '')
  if (!cleaned) return ''
  return assertSafePath(cleaned, false)
}

/* ---------- ZIP 解析（EOCD + Central Directory + LFH 原始切片） ---------- */
function hasZip64ExtraField(view: DataView, start: number, len: number): boolean {
  let p = start
  const end = start + len
  while (p + 4 <= end) {
    const headerId = view.getUint16(p, true)
    const dataSize = view.getUint16(p + 2, true)
    if (headerId === 0x0001) return true
    p += 4 + dataSize
  }
  return false
}

export function parseZipDirectory(zipBytes: Uint8Array): ParsedZipDirectory {
  const len = zipBytes.byteLength
  if (len < 22) {
    throw new ZipSpliceError('INVALID_ZIP', 'ZIP buffer shorter than minimum EOCD size')
  }
  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, len)

  // 从末尾向前定位 EOCD（注释最长 65535 字节）
  const minPos = Math.max(0, len - 22 - 65535)
  let eocdPos = -1
  for (let pos = len - 22; pos >= minPos; pos--) {
    if (view.getUint32(pos, true) === SIG_EOCD) {
      const commentLen = view.getUint16(pos + 20, true)
      if (pos + 22 + commentLen === len) {
        eocdPos = pos
        break
      }
    }
  }
  if (eocdPos < 0) {
    throw new ZipSpliceError('INVALID_ZIP', 'EOCD record not found')
  }

  // 检测 ZIP64 EOCD Locator
  if (eocdPos >= 20 && view.getUint32(eocdPos - 20, true) === SIG_ZIP64_LOCATOR) {
    throw new ZipSpliceError('ZIP64_UNSUPPORTED', 'ZIP64 locator detected')
  }

  const diskNum = view.getUint16(eocdPos + 4, true)
  const cdDiskNum = view.getUint16(eocdPos + 6, true)
  const entriesOnDisk = view.getUint16(eocdPos + 8, true)
  const totalEntries = view.getUint16(eocdPos + 10, true)
  const cdSize = view.getUint32(eocdPos + 12, true)
  const cdOffset = view.getUint32(eocdPos + 16, true)

  if (totalEntries === 0xffff || entriesOnDisk === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    throw new ZipSpliceError('ZIP64_UNSUPPORTED', 'ZIP64 sentinel values in EOCD')
  }
  if (diskNum !== 0 || cdDiskNum !== 0 || entriesOnDisk !== totalEntries) {
    throw new ZipSpliceError('INVALID_ZIP', 'Multi-disk ZIP archives are not supported')
  }
  if (cdOffset + cdSize > eocdPos) {
    throw new ZipSpliceError('INVALID_ZIP', 'Central Directory extends beyond EOCD')
  }

  const entries = new Map<string, ParsedZipEntry>()
  let offset = cdOffset
  const cdEnd = cdOffset + cdSize

  for (let i = 0; i < totalEntries; i++) {
    if (offset + 46 > cdEnd) {
      throw new ZipSpliceError('INVALID_ZIP', 'Truncated Central Directory entry')
    }
    if (view.getUint32(offset, true) !== SIG_CDH) {
      throw new ZipSpliceError('INVALID_ZIP', `Invalid Central Directory signature at ${offset}`)
    }

    const flags = view.getUint16(offset + 8, true)
    const compressionMethod = view.getUint16(offset + 10, true)
    const modTime = view.getUint16(offset + 12, true)
    const modDate = view.getUint16(offset + 14, true)
    const entryCrc = view.getUint32(offset + 16, true)
    const compressedSize = view.getUint32(offset + 20, true)
    const uncompressedSize = view.getUint32(offset + 24, true)
    const nameLen = view.getUint16(offset + 28, true)
    const extraLen = view.getUint16(offset + 30, true)
    const commentLen = view.getUint16(offset + 32, true)
    const diskStart = view.getUint16(offset + 34, true)
    const externalAttr = view.getUint32(offset + 38, true)
    const localHeaderOffset = view.getUint32(offset + 42, true)

    if ((flags & 0x0001) !== 0) {
      throw new ZipSpliceError('ENCRYPTED_UNSUPPORTED', 'Encrypted ZIP entries are not supported')
    }
    if (
      compressedSize === 0xffffffff ||
      uncompressedSize === 0xffffffff ||
      localHeaderOffset === 0xffffffff ||
      diskStart === 0xffff
    ) {
      throw new ZipSpliceError('ZIP64_UNSUPPORTED', 'ZIP64 sentinel values in Central Directory entry')
    }

    const nextOffset = offset + 46 + nameLen + extraLen + commentLen
    if (nextOffset > cdEnd) {
      throw new ZipSpliceError('INVALID_ZIP', 'Central Directory entry exceeds directory size')
    }

    if (extraLen > 0 && hasZip64ExtraField(view, offset + 46 + nameLen, extraLen)) {
      throw new ZipSpliceError('ZIP64_UNSUPPORTED', 'ZIP64 extra field detected')
    }

    let name: string
    try {
      name = textDecoder.decode(zipBytes.subarray(offset + 46, offset + 46 + nameLen))
    } catch {
      throw new ZipSpliceError('INVALID_ZIP', 'Invalid UTF-8 filename in ZIP entry')
    }

    entries.set(name, {
      name,
      compressionMethod,
      crc32: entryCrc,
      compressedSize,
      uncompressedSize,
      externalAttr,
      localHeaderOffset,
      modTime,
      modDate,
      flags
    })
    offset = nextOffset
  }

  if (offset !== cdEnd) {
    throw new ZipSpliceError('INVALID_ZIP', 'Central Directory size mismatch')
  }

  return { entries, cdOffset, totalEntries }
}

function extractRawCompressedSlice(
  zipBytes: Uint8Array,
  view: DataView,
  cdOffset: number,
  entry: ParsedZipEntry
): Uint8Array {
  if (entry.compressionMethod !== METHOD_STORED && entry.compressionMethod !== METHOD_DEFLATE) {
    throw new ZipSpliceError('UNSUPPORTED_METHOD', `Unsupported compression method ${entry.compressionMethod} for ${entry.name}`)
  }
  const lfh = entry.localHeaderOffset
  if (lfh + 30 > cdOffset) {
    throw new ZipSpliceError('INVALID_ZIP', `Local File Header out of bounds for ${entry.name}`)
  }
  if (view.getUint32(lfh, true) !== SIG_LFH) {
    throw new ZipSpliceError('INVALID_ZIP', `Invalid Local File Header signature for ${entry.name}`)
  }
  const lfhMethod = view.getUint16(lfh + 8, true)
  if (lfhMethod !== entry.compressionMethod) {
    throw new ZipSpliceError('INVALID_ZIP', `Compression method mismatch for ${entry.name}`)
  }
  const lfhNameLen = view.getUint16(lfh + 26, true)
  const lfhExtraLen = view.getUint16(lfh + 28, true)
  const dataStart = lfh + 30 + lfhNameLen + lfhExtraLen
  const dataEnd = dataStart + entry.compressedSize
  if (dataEnd > cdOffset || dataEnd > zipBytes.byteLength) {
    throw new ZipSpliceError('INVALID_ZIP', `Compressed data out of bounds for ${entry.name}`)
  }
  return zipBytes.subarray(dataStart, dataEnd)
}

function normalizeExternalAttr(rawAttr: number, isDir: boolean): number {
  const unixMode = rawAttr >>> 16
  if (unixMode === 0) {
    return isDir ? UNIX_MODE_DIR : UNIX_MODE_FILE
  }
  if ((unixMode & 0o170000) === 0) {
    const fileType = isDir ? 0o040000 : 0o100000
    return ((((fileType | unixMode) << 16) | (rawAttr & 0xffff)) >>> 0)
  }
  return rawAttr >>> 0
}

/* ---------- 输出条目构造与一次性写入 ---------- */
interface OutputEntry {
  fullPath: string
  nameBytes: Uint8Array
  compressionMethod: number
  crc32: number
  compressedSize: number
  uncompressedSize: number
  externalAttr: number
  compressedData: Uint8Array
  localHeaderOffset: number
}

/**
 * 纯同步原始字节 ZIP 拼接函数：
 * 在浏览器 Web Worker 内零阻塞执行，在无 Worker 的测试/服务端环境可直接调用。
 */
export function spliceZip(input: ZipSpliceInput): Uint8Array {
  const rootDir = normalizeRootDir(input.rootDir)
  const bundleMap = new Map<string, SpliceBundleInput>()
  for (const b of input.bundles) {
    bundleMap.set(b.id, b)
  }

  for (const [bundleId, list] of Object.entries(input.keepEntries)) {
    if (Array.isArray(list) && list.length > 0 && !bundleMap.has(bundleId)) {
      throw new ZipSpliceError('MISSING_BUNDLE', `Missing base bundle "${bundleId}" required by keepEntries`)
    }
  }

  const outputMap = new Map<string, OutputEntry>()

  // 1. 直接切片基础分片中的保留条目（零解压、零重压）
  for (const bundle of input.bundles) {
    const kept = input.keepEntries[bundle.id] ?? []
    const parsed = parseZipDirectory(bundle.bytes)
    if (kept.length === 0) continue

    const prefix = normalizePrefix(bundle.prefix)
    const view = new DataView(bundle.bytes.buffer, bundle.bytes.byteOffset, bundle.bytes.byteLength)

    for (const relRaw of kept) {
      const rel = assertSafePath(relRaw, true)
      const entry = parsed.entries.get(rel)
      if (!entry) {
        throw new ZipSpliceError('MISSING_ENTRY', `Entry "${rel}" not found in bundle "${bundle.id}"`)
      }
      const compressedData = extractRawCompressedSlice(bundle.bytes, view, parsed.cdOffset, entry)
      const fullPath = `${rootDir}/${prefix ? `${prefix}/` : ''}${rel}`
      const isDir = fullPath.endsWith('/')
      outputMap.set(fullPath, {
        fullPath,
        nameBytes: textEncoder.encode(fullPath),
        compressionMethod: entry.compressionMethod,
        crc32: entry.crc32,
        compressedSize: entry.compressedSize,
        uncompressedSize: entry.uncompressedSize,
        externalAttr: normalizeExternalAttr(entry.externalAttr, isDir),
        compressedData,
        localHeaderOffset: 0
      })
    }
  }

  // 2. 压缩增量 overlayFiles（0 字节文件直接 STORED，同名覆盖基础包条目防止重复）
  for (const f of input.overlayFiles) {
    const rel = assertSafePath(f.path, false)
    const rawBytes = base64ToBytes(f.contentBase64)
    const isEmpty = rawBytes.byteLength === 0
    const compressedData = isEmpty ? rawBytes : deflateSync(rawBytes, { level: 6 })
    const compressionMethod = isEmpty ? METHOD_STORED : METHOD_DEFLATE
    const entryCrc = isEmpty ? 0 : crc32(rawBytes)
    const fullPath = `${rootDir}/${rel}`
    outputMap.set(fullPath, {
      fullPath,
      nameBytes: textEncoder.encode(fullPath),
      compressionMethod,
      crc32: entryCrc,
      compressedSize: compressedData.byteLength,
      uncompressedSize: rawBytes.byteLength,
      externalAttr: f.executable ? UNIX_MODE_EXEC : UNIX_MODE_FILE,
      compressedData,
      localHeaderOffset: 0
    })
  }

  // 3. 按 POSIX 完整路径字典序排序（UTF-16/ASCII 码点顺序，保证跨端 100% 确定性）
  const entries = [...outputMap.values()]
  entries.sort((a, b) => (a.fullPath < b.fullPath ? -1 : a.fullPath > b.fullPath ? 1 : 0))

  if (entries.length > 0xffff) {
    throw new ZipSpliceError('LIMIT_EXCEEDED', `Entry count ${entries.length} exceeds 32-bit ZIP limit`)
  }

  // 4. 预先计算精确总字节数，一次性分配输出缓冲区
  let cdOffset = 0
  let cdSize = 0
  for (const e of entries) {
    if (e.nameBytes.byteLength > 0xffff) {
      throw new ZipSpliceError('LIMIT_EXCEEDED', `Filename too long: ${e.fullPath}`)
    }
    e.localHeaderOffset = cdOffset
    cdOffset += 30 + e.nameBytes.byteLength + e.compressedSize
    cdSize += 46 + e.nameBytes.byteLength
  }

  const totalSize = cdOffset + cdSize + 22
  if (cdOffset >= 0xffffffff || cdSize >= 0xffffffff || totalSize >= 0xffffffff) {
    throw new ZipSpliceError('LIMIT_EXCEEDED', 'Output ZIP exceeds 32-bit ZIP size limit')
  }

  const out = new Uint8Array(totalSize)
  const outView = new DataView(out.buffer)

  // 5. 写 Local File Headers + 原始压缩数据
  let pos = 0
  for (const e of entries) {
    outView.setUint32(pos, SIG_LFH, true)
    outView.setUint16(pos + 4, VERSION_NEEDED, true)
    outView.setUint16(pos + 6, FLAG_UTF8, true)
    outView.setUint16(pos + 8, e.compressionMethod, true)
    outView.setUint16(pos + 10, DOS_TIME_2026_01_01, true)
    outView.setUint16(pos + 12, DOS_DATE_2026_01_01, true)
    outView.setUint32(pos + 14, e.crc32, true)
    outView.setUint32(pos + 18, e.compressedSize, true)
    outView.setUint32(pos + 22, e.uncompressedSize, true)
    outView.setUint16(pos + 26, e.nameBytes.byteLength, true)
    outView.setUint16(pos + 28, 0, true)
    pos += 30
    out.set(e.nameBytes, pos)
    pos += e.nameBytes.byteLength
    if (e.compressedSize > 0) {
      out.set(e.compressedData, pos)
      pos += e.compressedSize
    }
  }

  // 6. 写 Central Directory Headers
  for (const e of entries) {
    outView.setUint32(pos, SIG_CDH, true)
    outView.setUint16(pos + 4, VERSION_MADE_BY_UNIX, true)
    outView.setUint16(pos + 6, VERSION_NEEDED, true)
    outView.setUint16(pos + 8, FLAG_UTF8, true)
    outView.setUint16(pos + 10, e.compressionMethod, true)
    outView.setUint16(pos + 12, DOS_TIME_2026_01_01, true)
    outView.setUint16(pos + 14, DOS_DATE_2026_01_01, true)
    outView.setUint32(pos + 16, e.crc32, true)
    outView.setUint32(pos + 20, e.compressedSize, true)
    outView.setUint32(pos + 24, e.uncompressedSize, true)
    outView.setUint16(pos + 28, e.nameBytes.byteLength, true)
    outView.setUint16(pos + 30, 0, true)
    outView.setUint16(pos + 32, 0, true)
    outView.setUint16(pos + 34, 0, true)
    outView.setUint16(pos + 36, 0, true)
    outView.setUint32(pos + 38, e.externalAttr, true)
    outView.setUint32(pos + 42, e.localHeaderOffset, true)
    pos += 46
    out.set(e.nameBytes, pos)
    pos += e.nameBytes.byteLength
  }

  // 7. 写 End of Central Directory Record
  outView.setUint32(pos, SIG_EOCD, true)
  outView.setUint16(pos + 4, 0, true)
  outView.setUint16(pos + 6, 0, true)
  outView.setUint16(pos + 8, entries.length, true)
  outView.setUint16(pos + 10, entries.length, true)
  outView.setUint32(pos + 12, cdSize, true)
  outView.setUint32(pos + 16, cdOffset, true)
  outView.setUint16(pos + 20, 0, true)

  return out
}

export interface SpliceWorkerResponse {
  ok: true
  buffer: ArrayBuffer
}

export interface SpliceWorkerError {
  ok: false
  code: ZipSpliceErrorCode
  message: string
}

export type SpliceWorkerMessage = SpliceWorkerResponse | SpliceWorkerError

export interface SpliceWorkerOptions {
  transferInputs?: boolean
  signal?: AbortSignal
}

/**
 * 优先在 Dedicated Web Worker 中执行拼接并通过 Transferable ArrayBuffer 零拷贝回传；
 * 在无 Worker 的环境（如 Node/Vitest 单测）自动在当前线程运行同一纯函数 spliceZip。
 */
export async function spliceZipInWorker(input: ZipSpliceInput, options?: SpliceWorkerOptions): Promise<Uint8Array> {
  if (options?.signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError')
  }
  if (typeof Worker === 'undefined') {
    return spliceZip(input)
  }

  return new Promise<Uint8Array>((resolve, reject) => {
    let worker: Worker
    try {
      worker = new Worker(new URL('./zipSplice.worker.ts', import.meta.url), { type: 'module' })
    } catch (e) {
      reject(new ZipSpliceError('WORKER_ERROR', e instanceof Error ? e.message : 'Failed to spawn splice worker'))
      return
    }

    let settled = false
    const finish = (fn: () => void) => {
      if (settled) return
      settled = true
      options?.signal?.removeEventListener('abort', onAbort)
      worker.terminate()
      fn()
    }

    const onAbort = () => {
      finish(() => reject(new DOMException('Aborted', 'AbortError')))
    }
    options?.signal?.addEventListener('abort', onAbort, { once: true })

    worker.onmessage = (ev: MessageEvent<SpliceWorkerMessage>) => {
      const data = ev.data
      if (data && data.ok && data.buffer instanceof ArrayBuffer) {
        finish(() => resolve(new Uint8Array(data.buffer)))
      } else {
        const errData = data as SpliceWorkerError | undefined
        finish(() =>
          reject(new ZipSpliceError(errData?.code ?? 'WORKER_ERROR', errData?.message ?? 'Worker splice failed'))
        )
      }
    }

    worker.onerror = (ev: ErrorEvent) => {
      finish(() => reject(new ZipSpliceError('WORKER_ERROR', ev.message || 'Splice worker runtime error')))
    }

    worker.onmessageerror = () => {
      finish(() => reject(new ZipSpliceError('WORKER_ERROR', 'Splice worker message deserialization error')))
    }

    const transfer: Transferable[] = []
    if (options?.transferInputs) {
      const seen = new Set<ArrayBuffer>()
      for (const b of input.bundles) {
        if (
          b.bytes.buffer instanceof ArrayBuffer &&
          b.bytes.byteOffset === 0 &&
          b.bytes.byteLength === b.bytes.buffer.byteLength &&
          !seen.has(b.bytes.buffer)
        ) {
          seen.add(b.bytes.buffer)
          transfer.push(b.bytes.buffer)
        }
      }
    }

    try {
      worker.postMessage(input, transfer)
    } catch (e) {
      finish(() => reject(new ZipSpliceError('WORKER_ERROR', e instanceof Error ? e.message : 'Failed to post to splice worker')))
    }
  })
}
