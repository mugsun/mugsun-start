import { createWriteStream } from 'node:fs';
import { chmod, lstat, mkdir, readdir } from 'node:fs/promises';
import { dirname, isAbsolute, resolve, sep } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import yauzl from 'yauzl';
import { t } from './i18n.js';
import type { ExtractResult, Locale } from './types.js';

export const MAX_ZIP_ENTRIES = 20_000;
export const MAX_SINGLE_FILE_BYTES = 64 * 1024 * 1024; // 64 MiB
export const MAX_TOTAL_EXTRACTED_BYTES = 512 * 1024 * 1024; // 512 MiB

const S_IFMT = 0o170000;
const S_IFLNK = 0o120000;
const S_IFIFO = 0o010000;
const S_IFCHR = 0o020000;
const S_IFBLK = 0o060000;
const S_IFSOCK = 0o140000;

const utf8Decoder = new TextDecoder('utf-8', { fatal: true });

export class TargetDirectoryError extends Error {
  readonly exitCode = 2;

  constructor(message: string) {
    super(message);
    this.name = 'TargetDirectoryError';
  }
}

export class ZipSecurityError extends Error {
  readonly exitCode = 1;
  readonly reason: string;
  readonly entryPath: string;

  constructor(reason: string, entryPath: string, message: string) {
    super(message);
    this.name = 'ZipSecurityError';
    this.reason = reason;
    this.entryPath = entryPath;
  }
}

export async function assertTargetDirReady(
  targetDir: string,
  force: boolean,
  locale: Locale,
): Promise<string> {
  const resolved = resolve(targetDir);
  try {
    const stat = await lstat(resolved);
    if (stat.isSymbolicLink()) {
      throw new TargetDirectoryError(
        t(
          locale,
          `目标路径是符号链接，拒绝写入：${resolved}`,
          `Refusing to extract into symbolic link target: ${resolved}`,
        ),
      );
    }
    if (!stat.isDirectory()) {
      throw new TargetDirectoryError(
        t(
          locale,
          `目标路径已存在且不是目录：${resolved}`,
          `Target path exists and is not a directory: ${resolved}`,
        ),
      );
    }
    const existing = await readdir(resolved);
    if (existing.length > 0 && !force) {
      throw new TargetDirectoryError(
        t(
          locale,
          `目标目录非空：${resolved}（如需覆盖请显式传入 --force）`,
          `Target directory is not empty: ${resolved} (pass --force to overwrite)`,
        ),
      );
    }
  } catch (err) {
    if (err instanceof TargetDirectoryError) {
      throw err;
    }
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code !== 'ENOENT') {
      throw err;
    }
  }
  return resolved;
}

function decodeRawEntryName(raw: Buffer | string, locale: Locale): string {
  if (Buffer.isBuffer(raw)) {
    if (raw.includes(0)) {
      throw new ZipSecurityError(
        'nulByte',
        raw.toString('hex'),
        t(locale, 'ZIP 条目路径包含空字节（\\0），已拒绝解压', 'Rejected ZIP entry containing NUL byte'),
      );
    }
    try {
      return utf8Decoder.decode(raw);
    } catch {
      throw new ZipSecurityError(
        'invalidUtf8',
        raw.toString('hex'),
        t(locale, 'ZIP 条目文件名不是合法 UTF-8，已拒绝解压', 'Rejected ZIP entry with invalid UTF-8 filename'),
      );
    }
  }
  if (raw.includes('\0')) {
    throw new ZipSecurityError(
      'nulByte',
      raw,
      t(locale, 'ZIP 条目路径包含空字节（\\0），已拒绝解压', 'Rejected ZIP entry containing NUL byte'),
    );
  }
  return raw;
}

/**
 * Validate raw POSIX ZIP entry path before any normalization or root stripping.
 * Returns normalized relative segments and whether entry represents a directory.
 */
export function validateRawZipEntryPath(
  entryName: string,
  locale: Locale,
): { segments: string[]; isDir: boolean } {
  if (!entryName) {
    throw new ZipSecurityError(
      'emptyPath',
      entryName,
      t(locale, 'ZIP 条目路径为空，已拒绝解压', 'Rejected empty ZIP entry path'),
    );
  }

  // Reject control characters including NUL, CR, LF
  for (let i = 0; i < entryName.length; i++) {
    const code = entryName.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) {
      throw new ZipSecurityError(
        'controlChar',
        entryName,
        t(
          locale,
          `ZIP 条目路径包含非法控制字符，已拒绝解压：${JSON.stringify(entryName)}`,
          `Rejected ZIP entry with control character: ${JSON.stringify(entryName)}`,
        ),
      );
    }
  }

  // Reject backslashes (Windows traversal / mixed separators)
  if (entryName.includes('\\')) {
    throw new ZipSecurityError(
      'backslash',
      entryName,
      t(
        locale,
        `ZIP 条目路径包含反斜杠，已拒绝解压：${entryName}`,
        `Rejected ZIP entry containing backslash: ${entryName}`,
      ),
    );
  }

  // Reject absolute paths (POSIX / or Windows drive prefix C: or UNC)
  if (
    entryName.startsWith('/') ||
    /^[A-Za-z]:/.test(entryName) ||
    isAbsolute(entryName)
  ) {
    throw new ZipSecurityError(
      'absolutePath',
      entryName,
      t(
        locale,
        `ZIP 条目为绝对路径或含盘符，已拒绝解压：${entryName}`,
        `Rejected absolute or drive-prefixed ZIP entry: ${entryName}`,
      ),
    );
  }

  const isDir = entryName.endsWith('/');
  const trimmed = isDir ? entryName.slice(0, -1) : entryName;
  if (!trimmed) {
    throw new ZipSecurityError(
      'emptyPath',
      entryName,
      t(locale, 'ZIP 条目指向根目录，已拒绝解压', 'Rejected root-only ZIP entry'),
    );
  }

  const segments = trimmed.split('/');
  for (const seg of segments) {
    if (!seg || seg === '.' || seg === '..') {
      throw new ZipSecurityError(
        'pathTraversal',
        entryName,
        t(
          locale,
          `检测到 Zip-Slip 路径穿越条目，已拒绝解压：${entryName}`,
          `Rejected Zip-Slip traversal entry: ${entryName}`,
        ),
      );
    }
    if (/^[A-Za-z]:/.test(seg)) {
      throw new ZipSecurityError(
        'drivePrefix',
        entryName,
        t(
          locale,
          `ZIP 条目包含盘符前缀，已拒绝解压：${entryName}`,
          `Rejected ZIP entry containing drive prefix: ${entryName}`,
        ),
      );
    }
  }

  return { segments, isDir };
}

function validateUnixAttributes(
  entry: yauzl.Entry,
  entryName: string,
  locale: Locale,
): { unixMode: number; isExecutable: boolean } {
  const unixMode = (entry.externalFileAttributes >>> 16) & 0xffff;
  const fileType = unixMode & S_IFMT;

  if (fileType === S_IFLNK) {
    throw new ZipSecurityError(
      'symlink',
      entryName,
      t(
        locale,
        `ZIP 包含符号链接条目，已拒绝解压：${entryName}`,
        `Rejected symlink entry in ZIP archive: ${entryName}`,
      ),
    );
  }

  if (
    fileType === S_IFIFO ||
    fileType === S_IFCHR ||
    fileType === S_IFBLK ||
    fileType === S_IFSOCK
  ) {
    throw new ZipSecurityError(
      'specialFile',
      entryName,
      t(
        locale,
        `ZIP 包含特殊设备/管道条目，已拒绝解压：${entryName}`,
        `Rejected special device/FIFO/socket entry in ZIP archive: ${entryName}`,
      ),
    );
  }

  // Strip setuid/setgid/sticky bits and only inspect rwx permission bits.
  const perms = unixMode & 0o777;
  const isExecutable = (perms & 0o111) !== 0;

  return { unixMode: perms, isExecutable };
}

interface ValidatedEntry {
  entry: yauzl.Entry;
  rawName: string;
  segments: string[];
  isDir: boolean;
  isExecutable: boolean;
}

function openZipBuffer(buffer: Buffer): Promise<yauzl.ZipFile> {
  return new Promise((resolveZip, rejectZip) => {
    yauzl.fromBuffer(
      buffer,
      {
        lazyEntries: true,
        autoClose: false,
        decodeStrings: false,
        validateEntrySizes: true,
      },
      (err, zipfile) => {
        if (err || !zipfile) {
          rejectZip(err ?? new Error('Failed to open ZIP buffer'));
          return;
        }
        resolveZip(zipfile);
      },
    );
  });
}

function readAllEntries(
  zipfile: yauzl.ZipFile,
  locale: Locale,
): Promise<ValidatedEntry[]> {
  return new Promise((resolveEntries, rejectEntries) => {
    const entries: ValidatedEntry[] = [];
    let declaredTotalBytes = 0;

    const fail = (err: Error) => {
      zipfile.removeAllListeners();
      rejectEntries(err);
    };

    zipfile.on('error', (err) => fail(err));

    zipfile.on('entry', (entry: yauzl.Entry) => {
      try {
        if (entries.length >= MAX_ZIP_ENTRIES) {
          throw new ZipSecurityError(
            'tooManyEntries',
            '',
            t(
              locale,
              `ZIP 条目数量超过安全上限（${MAX_ZIP_ENTRIES}），已拒绝解压`,
              `ZIP archive exceeds maximum entry limit (${MAX_ZIP_ENTRIES})`,
            ),
          );
        }

        if ((entry.generalPurposeBitFlag & 0x1) !== 0) {
          throw new ZipSecurityError(
            'encryptedEntry',
            '',
            t(
              locale,
              'ZIP 包含加密条目，已拒绝解压',
              'Rejected encrypted entry in ZIP archive',
            ),
          );
        }

        const rawName = decodeRawEntryName(
          entry.fileName as unknown as Buffer | string,
          locale,
        );
        const { segments, isDir } = validateRawZipEntryPath(rawName, locale);
        const { isExecutable } = validateUnixAttributes(entry, rawName, locale);

        if (!isDir) {
          if (entry.uncompressedSize > MAX_SINGLE_FILE_BYTES) {
            throw new ZipSecurityError(
              'fileTooLarge',
              rawName,
              t(
                locale,
                `单个文件超出大小上限（${rawName}），已拒绝解压`,
                `ZIP entry exceeds max single-file size: ${rawName}`,
              ),
            );
          }
          declaredTotalBytes += entry.uncompressedSize;
          if (declaredTotalBytes > MAX_TOTAL_EXTRACTED_BYTES) {
            throw new ZipSecurityError(
              'archiveTooLarge',
              rawName,
              t(
                locale,
                'ZIP 解压总大小超出安全上限，已拒绝解压',
                'ZIP archive total uncompressed size exceeds safety limit',
              ),
            );
          }
        }

        entries.push({
          entry,
          rawName,
          segments,
          isDir,
          isExecutable,
        });
        zipfile.readEntry();
      } catch (err) {
        fail(err instanceof Error ? err : new Error(String(err)));
      }
    });

    zipfile.on('end', () => {
      zipfile.removeAllListeners();
      resolveEntries(entries);
    });

    zipfile.readEntry();
  });
}

function detectCommonRoot(entries: ValidatedEntry[]): string | undefined {
  if (entries.length === 0) return undefined;
  const firstRoot = entries[0]?.segments[0];
  if (!firstRoot) return undefined;

  for (const item of entries) {
    if (item.segments[0] !== firstRoot) {
      return undefined;
    }
    // A bare file at top level (segments.length === 1 && !isDir) means there is no single wrapper dir.
    if (item.segments.length === 1 && !item.isDir) {
      return undefined;
    }
  }
  return firstRoot;
}

async function ensureSafeSubdir(
  resolvedRoot: string,
  relSegments: string[],
  locale: Locale,
): Promise<void> {
  let cursor = resolvedRoot;
  for (const seg of relSegments) {
    cursor = resolve(cursor, seg);
    if (!cursor.startsWith(resolvedRoot + sep)) {
      throw new ZipSecurityError(
        'pathEscape',
        relSegments.join('/'),
        t(
          locale,
          `解析后的目录越出目标目录边界：${cursor}`,
          `Resolved directory escapes target directory boundary: ${cursor}`,
        ),
      );
    }
    try {
      const st = await lstat(cursor);
      if (st.isSymbolicLink()) {
        throw new ZipSecurityError(
          'diskSymlink',
          relSegments.join('/'),
          t(
            locale,
            `目标目录中存在符号链接路径，拒绝写入：${cursor}`,
            `Refusing to traverse symbolic link inside target directory: ${cursor}`,
          ),
        );
      }
      if (!st.isDirectory()) {
        throw new ZipSecurityError(
          'pathConflict',
          relSegments.join('/'),
          t(
            locale,
            `目标路径存在同名文件导致目录冲突：${cursor}`,
            `File/directory collision at: ${cursor}`,
          ),
        );
      }
    } catch (err) {
      if (err instanceof ZipSecurityError) throw err;
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === 'ENOENT') {
        await mkdir(cursor, { recursive: false });
      } else {
        throw err;
      }
    }
  }
}

function openEntryStream(
  zipfile: yauzl.ZipFile,
  entry: yauzl.Entry,
): Promise<NodeJS.ReadableStream> {
  return new Promise((res, rej) => {
    zipfile.openReadStream(entry, (err, stream) => {
      if (err || !stream) {
        rej(err ?? new Error('Failed to open ZIP entry stream'));
        return;
      }
      res(stream);
    });
  });
}

export interface ExtractZipOptions {
  buffer: Buffer;
  targetDir: string;
  force?: boolean;
  stripCommonRoot?: boolean;
  locale: Locale;
  maxSingleFileBytes?: number;
  maxTotalBytes?: number;
}

export async function extractZipSafely(
  options: ExtractZipOptions,
): Promise<ExtractResult> {
  const {
    buffer,
    targetDir,
    force = false,
    stripCommonRoot = true,
    locale,
    maxSingleFileBytes = MAX_SINGLE_FILE_BYTES,
    maxTotalBytes = MAX_TOTAL_EXTRACTED_BYTES,
  } = options;

  const resolvedTarget = await assertTargetDirReady(targetDir, force, locale);
  const zipfile = await openZipBuffer(buffer);

  try {
    // Pass 1: Exhaustively validate EVERY entry in the Central Directory before touching disk.
    const validated = await readAllEntries(zipfile, locale);

    const commonRoot = stripCommonRoot ? detectCommonRoot(validated) : undefined;

    interface PlannedWrite {
      item: ValidatedEntry;
      relSegments: string[];
      destPath: string;
    }

    const planned: PlannedWrite[] = [];
    const seenPaths = new Map<string, 'file' | 'dir'>();

    for (const item of validated) {
      const relSegments = commonRoot ? item.segments.slice(1) : item.segments;
      if (relSegments.length === 0) {
        // Stripped root directory entry itself
        continue;
      }

      const relPosix = relSegments.join('/');
      const destPath = resolve(resolvedTarget, ...relSegments);

      // Strict containment check after path.resolve()
      if (!destPath.startsWith(resolvedTarget + sep)) {
        throw new ZipSecurityError(
          'pathEscape',
          item.rawName,
          t(
            locale,
            `解析后路径越出目标目录边界，已拒绝解压：${item.rawName}`,
            `Resolved path escapes target directory boundary: ${item.rawName}`,
          ),
        );
      }

      const kind = item.isDir ? 'dir' : 'file';
      const prev = seenPaths.get(relPosix);
      if (prev && prev !== kind) {
        throw new ZipSecurityError(
          'pathConflict',
          item.rawName,
          t(
            locale,
            `ZIP 内存在同名文件与目录冲突：${relPosix}`,
            `Conflicting file and directory entry in ZIP: ${relPosix}`,
          ),
        );
      }
      seenPaths.set(relPosix, kind);

      planned.push({ item, relSegments, destPath });
    }

    // Pass 2: Safe disk materialization (only reached once Pass 1 passes 100%).
    await mkdir(resolvedTarget, { recursive: true });

    let fileCount = 0;
    let dirCount = 0;
    let executableCount = 0;
    let totalBytes = 0;

    for (const op of planned) {
      if (op.item.isDir) {
        await ensureSafeSubdir(resolvedTarget, op.relSegments, locale);
        dirCount += 1;
        continue;
      }

      const parentSegments = op.relSegments.slice(0, -1);
      if (parentSegments.length > 0) {
        await ensureSafeSubdir(resolvedTarget, parentSegments, locale);
      } else {
        await mkdir(dirname(op.destPath), { recursive: true });
      }

      // Check destination itself isn't an existing symlink
      try {
        const existingStat = await lstat(op.destPath);
        if (existingStat.isSymbolicLink()) {
          throw new ZipSecurityError(
            'diskSymlink',
            op.item.rawName,
            t(
              locale,
              `目标文件是符号链接，拒绝覆盖：${op.destPath}`,
              `Refusing to overwrite symbolic link: ${op.destPath}`,
            ),
          );
        }
      } catch (err) {
        if (err instanceof ZipSecurityError) throw err;
        const code = (err as NodeJS.ErrnoException)?.code;
        if (code !== 'ENOENT') throw err;
      }

      const readStream = await openEntryStream(zipfile, op.item.entry);
      let entryBytes = 0;

      const byteGuard = new Transform({
        transform(chunk: Buffer, _encoding, callback) {
          entryBytes += chunk.length;
          totalBytes += chunk.length;
          if (entryBytes > maxSingleFileBytes) {
            callback(
              new ZipSecurityError(
                'fileTooLarge',
                op.item.rawName,
                t(
                  locale,
                  `文件解压大小超过上限：${op.item.rawName}`,
                  `Decompressed file size exceeded limit: ${op.item.rawName}`,
                ),
              ),
            );
            return;
          }
          if (totalBytes > maxTotalBytes) {
            callback(
              new ZipSecurityError(
                'archiveTooLarge',
                op.item.rawName,
                t(
                  locale,
                  '解压总字节数超过安全上限',
                  'Total decompressed size exceeded safety limit',
                ),
              ),
            );
            return;
          }
          callback(null, chunk);
        },
      });

      await pipeline(readStream, byteGuard, createWriteStream(op.destPath, { mode: 0o644 }));

      if (process.platform !== 'win32') {
        const mode = op.item.isExecutable ? 0o755 : 0o644;
        await chmod(op.destPath, mode);
      }

      if (op.item.isExecutable) {
        executableCount += 1;
      }
      fileCount += 1;
    }

    return {
      targetDir: resolvedTarget,
      strippedRoot: commonRoot,
      fileCount,
      dirCount,
      executableCount,
      totalBytes,
    };
  } finally {
    zipfile.close();
  }
}
