import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { MetadataResponse } from '../../src/types.js';

const here = dirname(fileURLToPath(import.meta.url));
const catalogPath = resolve(here, '..', '..', '..', 'catalog', 'catalog.json');

export function loadCatalogMetadata(
  overrides: Partial<MetadataResponse> = {},
): MetadataResponse {
  const base = JSON.parse(readFileSync(catalogPath, 'utf8')) as MetadataResponse;
  return {
    ...base,
    sourceMode: 'local',
    sourcesReady: { boot: true, pc: true, app: true },
    ...overrides,
  };
}
