import { describe, expect, it } from 'vitest';
import { CliArgumentError, DEFAULT_ENDPOINT, formatHelp, parseCliArgs, readCliVersion } from '../src/args.js';

describe('parseCliArgs', () => {
  it('parses canonical docs/api-contract.md flags and repeatable comma lists', () => {
    const parsed = parseCliArgs(
      [
        'acme-erp',
        '--type',
        'fullstack',
        '--group-id',
        'com.acme',
        '--artifact-id',
        'acme-erp',
        '--name',
        'Acme ERP',
        '--description',
        'Enterprise platform',
        '--package-name',
        'com.acme.erp_app',
        '--biz-package',
        'com.acme.erp',
        '--version-str',
        '2.0.0',
        '--base-dir',
        'acme-root',
        '--database',
        'mysql',
        '--modules',
        'gis,ai',
        '--modules',
        'track',
        '--infra',
        'minio,powerjob',
        '--infra',
        'mailpit,minio',
        '--include-app',
        '--app-name',
        'Acme Mobile',
        '--app-slug',
        'acme-mobile',
        '--app-adapter',
        'mugsun-boot',
        '--app-api-url',
        'https://api.acme.com',
        '--wx-appid',
        'wx1234567890abcdef',
        '--harmony-bundle',
        'com.acme.mobile',
        '--dcloud-appid',
        '__UNI__1234567',
        '--company',
        'Acme Corp',
        '--icp',
        'ICP-123',
        '--email',
        'ops@acme.com',
        '--clean-demo',
        '--no-docker-compose',
        '--no-dockerfile',
        '--no-github-ci',
        '--server',
        'http://localhost:8090/',
        '--lang',
        'en',
        '--yes',
        '--force',
        '--dry-run',
      ],
      {},
    );

    expect(parsed.targetDir).toBe('acme-erp');
    expect(parsed.projectType).toBe('fullstack');
    expect(parsed.groupId).toBe('com.acme');
    expect(parsed.artifactId).toBe('acme-erp');
    expect(parsed.name).toBe('Acme ERP');
    expect(parsed.description).toBe('Enterprise platform');
    expect(parsed.packageName).toBe('com.acme.erp_app');
    expect(parsed.bizPackage).toBe('com.acme.erp');
    expect(parsed.versionStr).toBe('2.0.0');
    expect(parsed.baseDir).toBe('acme-root');
    expect(parsed.database).toBe('mysql');
    expect(parsed.modules).toEqual(['gis', 'ai', 'track']);
    expect(parsed.infraServices).toEqual(['minio', 'powerjob', 'mailpit']);
    expect(parsed.includeApp).toBe(true);
    expect(parsed.appName).toBe('Acme Mobile');
    expect(parsed.appSlug).toBe('acme-mobile');
    expect(parsed.appAdapter).toBe('mugsun-boot');
    expect(parsed.appApiUrl).toBe('https://api.acme.com');
    expect(parsed.wxAppId).toBe('wx1234567890abcdef');
    expect(parsed.harmonyBundleName).toBe('com.acme.mobile');
    expect(parsed.dcloudAppId).toBe('__UNI__1234567');
    expect(parsed.companyName).toBe('Acme Corp');
    expect(parsed.icpNumber).toBe('ICP-123');
    expect(parsed.contactEmail).toBe('ops@acme.com');
    expect(parsed.cleanDemo).toBe(true);
    expect(parsed.dockerCompose).toBe(false);
    expect(parsed.dockerfile).toBe(false);
    expect(parsed.githubCi).toBe(false);
    expect(parsed.endpoint).toBe('http://localhost:8090');
    expect(parsed.lang).toBe('en');
    expect(parsed.yes).toBe(true);
    expect(parsed.force).toBe(true);
    expect(parsed.dryRun).toBe(true);
  });

  it('supports shorthand aliases (--db, --group, --artifact, --package, --app, --no-compose, --no-ci, --endpoint, ports)', () => {
    const parsed = parseCliArgs(
      [
        'svc-dir',
        '-t',
        'starter-service',
        '--group=com.demo',
        '--artifact=order-svc',
        '--package=com.demo.order',
        '--db=dameng',
        '-s',
        'web,i18n',
        '--app',
        '--no-compose',
        '--no-ci',
        '--backend-port',
        '8099',
        '--frontend-port',
        '3099',
        '--endpoint=http://127.0.0.1:8090///',
      ],
      {},
    );

    expect(parsed.groupId).toBe('com.demo');
    expect(parsed.artifactId).toBe('order-svc');
    expect(parsed.packageName).toBe('com.demo.order');
    expect(parsed.database).toBe('dameng');
    expect(parsed.starters).toEqual(['web', 'i18n']);
    expect(parsed.startersExplicit).toBe(true);
    expect(parsed.includeApp).toBe(true);
    expect(parsed.dockerCompose).toBe(false);
    expect(parsed.githubCi).toBe(false);
    expect(parsed.backendPort).toBe(8099);
    expect(parsed.frontendPort).toBe(3099);
    expect(parsed.endpoint).toBe('http://127.0.0.1:8090');
  });

  it('respects endpoint precedence: CLI flag > MUGSUN_START_ENDPOINT > MUGSUN_START_URL > default', () => {
    expect(parseCliArgs([], {}).endpoint).toBe(DEFAULT_ENDPOINT);
    expect(
      parseCliArgs([], { MUGSUN_START_URL: 'http://legacy:8090/' }).endpoint,
    ).toBe('http://legacy:8090');
    expect(
      parseCliArgs([], {
        MUGSUN_START_URL: 'http://legacy:8090',
        MUGSUN_START_ENDPOINT: 'http://primary:8090/',
      }).endpoint,
    ).toBe('http://primary:8090');
    expect(
      parseCliArgs(['--endpoint', 'http://flag:8090'], {
        MUGSUN_START_ENDPOINT: 'http://primary:8090',
      }).endpoint,
    ).toBe('http://flag:8090');
  });

  it('allows explicit empty --starters "" and --infra "" and inline --infra=a,b', () => {
    const parsed = parseCliArgs(['--type', 'starter-service', '--starters', '', '--infra', ''], {});
    expect(parsed.startersExplicit).toBe(true);
    expect(parsed.starters).toEqual([]);
    expect(parsed.infraServices).toEqual([]);

    const inline = parseCliArgs(['--infra=minio,powerjob', '--infra-services', 'observability'], {});
    expect(inline.infraServices).toEqual(['minio', 'powerjob', 'observability']);
  });

  it('rejects conflicting alias values with exitCode 2', () => {
    expect(() =>
      parseCliArgs(['--database', 'postgresql', '--db', 'mysql'], {}),
    ).toThrowError(CliArgumentError);
    expect(() =>
      parseCliArgs(['--server', 'http://a:8090', '--endpoint', 'http://b:8090'], {}),
    ).toThrowError(CliArgumentError);
    expect(() =>
      parseCliArgs(['--group', 'com.a', '--group-id', 'com.b'], {}),
    ).toThrowError(CliArgumentError);
  });

  it('rejects unknown flags, invalid ports, invalid lang, and invalid endpoint schemes', () => {
    expect(() => parseCliArgs(['--unknown-flag'], {})).toThrowError(CliArgumentError);
    expect(() => parseCliArgs(['--backend-port', '70000'], {})).toThrowError(CliArgumentError);
    expect(() => parseCliArgs(['--frontend-port', 'abc'], {})).toThrowError(CliArgumentError);
    expect(() => parseCliArgs(['--lang', 'fr'], {})).toThrowError(CliArgumentError);
    expect(() => parseCliArgs(['--endpoint', 'ftp://start.mugsun.com'], {})).toThrowError(CliArgumentError);
    expect(() => parseCliArgs(['dir1', 'dir2'], {})).toThrowError(CliArgumentError);
  });

  it('exposes version and bilingual help text including --infra', () => {
    expect(readCliVersion()).toMatch(/^\d+\.\d+\.\d+/);
    expect(formatHelp('zh')).toContain('--endpoint');
    expect(formatHelp('zh')).toContain('--infra <list>');
    expect(formatHelp('en')).toContain('--dry-run');
    expect(formatHelp('en')).toContain('--infra <list>');
  });
});
