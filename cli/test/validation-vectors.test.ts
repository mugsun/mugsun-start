import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { GenerateRequest } from '../src/types.js';
import { parseCliArgs } from '../src/args.js';
import { buildGenerateRequest, parseAppApiUrl, resolveRequestFields, validateGenerateRequest } from '../src/validation.js';
import { loadCatalogMetadata } from './helpers/fixtures.js';

interface Vector {
  id: string;
  request: GenerateRequest;
  valid: boolean;
  field?: string;
  reason?: string;
  expected?: Record<string, string>;
}

const meta = loadCatalogMetadata();
const corpus = JSON.parse(readFileSync(new URL('../../catalog/validation-vectors.json', import.meta.url), 'utf8')) as {
  schemaVersion: number;
  cases: Vector[];
};

it.each([
  ['/v1//a/', '/v1/a/api'],
  ['/v1/%2e%2e/x', '/v1/%2e%2e/x/api'],
  ['/api/./', '/api/api'],
  ['/a%2Fb///', '/a%2Fb/api'],
  ['/api/../api', '/api/../api'],
  ['/v1/api/', '/v1/api'],
  ['/../a', '/../a/api'],
  ['/api/..', '/api']
])('preserves raw URI segments like AppClientSlicer for %s', (input, expected) => {
  const origin = 'https://api.example.test';
  expect(parseAppApiUrl(origin + input)?.restBaseUrl).toBe(origin + expected);
});

describe('Server validation vectors', () => {
  it('loads the complete shared corpus with unique cases', () => {
    expect(corpus.schemaVersion).toBe(1);
    expect(corpus.cases).toHaveLength(141);
    expect(new Set(corpus.cases.map((v) => v.id)).size).toBe(corpus.cases.length);
  });

  it.each(corpus.cases)('$id', ({ request, valid, field, reason, expected }) => {
    const errors = validateGenerateRequest(request, meta, 'en');
    if (!valid) {
      expect(errors).toContainEqual(expect.objectContaining({ field, reason }));
      return;
    }
    expect(errors).toEqual([]);
    const resolved = resolveRequestFields(request, meta);
    const { apiBaseUrl, appSlug } = resolved.appOptions;
    const restBaseUrl = apiBaseUrl === '' ? 'https://origin.example.test/api' : parseAppApiUrl(apiBaseUrl)?.restBaseUrl;
    expect({ ...resolved, ...resolved.appOptions, restBaseUrl }).toMatchObject(expected!);
    if (expected?.appSlug) {
      expect(resolved.artifactId).toBe(appSlug);
      expect(resolved.baseDir).toBe(appSlug);
    }
  });
});

it.each(['fullstack', 'backend', 'starter-service'])('checks root package policy on %s', (projectType) => {
  const base = { projectType, artifactId: 'billing' };
  for (const field of ['packageName', 'bizPackage'] as const) {
    for (const value of ['java', 'java.billing']) {
      const request = { ...base, [field]: value };
      expect(validateGenerateRequest(request, meta, 'en')).toContainEqual(
        expect.objectContaining({ field, reason: 'prohibitedRootPackage' }),
      );
    }
    for (const value of ['com.java.billing', 'com.example.billing', 'javax.billing']) {
      expect(validateGenerateRequest({ ...base, [field]: value }, meta, 'zh')).toEqual([]);
    }
  }
  expect(validateGenerateRequest({ ...base, groupId: 'java' }, meta, 'en')).toContainEqual(
    expect.objectContaining({ field: 'packageName', reason: 'prohibitedRootPackage' }),
  );
  expect(validateGenerateRequest({ ...base, groupId: 'java', packageName: 'org.demo' }, meta, 'en')).toEqual([]);
});

it('honors field-specific roots and falls back when older catalogs omit them', () => {
  const custom = structuredClone(meta);
  custom.fields!.packageName!.prohibitedRootPackages = ['internal'];
  delete custom.fields!.bizPackage!.prohibitedRootPackages;
  const request = { projectType: 'backend', packageName: 'internal.demo', bizPackage: 'java.demo' };
  expect(validateGenerateRequest(request, custom, 'en').map(({ field, reason }) => ({ field, reason }))).toEqual([
    { field: 'packageName', reason: 'prohibitedRootPackage' },
    { field: 'bizPackage', reason: 'prohibitedRootPackage' },
  ]);
  expect(validateGenerateRequest({ ...request, packageName: 'com.internal.demo', bizPackage: 'internal.demo' }, custom, 'en')).toEqual([]);
});

it('rejects every ASCII control before applying defaults or trimming flags', () => {
  for (const code of [...Array.from({ length: 32 }, (_, i) => i), 127]) {
    const control = String.fromCharCode(code);
    const args = parseCliArgs(['--version-str', control, '--name', control + 'Test', '--include-app',
      '--app-api-url', control, '--package-name', 'org.demo' + control], {});
    const { request } = buildGenerateRequest(args, meta, 'en');
    expect(validateGenerateRequest(request, meta, 'en').map((e) => e.field)).toEqual(
      expect.arrayContaining(['name', 'version', 'packageName', 'appOptions.apiBaseUrl']),
    );
  }
});

it('derives the mobile ZIP root from the effective slug and keeps invalid input visible', () => {
  for (const slug of ['my--app--', 'a-', 'ab' + '-'.repeat(50)]) {
    const args = parseCliArgs(['--type', 'mobile-app', '--app-slug', slug, '--base-dir='], {});
    const { request, targetDir } = buildGenerateRequest(args, meta, 'en');
    if (slug === 'my--app--') {
      expect(request).toMatchObject({ baseDir: 'my-app', artifactId: 'my-app', appOptions: { appSlug: 'my-app' } });
      expect(targetDir).toBe('my-app');
    } else {
      expect(validateGenerateRequest(request, meta, 'en')).toContainEqual(expect.objectContaining({ field: 'appOptions.appSlug' }));
    }
  }
});
