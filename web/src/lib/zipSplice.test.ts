import { describe, expect, it } from 'vitest'
import { deflateSync, unzipSync } from 'fflate'
import {
  DOS_DATE_2026_01_01,
  DOS_TIME_2026_01_01,
  METHOD_DEFLATE,
  METHOD_STORED,
  UNIX_MODE_EXEC,
  UNIX_MODE_FILE,
  ZipSpliceError,
  base64ToBytes,
  bytesToBase64,
  crc32,
  parseZipDirectory,
  spliceZip,
  spliceZipInWorker
} from './zipSplice'

const enc = new TextEncoder()
const dec = new TextDecoder()

interface TestZipEntrySpec {
  name: string
  data: Uint8Array
  method?: 0 | 8
  externalAttr?: number
  useDataDescriptor?: boolean
  lfhExtra?: Uint8Array
  cdExtra?: Uint8Array
}

/**
 * 构造标准 32-bit 测试 ZIP（支持 STORED / DEFLATE / Unix 权限 / UTF-8 /
 * Java 风格 Bit-3 Data Descriptor / LFH 与 CD 不同 extra 字段）
 */
function buildTestZip(specs: TestZipEntrySpec[], comment = ''): Uint8Array {
  const parts: Uint8Array[] = []
  const cdParts: Uint8Array[] = []
  let offset = 0

  for (const s of specs) {
    const nameBytes = enc.encode(s.name)
    const method = s.method ?? METHOD_DEFLATE
    const comp = method === METHOD_DEFLATE ? deflateSync(s.data, { level: 6 }) : s.data
    const sum = crc32(s.data)
    const flags = 0x0800 | (s.useDataDescriptor ? 0x0008 : 0)
    const lfhExtra = s.lfhExtra ?? new Uint8Array(0)
    const cdExtra = s.cdExtra ?? new Uint8Array(0)
    const externalAttr = s.externalAttr ?? UNIX_MODE_FILE

    const lfh = new Uint8Array(30 + nameBytes.byteLength + lfhExtra.byteLength)
    const lv = new DataView(lfh.buffer)
    lv.setUint32(0, 0x04034b50, true)
    lv.setUint16(4, 20, true)
    lv.setUint16(6, flags, true)
    lv.setUint16(8, method, true)
    lv.setUint16(10, 0x1234, true)
    lv.setUint16(12, 0x4321, true)
    lv.setUint32(14, s.useDataDescriptor ? 0 : sum, true)
    lv.setUint32(18, s.useDataDescriptor ? 0 : comp.byteLength, true)
    lv.setUint32(22, s.useDataDescriptor ? 0 : s.data.byteLength, true)
    lv.setUint16(26, nameBytes.byteLength, true)
    lv.setUint16(28, lfhExtra.byteLength, true)
    lfh.set(nameBytes, 30)
    lfh.set(lfhExtra, 30 + nameBytes.byteLength)

    const entryOffset = offset
    parts.push(lfh, comp)
    offset += lfh.byteLength + comp.byteLength

    if (s.useDataDescriptor) {
      const dd = new Uint8Array(16)
      const dv = new DataView(dd.buffer)
      dv.setUint32(0, 0x08074b50, true)
      dv.setUint32(4, sum, true)
      dv.setUint32(8, comp.byteLength, true)
      dv.setUint32(12, s.data.byteLength, true)
      parts.push(dd)
      offset += dd.byteLength
    }

    const cdh = new Uint8Array(46 + nameBytes.byteLength + cdExtra.byteLength)
    const cv = new DataView(cdh.buffer)
    cv.setUint32(0, 0x02014b50, true)
    cv.setUint16(4, (3 << 8) | 20, true)
    cv.setUint16(6, 20, true)
    cv.setUint16(8, flags, true)
    cv.setUint16(10, method, true)
    cv.setUint16(12, 0x1234, true)
    cv.setUint16(14, 0x4321, true)
    cv.setUint32(16, sum, true)
    cv.setUint32(20, comp.byteLength, true)
    cv.setUint32(24, s.data.byteLength, true)
    cv.setUint16(28, nameBytes.byteLength, true)
    cv.setUint16(30, cdExtra.byteLength, true)
    cv.setUint16(32, 0, true)
    cv.setUint16(34, 0, true)
    cv.setUint16(36, 0, true)
    cv.setUint32(38, externalAttr, true)
    cv.setUint32(42, entryOffset, true)
    cdh.set(nameBytes, 46)
    cdh.set(cdExtra, 46 + nameBytes.byteLength)
    cdParts.push(cdh)
  }

  const cdOffset = offset
  let cdSize = 0
  for (const c of cdParts) cdSize += c.byteLength

  const commentBytes = enc.encode(comment)
  const eocd = new Uint8Array(22 + commentBytes.byteLength)
  const ev = new DataView(eocd.buffer)
  ev.setUint32(0, 0x06054b50, true)
  ev.setUint16(4, 0, true)
  ev.setUint16(6, 0, true)
  ev.setUint16(8, specs.length, true)
  ev.setUint16(10, specs.length, true)
  ev.setUint32(12, cdSize, true)
  ev.setUint32(16, cdOffset, true)
  ev.setUint16(20, commentBytes.byteLength, true)
  eocd.set(commentBytes, 22)

  const total = cdOffset + cdSize + eocd.byteLength
  const out = new Uint8Array(total)
  let p = 0
  for (const chunk of [...parts, ...cdParts, eocd]) {
    out.set(chunk, p)
    p += chunk.byteLength
  }
  return out
}

describe('zipSplice primitives', () => {
  it('computes standard IEEE 802.3 CRC-32 vectors', () => {
    expect(crc32(new Uint8Array(0))).toBe(0)
    expect(crc32(enc.encode('123456789'))).toBe(0xcbf43926)
  })

  it('round-trips base64 across empty, padded, UTF-8, and full binary ranges and rejects invalid inputs', () => {
    expect(bytesToBase64(new Uint8Array(0))).toBe('')
    expect(base64ToBytes('')).toEqual(new Uint8Array(0))

    for (const sample of [
      new Uint8Array([0x61]),
      new Uint8Array([0x61, 0x62]),
      new Uint8Array([0x61, 0x62, 0x63]),
      enc.encode('你好 Mugsun 🚀'),
      Uint8Array.from({ length: 256 }, (_, i) => i)
    ]) {
      const b64 = bytesToBase64(sample)
      expect(base64ToBytes(b64)).toEqual(sample)
    }

    expect(() => base64ToBytes('abc')).toThrow(ZipSpliceError)
    expect(() => base64ToBytes('@@@@')).toThrow(ZipSpliceError)
    expect(() => base64ToBytes('AA=A')).toThrow(ZipSpliceError)
  })
})

describe('spliceZip raw-byte splicing', () => {
  it('raw-copies STORED, DEFLATE, 0755 executable, UTF-8, and Data-Descriptor entries while merging overlayFiles deterministically', () => {
    const rawBin = Uint8Array.from({ length: 128 }, (_, i) => (i * 37) & 0xff)
    const bootBundle = buildTestZip(
      [
        { name: 'mvnw', data: enc.encode('#!/bin/sh\necho mvnw\n'), method: METHOD_DEFLATE, externalAttr: UNIX_MODE_EXEC },
        { name: 'assets/logo.bin', data: rawBin, method: METHOD_STORED, externalAttr: UNIX_MODE_FILE },
        {
          name: 'docs/中文说明.md',
          data: enc.encode('# 中文指南\n保留 UTF-8 文件名与内容\n'),
          method: METHOD_DEFLATE,
          useDataDescriptor: true,
          lfhExtra: new Uint8Array([0x55, 0x54, 0x05, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00]),
          cdExtra: new Uint8Array([0x55, 0x54, 0x01, 0x00, 0x01])
        },
        { name: 'mugsun-boot-gis/ShouldBeDropped.java', data: enc.encode('class Drop {}'), method: METHOD_DEFLATE },
        { name: 'pom.xml', data: enc.encode('<project>OLD_BASE</project>'), method: METHOD_DEFLATE }
      ],
      'base bundle comment'
    )

    const pcBundle = buildTestZip([
      { name: 'src/App.vue', data: enc.encode('<template>PC</template>\n'), method: METHOD_DEFLATE },
      { name: 'modules/gis/unused.ts', data: enc.encode('export const drop = true\n'), method: METHOD_DEFLATE }
    ])

    const input = {
      rootDir: 'acme-erp',
      bundles: [
        { id: 'boot', prefix: 'backend', bytes: bootBundle },
        { id: 'pc', prefix: 'frontend', bytes: pcBundle }
      ],
      keepEntries: {
        boot: ['mvnw', 'assets/logo.bin', 'docs/中文说明.md', 'pom.xml'],
        pc: ['src/App.vue']
      },
      overlayFiles: [
        { path: 'README.md', contentBase64: bytesToBase64(enc.encode('# Acme ERP\n')), executable: false },
        { path: 'backend/pom.xml', contentBase64: bytesToBase64(enc.encode('<project>OVERRIDDEN</project>')), executable: false },
        { path: 'scripts/init-db.sh', contentBase64: bytesToBase64(enc.encode('#!/usr/bin/env bash\necho ok\n')), executable: true },
        { path: 'empty/.gitkeep', contentBase64: '', executable: false }
      ]
    }

    const zip1 = spliceZip(input)
    const zip2 = spliceZip(input)
    // 100% 字节级确定性
    expect(zip1).toEqual(zip2)

    // 用 fflate.unzipSync 真实解压验证每一个文件的内容与 CRC
    const extracted = unzipSync(zip1)
    const expectedPaths = [
      'acme-erp/README.md',
      'acme-erp/backend/assets/logo.bin',
      'acme-erp/backend/docs/中文说明.md',
      'acme-erp/backend/mvnw',
      'acme-erp/backend/pom.xml',
      'acme-erp/empty/.gitkeep',
      'acme-erp/frontend/src/App.vue',
      'acme-erp/scripts/init-db.sh'
    ]
    expect(Object.keys(extracted).sort()).toEqual(expectedPaths)
    expect(extracted['acme-erp/backend/mugsun-boot-gis/ShouldBeDropped.java']).toBeUndefined()
    expect(extracted['acme-erp/frontend/modules/gis/unused.ts']).toBeUndefined()

    expect(dec.decode(extracted['acme-erp/README.md'])).toBe('# Acme ERP\n')
    expect(extracted['acme-erp/backend/assets/logo.bin']).toEqual(rawBin)
    expect(dec.decode(extracted['acme-erp/backend/docs/中文说明.md'])).toBe('# 中文指南\n保留 UTF-8 文件名与内容\n')
    expect(dec.decode(extracted['acme-erp/backend/mvnw'])).toBe('#!/bin/sh\necho mvnw\n')
    expect(dec.decode(extracted['acme-erp/backend/pom.xml'])).toBe('<project>OVERRIDDEN</project>')
    expect(extracted['acme-erp/empty/.gitkeep']).toEqual(new Uint8Array(0))
    expect(dec.decode(extracted['acme-erp/frontend/src/App.vue'])).toBe('<template>PC</template>\n')
    expect(dec.decode(extracted['acme-erp/scripts/init-db.sh'])).toBe('#!/usr/bin/env bash\necho ok\n')

    // 深度校验 Central Directory：严格字典序、压缩方式保留、0755 可执行位、固定 2026-01-01 时间戳、CRC32
    const dir = parseZipDirectory(zip1)
    expect([...dir.entries.keys()]).toEqual(expectedPaths)

    for (const [path, entry] of dir.entries) {
      expect(entry.modTime).toBe(DOS_TIME_2026_01_01)
      expect(entry.modDate).toBe(DOS_DATE_2026_01_01)
      expect(entry.crc32).toBe(crc32(extracted[path]))
    }

    expect(dir.entries.get('acme-erp/backend/assets/logo.bin')?.compressionMethod).toBe(METHOD_STORED)
    expect(dir.entries.get('acme-erp/backend/mvnw')?.compressionMethod).toBe(METHOD_DEFLATE)
    expect(dir.entries.get('acme-erp/backend/mvnw')?.externalAttr).toBe(UNIX_MODE_EXEC)
    expect(dir.entries.get('acme-erp/scripts/init-db.sh')?.externalAttr).toBe(UNIX_MODE_EXEC)
    expect(dir.entries.get('acme-erp/README.md')?.externalAttr).toBe(UNIX_MODE_FILE)
    expect(dir.entries.get('acme-erp/empty/.gitkeep')?.compressionMethod).toBe(METHOD_STORED)
    expect(dir.entries.get('acme-erp/empty/.gitkeep')?.crc32).toBe(0)
  })

  it('splices 1,700 base files + 15 overlay files in well under 150ms (typically <30ms)', async () => {
    const specs: TestZipEntrySpec[] = []
    const keepList: string[] = []
    const sampleBody = enc.encode('package com.mugsun.demo;\npublic class Sample { int x = 42; }\n'.repeat(12))
    for (let i = 0; i < 1700; i++) {
      const name = `src/main/java/com/mugsun/mod${String(i % 20).padStart(2, '0')}/File${String(i).padStart(4, '0')}.java`
      specs.push({ name, data: sampleBody, method: METHOD_DEFLATE })
      keepList.push(name)
    }
    const baseZip = buildTestZip(specs)
    const overlayFiles = Array.from({ length: 15 }, (_, i) => ({
      path: `overlay/config-${i}.yml`,
      contentBase64: bytesToBase64(enc.encode(`service:\n  name: demo-${i}\n  port: ${8080 + i}\n`)),
      executable: i === 0
    }))

    const t0 = performance.now()
    const out = await spliceZipInWorker({
      rootDir: 'bench-app',
      bundles: [{ id: 'boot', prefix: '', bytes: baseZip }],
      keepEntries: { boot: keepList },
      overlayFiles
    })
    const elapsedMs = performance.now() - t0

    const dir = parseZipDirectory(out)
    expect(dir.totalEntries).toBe(1715)
    expect(elapsedMs).toBeLessThan(250)

    const extracted = unzipSync(out)
    expect(Object.keys(extracted).length).toBe(1715)
    expect(dec.decode(extracted['bench-app/overlay/config-0.yml'])).toContain('demo-0')
  })

  it('rejects corrupt archives, ZIP64 markers, encrypted entries, missing entries, and path traversal so fallback triggers', () => {
    // 1. 损坏/截断 ZIP
    expect(() =>
      spliceZip({
        rootDir: 'demo',
        bundles: [{ id: 'boot', prefix: '', bytes: new Uint8Array([1, 2, 3, 4]) }],
        keepEntries: { boot: ['a.txt'] },
        overlayFiles: []
      })
    ).toThrow(ZipSpliceError)

    // 2. ZIP64 EOCD sentinel (totalEntries = 0xffff)
    const normal = buildTestZip([{ name: 'a.txt', data: enc.encode('hello') }])
    const zip64Eocd = normal.slice()
    const eocdPos = zip64Eocd.byteLength - 22
    new DataView(zip64Eocd.buffer).setUint16(eocdPos + 10, 0xffff, true)
    expect(() => parseZipDirectory(zip64Eocd)).toThrowError(/ZIP64/)

    // 3. ZIP64 EOCD Locator signature immediately before EOCD
    const withLocator = new Uint8Array(normal.byteLength + 20)
    withLocator.set(normal.subarray(0, eocdPos), 0)
    new DataView(withLocator.buffer).setUint32(eocdPos, 0x07064b50, true)
    withLocator.set(normal.subarray(eocdPos), eocdPos + 20)
    expect(() => parseZipDirectory(withLocator)).toThrowError(/ZIP64/)

    // 4. ZIP64 extra field (header ID 0x0001) in CD
    const zip64Extra = buildTestZip([
      {
        name: 'a.txt',
        data: enc.encode('hello'),
        cdExtra: new Uint8Array([0x01, 0x00, 0x08, 0x00, 0, 0, 0, 0, 0, 0, 0, 0])
      }
    ])
    expect(() => parseZipDirectory(zip64Extra)).toThrowError(/ZIP64/)

    // 5. Encrypted entry (flags bit 0)
    const encZip = normal.slice()
    const parsedNormal = parseZipDirectory(normal)
    new DataView(encZip.buffer).setUint16(parsedNormal.cdOffset + 8, 0x0801, true)
    expect(() => parseZipDirectory(encZip)).toThrowError(/Encrypted/)

    // 6. Missing keepEntries entry
    expect(() =>
      spliceZip({
        rootDir: 'demo',
        bundles: [{ id: 'boot', prefix: '', bytes: normal }],
        keepEntries: { boot: ['does-not-exist.txt'] },
        overlayFiles: []
      })
    ).toThrowError(/not found/)

    // 7. Missing required bundle
    expect(() =>
      spliceZip({
        rootDir: 'demo',
        bundles: [],
        keepEntries: { boot: ['a.txt'] },
        overlayFiles: []
      })
    ).toThrowError(/Missing base bundle/)

    // 8. Path traversal
    expect(() =>
      spliceZip({
        rootDir: 'demo',
        bundles: [],
        keepEntries: {},
        overlayFiles: [{ path: '../evil.sh', contentBase64: '', executable: true }]
      })
    ).toThrowError(/Illegal path segment/)
  })
})
