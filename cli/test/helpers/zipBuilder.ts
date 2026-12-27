import { deflateRawSync } from 'node:zlib';

export interface RawZipEntryInput {
  /** Entry path; Buffer lets tests inject raw NUL or invalid UTF-8 bytes */
  name: string | Buffer;
  content?: string | Buffer;
  /** Full 16-bit Unix st_mode (e.g. 0o100755, 0o100644, 0o120777 symlink, 0o104755 setuid) */
  unixMode?: number;
  /** Use DEFLATE compression (default: true for non-empty files) */
  compress?: boolean;
  /** General purpose bit flag (bit 0 = encrypted) */
  flags?: number;
}

const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Minimal spec-compliant binary ZIP writer that intentionally allows arbitrary entry
 * filenames and Unix external attributes so tests can construct genuine Zip-Slip,
 * symlink, NUL-byte, and permission-bit fixtures.
 */
export function buildRawZip(entries: RawZipEntryInput[]): Buffer {
  const localChunks: Buffer[] = [];
  const centralChunks: Buffer[] = [];
  let offset = 0;

  for (const item of entries) {
    const nameBuf = Buffer.isBuffer(item.name) ? item.name : Buffer.from(item.name, 'utf8');
    const dataBuf =
      item.content === undefined
        ? Buffer.alloc(0)
        : Buffer.isBuffer(item.content)
          ? item.content
          : Buffer.from(item.content, 'utf8');

    const isDir = nameBuf.length > 0 && nameBuf[nameBuf.length - 1] === 0x2f;
    const useDeflate = item.compress ?? (!isDir && dataBuf.length > 0);
    const compressedBuf = useDeflate ? deflateRawSync(dataBuf) : dataBuf;
    const method = useDeflate ? 8 : 0;
    const crc = crc32(dataBuf);
    const flags = (item.flags ?? 0) | 0x0800; // UTF-8 flag unless caller sets encrypted bit

    const unixMode = item.unixMode ?? (isDir ? 0o040755 : 0o100644);
    const externalAttrs = ((unixMode & 0xffff) << 16) >>> 0;

    // Local File Header (30 bytes + name)
    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4); // version needed
    lfh.writeUInt16LE(flags, 6);
    lfh.writeUInt16LE(method, 8);
    lfh.writeUInt16LE(0, 10); // mod time
    lfh.writeUInt16LE(0x5c21, 12); // mod date (2026-01-01)
    lfh.writeUInt32LE(crc, 14);
    lfh.writeUInt32LE(compressedBuf.length, 18);
    lfh.writeUInt32LE(dataBuf.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    lfh.writeUInt16LE(0, 28); // extra len

    localChunks.push(lfh, nameBuf, compressedBuf);

    // Central Directory Header (46 bytes + name)
    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE((3 << 8) | 20, 4); // version made by: Unix (3) + spec 2.0
    cdh.writeUInt16LE(20, 6); // version needed
    cdh.writeUInt16LE(flags, 8);
    cdh.writeUInt16LE(method, 10);
    cdh.writeUInt16LE(0, 12);
    cdh.writeUInt16LE(0x5c21, 14);
    cdh.writeUInt32LE(crc, 16);
    cdh.writeUInt32LE(compressedBuf.length, 20);
    cdh.writeUInt32LE(dataBuf.length, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt16LE(0, 30); // extra len
    cdh.writeUInt16LE(0, 32); // comment len
    cdh.writeUInt16LE(0, 34); // disk start
    cdh.writeUInt16LE(0, 36); // internal attrs
    cdh.writeUInt32LE(externalAttrs, 38);
    cdh.writeUInt32LE(offset, 42);

    centralChunks.push(cdh, nameBuf);

    offset += lfh.length + nameBuf.length + compressedBuf.length;
  }

  const centralSize = centralChunks.reduce((sum, b) => sum + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localChunks, ...centralChunks, eocd]);
}
