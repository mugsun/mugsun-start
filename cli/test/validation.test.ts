import { describe, expect, it } from 'vitest';
import { parseCliArgs } from '../src/args.js';
import { buildNextSteps } from '../src/render.js';
import {
  buildGenerateRequest,
  computeWarnings,
  derivePackageName,
  getApplicableInfraServices,
  sanitizeInfraServices,
  validateGenerateRequest,
} from '../src/validation.js';
import { loadCatalogMetadata } from './helpers/fixtures.js';

describe('request building & metadata-driven validation', () => {
  const metadata = loadCatalogMetadata();

  it.each(['backend', 'fullstack', 'starter-service'])('checks the effective package and version for %s', (type) => {
    const args = parseCliArgs(['--type', type, '--artifact', 'class'], {});
    const { request } = buildGenerateRequest({ ...args, versionStr: '   ', packageName: ' ' }, metadata, 'en');
    expect(request.version).toBe(metadata.defaults.version);
    for (const packageName of [undefined, '  ', 'com.acme.class']) {
      const issues = validateGenerateRequest({ ...request, packageName }, metadata, 'en');
      expect(issues).toContainEqual(expect.objectContaining({ field: 'packageName', reason: 'keyword' }));
    }
    const custom = { ...request, packageName: 'com.acme.shop', version: '  ' };
    expect(validateGenerateRequest(custom, metadata, 'en')).toEqual([]);
    expect(validateGenerateRequest({ ...custom, version: 'bad value' }, metadata, 'en'))
      .toContainEqual(expect.objectContaining({ field: 'version' }));
  });

  it.each(['backend', 'fullstack'])('round-trips Java coordinates and checks keyword segments for %s', (type) => {
    const base = ['shop-api', '--type', type, '--group-id', 'com.acme', '--artifact-id', 'shop-api'];
    for (const flags of [[], ['--package-name', 'com.acme.base'], ['--biz-package', 'com.acme.orders'],
      ['--package-name', 'com.acme.base', '--biz-package', 'com.acme.orders']]) {
      const { request } = buildGenerateRequest(parseCliArgs([...base, ...flags, '--yes'], {}), metadata, 'en');
      expect(request.packageName).toBe(flags.includes('--package-name') ? 'com.acme.base' : 'com.acme.shop_api');
      expect(request.bizPackage).toBe(flags.includes('--biz-package') ? 'com.acme.orders' : '');
      expect(validateGenerateRequest(request, metadata, 'en')).toEqual([]);
    }
    for (const [groupId, artifactId, valid] of [
      ['com.acme', 'int', false], ['com.class', 'shop-api', false], ['com.acme', 'in-t', true],
    ] as const) {
      const { request } = buildGenerateRequest(parseCliArgs(['--type', type, '--group-id', groupId, '--artifact-id', artifactId], {}), metadata, 'en');
      const issues = validateGenerateRequest(request, metadata, 'en');
      if (valid) expect(issues).toEqual([]);
      else expect(issues).toContainEqual(expect.objectContaining({ field: 'packageName', reason: 'keyword' }));
    }
  });

  it('keeps Java validation out of mobile requests', () => {
    const args = parseCliArgs(['--type', 'mobile-app', '--artifact', 'class'], {});
    const { request } = buildGenerateRequest(args, metadata, 'en');
    expect(validateGenerateRequest({ ...request, packageName: 'com.class', version: 'bad value' }, metadata, 'en')).toEqual([]);
  });

  it.each([
    ['backend', true, true],
    ['fullstack', false, true],
    ['backend', false, false],
  ] as const)('uses the generated layout for %s with includeApp=%s', (projectType, includeApp, composite) => {
    for (const dockerCompose of [false, true]) {
      const steps = buildNextSteps({
        request: { projectType, includeApp, database: 'kingbase', deliveryOptions: { dockerCompose } },
        metadata, locale: 'en', cwd: '/work', targetDir: '/work/shop',
      });
      const env = dockerCompose ? 'set -a && source .env && set +a && ' : '';
      expect(steps).toContain(env + (composite ? '(cd backend && ./scripts/init-db.sh)' : './scripts/init-db.sh'));
      expect(steps).toContain(env + (composite ? 'cd backend && ' : '') + './mvnw -pl mugsun-boot-server -am spring-boot:run');
      expect(steps.includes('./scripts/init-env.sh && docker compose up -d')).toBe(dockerCompose);
      expect(steps.includes('cd frontend && pnpm install && pnpm dev')).toBe(projectType === 'fullstack');
    }
  });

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
    expect(request.infraServices).toBeUndefined();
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

  it('enforces Java 25 keyword checks on packageName and bizPackage', () => {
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

    const infraWarnings = computeWarnings(
      {
        projectType: 'fullstack',
        artifactId: 'acme-erp',
        database: 'postgresql',
        infraServices: ['minio', 'powerjob', 'observability'],
      },
      metadata,
    );
    const infraCodes = infraWarnings.map((w) => w.code);
    expect(infraCodes).toContain('POWERJOB_APP_INIT_REQUIRED');
    expect(infraCodes).toContain('MINIO_ADMIN_ENABLE_REQUIRED');
    expect(infraCodes).toContain('OBSERVABILITY_MEMORY_NOTICE');
    expect(
      infraWarnings.find((w) => w.code === 'POWERJOB_APP_INIT_REQUIRED')?.message.en,
    ).toContain('acme-erp');
    expect(
      infraWarnings.find((w) => w.code === 'MINIO_ADMIN_ENABLE_REQUIRED')?.message.en,
    ).toContain(':9001/rustfs/console/index.html');
  });

  it('filters and sanitizes infraServices dynamically by projectType, starters, and dockerCompose', () => {
    expect(
      getApplicableInfraServices(metadata, 'fullstack', [], true).map((s) => s.id),
    ).toEqual(['minio', 'powerjob', 'observability', 'mailpit']);
    expect(
      getApplicableInfraServices(metadata, 'backend', [], true).map((s) => s.id),
    ).toEqual(['minio', 'powerjob', 'observability', 'mailpit']);
    expect(getApplicableInfraServices(metadata, 'fullstack', [], false)).toEqual([]);
    expect(getApplicableInfraServices(metadata, 'mobile-app', [], true)).toEqual([]);
    expect(getApplicableInfraServices(metadata, 'starter-service', ['web'], true)).toEqual([]);
    expect(
      getApplicableInfraServices(metadata, 'starter-service', ['web', 'cloud'], true).map((s) => s.id),
    ).toEqual(['nacos']);
    expect(
      getApplicableInfraServices(metadata, 'starter-service', ['web', 'cloud'], false),
    ).toEqual([]);

    expect(
      sanitizeInfraServices(['powerjob', 'nacos', 'minio', 'unknown'], metadata, 'fullstack', [], true),
    ).toEqual(['minio', 'powerjob']);
    expect(
      sanitizeInfraServices(['minio', 'nacos'], metadata, 'starter-service', ['web', 'cloud'], true),
    ).toEqual(['nacos']);
    expect(
      sanitizeInfraServices(['minio', 'powerjob'], metadata, 'fullstack', [], false),
    ).toEqual([]);
  });

  it('validates --infra against dynamic metadata (unknown, mobile-app, nacos requires cloud, dockerCompose=false)', () => {
    // Valid fullstack infra
    const okFullstack = buildGenerateRequest(
      parseCliArgs(['acme-erp', '--type', 'fullstack', '--infra', 'minio,powerjob', '--yes'], {}),
      metadata,
      'en',
    ).request;
    expect(okFullstack.infraServices).toEqual(['minio', 'powerjob']);
    expect(validateGenerateRequest(okFullstack, metadata, 'en')).toEqual([]);

    // Valid starter-service with cloud + nacos
    const okNacos = buildGenerateRequest(
      parseCliArgs(
        ['order-svc', '--type', 'starter-service', '--starters', 'web,cloud', '--infra', 'nacos', '--yes'],
        {},
      ),
      metadata,
      'en',
    ).request;
    expect(okNacos.infraServices).toEqual(['nacos']);
    expect(validateGenerateRequest(okNacos, metadata, 'en')).toEqual([]);

    // Rejected: nacos without cloud starter
    const missingCloud = buildGenerateRequest(
      parseCliArgs(
        ['order-svc', '--type', 'starter-service', '--starters', 'web,doc', '--infra', 'nacos', '--yes'],
        {},
      ),
      metadata,
      'en',
    ).request;
    expect(validateGenerateRequest(missingCloud, metadata, 'en')).toEqual([
      expect.objectContaining({ field: 'infraServices', reason: 'notApplicable' }),
    ]);

    // Rejected: minio on starter-service (wrong projectType)
    const wrongType = buildGenerateRequest(
      parseCliArgs(
        ['order-svc', '--type', 'starter-service', '--starters', 'web,cloud', '--infra', 'minio', '--yes'],
        {},
      ),
      metadata,
      'en',
    ).request;
    expect(validateGenerateRequest(wrongType, metadata, 'en')).toEqual([
      expect.objectContaining({ field: 'infraServices', reason: 'notApplicable' }),
    ]);

    // Rejected: mobile-app unsupported
    const mobileInfra = buildGenerateRequest(
      parseCliArgs(['shop-app', '--type', 'mobile-app', '--infra', 'minio', '--yes'], {}),
      metadata,
      'en',
    ).request;
    expect(validateGenerateRequest(mobileInfra, metadata, 'en')).toEqual([
      expect.objectContaining({ field: 'infraServices', reason: 'notApplicable' }),
    ]);

    // Rejected: dockerCompose=false with explicit --infra
    const noComposeInfra = buildGenerateRequest(
      parseCliArgs(['acme-erp', '--type', 'fullstack', '--infra', 'minio', '--no-docker-compose', '--yes'], {}),
      metadata,
      'en',
    ).request;
    expect(validateGenerateRequest(noComposeInfra, metadata, 'en')).toEqual([
      expect.objectContaining({ field: 'infraServices', reason: 'notApplicable' }),
    ]);

    // Rejected: unknown infra service ID
    const unknownInfra = buildGenerateRequest(
      parseCliArgs(['acme-erp', '--type', 'fullstack', '--infra', 'kafka', '--yes'], {}),
      metadata,
      'en',
    ).request;
    expect(validateGenerateRequest(unknownInfra, metadata, 'en')).toEqual([
      expect.objectContaining({ field: 'infraServices', reason: 'unknown' }),
    ]);
  });

  it('sanitizes non-empty metadata defaults.infraServices cleanly on dockerCompose=false or incompatible types', () => {
    const customMeta = loadCatalogMetadata({
      defaults: {
        ...metadata.defaults,
        infraServices: ['minio', 'nacos'],
      },
    });

    // Fullstack with dockerCompose=true keeps only applicable 'minio'
    const fullstackBuilt = buildGenerateRequest(
      parseCliArgs(['acme-erp', '--type', 'fullstack', '--yes'], {}),
      customMeta,
      'en',
    ).request;
    expect(fullstackBuilt.infraServices).toEqual(['minio']);
    expect(validateGenerateRequest(fullstackBuilt, customMeta, 'en')).toEqual([]);

    // Fullstack with --no-docker-compose drops defaults and omits infraServices cleanly
    const noComposeBuilt = buildGenerateRequest(
      parseCliArgs(['acme-erp', '--type', 'fullstack', '--no-docker-compose', '--yes'], {}),
      customMeta,
      'en',
    ).request;
    expect(noComposeBuilt.infraServices).toBeUndefined();
    expect(validateGenerateRequest(noComposeBuilt, customMeta, 'en')).toEqual([]);

    // Mobile-app drops defaults and omits infraServices cleanly
    const mobileBuilt = buildGenerateRequest(
      parseCliArgs(['shop-app', '--type', 'mobile-app', '--yes'], {}),
      customMeta,
      'en',
    ).request;
    expect(mobileBuilt.infraServices).toBeUndefined();
    expect(validateGenerateRequest(mobileBuilt, customMeta, 'en')).toEqual([]);

    // Explicit --infra "" overrides defaults and omits infraServices cleanly
    const optOutBuilt = buildGenerateRequest(
      parseCliArgs(['acme-erp', '--type', 'fullstack', '--infra', '', '--yes'], {}),
      customMeta,
      'en',
    ).request;
    expect(optOutBuilt.infraServices).toBeUndefined();
    expect(validateGenerateRequest(optOutBuilt, customMeta, 'en')).toEqual([]);
  });

  it('dynamically accepts new infra services introduced by server metadata without hardcoding', () => {
    const extendedMeta = loadCatalogMetadata({
      infraServices: [
        ...(metadata.infraServices ?? []),
        {
          id: 'rustfs',
          default: false,
          projectTypes: ['fullstack', 'backend'],
          requiresStarters: [],
          name: { zh: 'RustFS 对象存储', en: 'RustFS Object Storage' },
          shortLabel: { zh: '对象存储', en: 'RustFS' },
          badge: 'RustFS',
          description: { zh: '本地 S3 兼容 RustFS', en: 'Local S3-compatible RustFS' },
          consoleUrl: 'http://127.0.0.1:9001',
          consoleNote: { zh: 'RustFS 控制台', en: 'RustFS console' },
        },
      ],
    });

    const built = buildGenerateRequest(
      parseCliArgs(['acme-erp', '--type', 'backend', '--infra', 'rustfs', '--yes'], {}),
      extendedMeta,
      'en',
    ).request;
    expect(built.infraServices).toEqual(['rustfs']);
    expect(validateGenerateRequest(built, extendedMeta, 'en')).toEqual([]);
  });
});
