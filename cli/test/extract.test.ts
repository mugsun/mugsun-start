import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  extractZipSafely,
  TargetDirectoryError,
  ZipSecurityError,
} from '../src/extract.js';
import { buildRawZip } from './helpers/zipBuilder.js';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'create-mugsun-extract-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await rm(dir, { recursive: true, force: true });
  }
});

describe('extractZipSafely', () => {
  it('strips single common root directory and restores 0755 executable permissions', async () => {
    const base = await makeTempDir();
    const outDir = join(base, 'acme-erp');

    const zip = buildRawZip([
      { name: 'acme-erp/', unixMode: 0o040755 },
      { name: 'acme-erp/pom.xml', content: '<project/>', unixMode: 0o100644 },
      { name: 'acme-erp/mvnw', content: '#!/bin/sh\necho ok\n', unixMode: 0o100755 },
      { name: 'acme-erp/scripts/init-db.sh', content: '#!/usr/bin/env bash\necho db\n', unixMode: 0o100755 },
      // Setuid bit must be stripped down to plain 0755
      { name: 'acme-erp/scripts/setuid.sh', content: '#!/bin/sh\n', unixMode: 0o104755 },
    ]);

    const res = await extractZipSafely({ buffer: zip, targetDir: outDir, locale: 'en' });

    expect(res.strippedRoot).toBe('acme-erp');
    expect(res.fileCount).toBe(4);
    expect(res.executableCount).toBe(3);
    expect(await readFile(join(outDir, 'pom.xml'), 'utf8')).toBe('<project/>');

    if (process.platform !== 'win32') {
      const pomMode = (await stat(join(outDir, 'pom.xml'))).mode & 0o7777;
      const mvnwMode = (await stat(join(outDir, 'mvnw'))).mode & 0o7777;
      const initMode = (await stat(join(outDir, 'scripts/init-db.sh'))).mode & 0o7777;
      const setuidMode = (await stat(join(outDir, 'scripts/setuid.sh'))).mode & 0o7777;

      expect(pomMode).toBe(0o644);
      expect(mvnwMode).toBe(0o755);
      expect(initMode).toBe(0o755);
      expect(setuidMode).toBe(0o755);
    }
  });

  it('extracts flat archives without stripping when no single common root exists', async () => {
    const base = await makeTempDir();
    const outDir = join(base, 'flat-out');

    const zip = buildRawZip([
      { name: 'pom.xml', content: '<project/>' },
      { name: 'README.md', content: '# Demo' },
    ]);

    const res = await extractZipSafely({ buffer: zip, targetDir: outDir, locale: 'en' });
    expect(res.strippedRoot).toBeUndefined();
    expect(await readFile(join(outDir, 'pom.xml'), 'utf8')).toBe('<project/>');
    expect(await readFile(join(outDir, 'README.md'), 'utf8')).toBe('# Demo');
  });

  it('rejects Zip-Slip traversal, absolute paths, Windows drives, backslashes, NUL bytes, and writes ZERO files', async () => {
    const maliciousPayloads: Array<{ label: string; name: string | Buffer; expectedReason: string }> = [
      { label: 'parent traversal', name: '../evil.txt', expectedReason: 'pathTraversal' },
      { label: 'nested traversal', name: 'acme/../../evil.txt', expectedReason: 'pathTraversal' },
      { label: 'dot segment', name: 'acme/./evil.txt', expectedReason: 'pathTraversal' },
      { label: 'posix absolute', name: '/etc/passwd', expectedReason: 'absolutePath' },
      { label: 'windows drive', name: 'C:/Windows/win.ini', expectedReason: 'absolutePath' },
      { label: 'backslash separator', name: 'acme\\..\\evil.txt', expectedReason: 'backslash' },
      { label: 'raw NUL byte', name: Buffer.from('acme/ok\0evil.txt'), expectedReason: 'nulByte' },
      { label: 'control char LF', name: 'acme/bad\nfile.txt', expectedReason: 'controlChar' },
    ];

    for (const payload of maliciousPayloads) {
      const base = await makeTempDir();
      const outDir = join(base, 'target');

      // Include a benign file FIRST so we verify Pass-1 rejects before writing ANYTHING!
      const zip = buildRawZip([
        { name: 'acme/benign.txt', content: 'should not be written' },
        { name: payload.name, content: 'pwned' },
      ]);

      await expect(
        extractZipSafely({ buffer: zip, targetDir: outDir, locale: 'en' }),
        `expected ${payload.label} to be rejected`,
      ).rejects.toMatchObject({
        name: 'ZipSecurityError',
        reason: payload.expectedReason,
      });

      // Crucial atomic guarantee: targetDir was never even created!
      expect(existsSync(outDir), `${payload.label} must not create targetDir`).toBe(false);
    }
  });

  it('rejects symlink and special device/FIFO entries in ZIP', async () => {
    const base = await makeTempDir();
    const outDir = join(base, 'symlink-target');

    const symlinkZip = buildRawZip([
      { name: 'acme/ok.txt', content: 'ok' },
      { name: 'acme/evil-link', content: '/etc/passwd', unixMode: 0o120777 },
    ]);

    await expect(
      extractZipSafely({ buffer: symlinkZip, targetDir: outDir, locale: 'en' }),
    ).rejects.toBeInstanceOf(ZipSecurityError);
    expect(existsSync(outDir)).toBe(false);

    const fifoZip = buildRawZip([
      { name: 'acme/pipe', content: '', unixMode: 0o010644 },
    ]);

    await expect(
      extractZipSafely({ buffer: fifoZip, targetDir: outDir, locale: 'en' }),
    ).rejects.toMatchObject({ name: 'ZipSecurityError', reason: 'specialFile' });
    expect(existsSync(outDir)).toBe(false);
  });

  it('refuses non-empty target directory unless --force is passed', async () => {
    const base = await makeTempDir();
    const outDir = join(base, 'existing');
    await writeFile(join(base, 'not-a-dir'), 'hello');

    const zip = buildRawZip([
      { name: 'demo/README.md', content: '# New' },
    ]);

    // Existing regular file at target path -> TargetDirectoryError
    await expect(
      extractZipSafely({ buffer: zip, targetDir: join(base, 'not-a-dir'), force: true, locale: 'en' }),
    ).rejects.toBeInstanceOf(TargetDirectoryError);

    // First extract into empty dir succeeds
    await extractZipSafely({ buffer: zip, targetDir: outDir, locale: 'en' });

    // Second extract without --force fails with exitCode 2
    await expect(
      extractZipSafely({ buffer: zip, targetDir: outDir, force: false, locale: 'en' }),
    ).rejects.toMatchObject({ name: 'TargetDirectoryError', exitCode: 2 });

    // With --force succeeds
    const res = await extractZipSafely({ buffer: zip, targetDir: outDir, force: true, locale: 'en' });
    expect(res.fileCount).toBe(1);
  });

  it('refuses to overwrite or traverse existing symlinks on disk even with --force', async () => {
    if (process.platform === 'win32') return;
    const base = await makeTempDir();
    const outDir = join(base, 'sym-out');
    const outside = join(base, 'outside.txt');
    await writeFile(outside, 'secret');

    const firstZip = buildRawZip([{ name: 'demo/a.txt', content: 'a' }]);
    await extractZipSafely({ buffer: firstZip, targetDir: outDir, locale: 'en' });
    await symlink(outside, join(outDir, 'victim.txt'));

    const attackZip = buildRawZip([{ name: 'demo/victim.txt', content: 'overwritten' }]);
    await expect(
      extractZipSafely({ buffer: attackZip, targetDir: outDir, force: true, locale: 'en' }),
    ).rejects.toMatchObject({ name: 'ZipSecurityError', reason: 'diskSymlink' });

    expect(await readFile(outside, 'utf8')).toBe('secret');
  });

  it('enforces decompressed byte limit against zip bombs', async () => {
    const base = await makeTempDir();
    const outDir = join(base, 'bomb-out');
    const bigContent = Buffer.alloc(64 * 1024, 'A');
    const zip = buildRawZip([{ name: 'demo/big.txt', content: bigContent, compress: true }]);

    await expect(
      extractZipSafely({
        buffer: zip,
        targetDir: outDir,
        locale: 'en',
        maxSingleFileBytes: 1024,
      }),
    ).rejects.toMatchObject({ name: 'ZipSecurityError', reason: 'fileTooLarge' });
  });
});
