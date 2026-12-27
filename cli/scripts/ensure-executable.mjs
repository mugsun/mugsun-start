import { chmodSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const binPath = resolve(root, 'dist/cli.js');
const content = readFileSync(binPath, 'utf8');
if (!content.startsWith('#!/usr/bin/env node\n')) {
  throw new Error(`Expected shebang at start of ${binPath}`);
}
if (process.platform !== 'win32') {
  chmodSync(binPath, 0o755);
}
