import { describe, expect, it } from 'vitest';
import { parseCliArgs } from '../src/args.js';
import {
  buildGenerateRequest,
  computeWarnings,
  derivePackageName,
  validateGenerateRequest,
} from '../src/validation.js';
import { loadCatalogMetadata } from './helpers/fixtures.js';

describe('request building & metadata-driven validation', () => {
  const metadata = loadCatalogMetadata();

  it('builds valid default fullstack request from target-dir', () => {
    const args = parseCliArgs(['acme-erp', '--yes'], {});
    const { request, targetDir } = buildGenerateRequest(args, metadata, 'zh');

    expect(targetDir).toBe('acme-erp');
    expect(request.projectType).toBe('fullstack');
    expect(request.artifactId).toBe('acme-erp');
    expect(request.baseDir).toBe('acme-erp');
    expect(request.database).toBe('postgresql');
    expect(request.modules).toEqual([]);
    expect(request.starters).toBeUndefined();
    expect(request.deliveryOptions).toEqual({
      dockerCompose: true,
      dockerfile: true,
      githubCi: true,
    });
    expect(validateGenerateRequest(request, metadata, 'zh')).toEqual([]);
  });

  it('builds starter-service with default starters unless explicitly overridden with empty list', () => {
    const defaultArgs = parseCliArgs(['order-svc', '--type', 'starter-service', '--yes'], {});
    const builtDefault = buildGenerateRequest(defaultArgs, metadata, 'en');
    expect(builtDefault.request.starters).toEqual(['web', 'i18n', 'trace', 'observability', 'doc']);
    expect(builtDefault.request.packageName).toBe('com.example.order_svc');
    expect(validateGenerateRequest(builtDefault.request, metadata, 'en')).toEqual([]);

    const emptyArgs = parseCliArgs(
      ['order-svc', '--type', 'starter-service', '--starters', '', '--yes'],
      {},
    );
    const builtEmpty = buildGenerateRequest(emptyArgs, metadata, 'en');
    expect(builtEmpty.request.starters).toEqual([]);
    expect(validateGenerateRequest(builtEmpty.request, metadata, 'en')).toEqual([]);
  });

  it('builds mobile-app request without Maven groupId/database', () => {
    const args = parseCliArgs(
      [
        'shop-app',
        '--type',
        'mobile-app',
        '--app-name',
        'Shop App',
        '--app-adapter',
        'rest',
        '--harmony-bundle',
        'com.acme.shop',
        '--wx-appid',
        'wx1234567890abcdef',
      ],
      {},
    );
    const { request } = buildGenerateRequest(args, metadata, 'en');
    expect(request.groupId).toBeUndefined();
    expect(request.database).toBeUndefined();
    expect(request.appOptions?.appSlug).toBe('shop-app');
    expect(request.appOptions?.harmonyBundleName).toBe('com.acme.shop');
    expect(validateGenerateRequest(request, metadata, 'en')).toEqual([]);
  });

  it('dynamically supports future cloud projectType when activated in server metadata', () => {
    const futureMeta = loadCatalogMetadata({
      projectTypes: metadata.projectTypes.map((pt) =>
        pt.id === 'cloud'
          ? {
              ...pt,
              status: 'active',
              comingSoon: false,
              supportsDatabase: true,
              supportsDeliveryOptions: true,
            }
          : pt,
      ),
    });

    const args = parseCliArgs(['cloud-demo', '--type', 'cloud', '--db', 'postgresql'], {});
    const { request } = buildGenerateRequest(args, futureMeta, 'en');
    expect(request.projectType).toBe('cloud');
    expect(validateGenerateRequest(request, futureMeta, 'en')).toEqual([]);
  });

  it('rejects planned cloud projectType in current v1 metadata', () => {
    const args = parseCliArgs(['--type', 'cloud'], {});
    const { request } = buildGenerateRequest(args, metadata, 'en');
    const issues = validateGenerateRequest(request, metadata, 'en');
    expect(issues).toEqual([
      expect.objectContaining({ field: 'projectType', reason: 'comingSoon' }),
    ]);
  });

  it('enforces Java 21 keyword checks on packageName and bizPackage', () => {
    expect(derivePackageName('com.acme', 'in-t')).toBe('com.acme.in_t');

    const badPkg = buildGenerateRequest(
      parseCliArgs(['--type', 'starter-service', '--group', 'com.acme', '--artifact', 'class'], {}),
      metadata,
      'zh',
    ).request;
    const pkgIssues = validateGenerateRequest(badPkg, metadata, 'zh');
    expect(pkgIssues.some((i) => i.field === 'packageName' && i.reason === 'keyword')).toBe(true);

    const badBiz = buildGenerateRequest(
      parseCliArgs(['--type', 'backend', '--biz-package', 'com.acme.true.erp'], {}),
      metadata,
      'en',
    ).request;
    const bizIssues = validateGenerateRequest(badBiz, metadata, 'en');
    expect(bizIssues.some((i) => i.field === 'bizPackage' && i.reason === 'keyword')).toBe(true);
  });

  it('rejects com.example.* harmonyBundleName, credentials in apiBaseUrl, and baseDir traversal', () => {
    const args = parseCliArgs(
      [
        '--type',
        'mobile-app',
        '--harmony-bundle',
        'COM.EXAMPLE.shop',
        '--app-api-url',
        'https://user:secret@api.acme.com',
        '--base-dir',
        '../escape',
      ],
      {},
    );
    const { request } = buildGenerateRequest(args, metadata, 'en');
    const issues = validateGenerateRequest(request, metadata, 'en');
    expect(issues.some((i) => i.field === 'appOptions.harmonyBundleName' && i.reason === 'forbiddenPrefix')).toBe(true);
    expect(issues.some((i) => i.field === 'appOptions.apiBaseUrl' && i.reason === 'pattern')).toBe(true);
    expect(issues.some((i) => i.field === 'baseDir' && i.reason === 'invalidPath')).toBe(true);
  });

  it('rejects non-applicable modules/starters/includeApp options', () => {
    const args = parseCliArgs(
      ['--type', 'starter-service', '--modules', 'gis', '--include-app'],
      {},
    );
    const { request } = buildGenerateRequest(args, metadata, 'en');
    const issues = validateGenerateRequest(request, metadata, 'en');
    expect(issues.some((i) => i.field === 'modules' && i.reason === 'notApplicable')).toBe(true);
    expect(issues.some((i) => i.field === 'includeApp' && i.reason === 'notApplicable')).toBe(true);
  });

  it('computes all conflict and starter guidance warnings dynamically from metadata', () => {
    const backendWarnings = computeWarnings(
      {
        projectType: 'backend',
        database: 'opengauss',
        modules: ['track', 'gis'],
      },
      metadata,
    );
    const codes = backendWarnings.map((w) => w.code);
    expect(codes).toContain('TRACK_UNSUPPORTED_DATABASE');
    expect(codes).toContain('FLYWAY_MANUAL_INIT_REQUIRED');
    expect(codes).toContain('DIALECT_EXTENSION_FALLBACK');

    const starterWarnings = computeWarnings(
      {
        projectType: 'starter-service',
        database: 'postgresql',
        starters: ['web', 'mybatis', 'cache', 'cloud'],
      },
      metadata,
    );
    const starterCodes = starterWarnings.map((w) => w.code);
    expect(starterCodes).toContain('STARTER_DATABASE_TEST_H2');
    expect(starterCodes).toContain('STARTER_REDIS_DEV_FALLBACK');
    expect(starterCodes).toContain('STARTER_CLOUD_OFFLINE_TEST');
  });
});
