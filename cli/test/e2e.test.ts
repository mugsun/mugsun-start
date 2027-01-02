import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runCli } from '../src/runner.js';
import type { GenerateRequest, MetadataResponse, PreviewResponse } from '../src/types.js';
import { loadCatalogMetadata } from './helpers/fixtures.js';
import { buildRawZip } from './helpers/zipBuilder.js';

interface StubHandlers {
  metadata?: MetadataResponse;
  healthStatus?: number;
  healthBody?: unknown;
  previewStatus?: number;
  previewBody?: PreviewResponse | unknown;
  zipStatus?: number;
  zipContentType?: string;
  zipBody?: Buffer | string;
  zipHeaders?: Record<string, string>;
  onPreviewRequest?: (body: GenerateRequest, headers: Record<string, string | string[] | undefined>) => void;
  onZipRequest?: (body: GenerateRequest, headers: Record<string, string | string[] | undefined>) => void;
}

async function startStubServer(handlers: StubHandlers = {}) {
  const metadata = handlers.metadata ?? loadCatalogMetadata();

  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const rawBody = Buffer.concat(chunks).toString('utf8');
      const url = req.url || '/';

      if (req.method === 'GET' && url === '/healthz') {
        res.statusCode = handlers.healthStatus ?? 200;
        res.setHeader('Content-Type', 'application/json;charset=UTF-8');
        res.end(
          JSON.stringify(
            handlers.healthBody ?? {
              status: 'UP',
              catalogVersion: metadata.catalogVersion,
              mugsunCoreVersion: metadata.platform.mugsunCoreVersion,
              sourceMode: 'local',
              sources: {
                boot: { ready: true },
                pc: { ready: true },
                app: { ready: true },
              },
            },
          ),
        );
        return;
      }

      if (req.method === 'GET' && url === '/api/v1/metadata') {
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json;charset=UTF-8');
        res.setHeader('X-Request-Id', '01TESTMETA0000000000000000');
        res.end(JSON.stringify(metadata));
        return;
      }

      if (req.method === 'POST' && url === '/api/v1/preview') {
        const parsed = rawBody ? (JSON.parse(rawBody) as GenerateRequest) : { projectType: 'fullstack' };
        handlers.onPreviewRequest?.(parsed, req.headers);
        const status = handlers.previewStatus ?? 200;
        res.statusCode = status;
        res.setHeader('Content-Type', 'application/json;charset=UTF-8');
        res.setHeader('X-Request-Id', '01TESTPREV0000000000000000');
        if (handlers.previewBody !== undefined) {
          res.end(JSON.stringify(handlers.previewBody));
          return;
        }
        const root = parsed.baseDir || parsed.artifactId || 'mugsun-demo';
        const preview: PreviewResponse = {
          requestId: '01TESTPREV0000000000000000',
          root,
          projectType: parsed.projectType,
          truncated: false,
          tree: [
            {
              name: 'scripts',
              path: 'scripts',
              type: 'dir',
              children: [
                {
                  name: 'init-db.sh',
                  path: 'scripts/init-db.sh',
                  type: 'file',
                  size: 120,
                  previewable: true,
                  language: 'bash',
                },
              ],
            },
            {
              name: 'pom.xml',
              path: 'pom.xml',
              type: 'file',
              size: 2048,
              previewable: true,
              keyFile: true,
              language: 'xml',
            },
          ],
          summary: {
            fileCount: 12,
            dirCount: 4,
            totalSizeBytes: 18432,
            estimatedZipBytes: 6144,
            projectType: parsed.projectType,
            database: parsed.database,
            modules: parsed.modules,
            starters: parsed.starters,
            infraServices: parsed.infraServices ?? [],
          },
          warnings:
            parsed.modules?.includes('track') && parsed.database === 'dameng'
              ? [
                  {
                    code: 'TRACK_UNSUPPORTED_DATABASE',
                    severity: 'warning',
                    field: 'modules',
                    message: {
                      zh: '达梦不原生支持埋点库，已默认置 MUGSUN_TRACK_ENABLED=false',
                      en: 'Dameng does not support Track DB natively; MUGSUN_TRACK_ENABLED=false',
                    },
                  },
                ]
              : [],
          nextSteps: {
            zh: [
              `unzip ${root}.zip && cd ${root}`,
              './mvnw test',
              './mvnw spring-boot:run',
            ],
            en: [
              `unzip ${root}.zip && cd ${root}`,
              './mvnw test',
              './mvnw spring-boot:run',
            ],
          },
        };
        res.end(JSON.stringify(preview));
        return;
      }

      if (req.method === 'POST' && url === '/starter.zip') {
        const parsed = rawBody ? (JSON.parse(rawBody) as GenerateRequest) : { projectType: 'starter-service' };
        handlers.onZipRequest?.(parsed, req.headers);
        const status = handlers.zipStatus ?? 200;
        res.statusCode = status;
        res.setHeader('X-Request-Id', '01TESTZIP00000000000000000');
        for (const [k, v] of Object.entries(handlers.zipHeaders ?? {})) {
          res.setHeader(k, v);
        }
        if (handlers.zipBody !== undefined) {
          res.setHeader('Content-Type', handlers.zipContentType ?? 'application/zip');
          res.end(handlers.zipBody);
          return;
        }
        const root = parsed.baseDir || parsed.artifactId || 'mugsun-demo';
        const zip = buildRawZip([
          { name: `${root}/`, unixMode: 0o040755 },
          {
            name: `${root}/pom.xml`,
            content: `<project><artifactId>${parsed.artifactId}</artifactId></project>`,
            unixMode: 0o100644,
          },
          {
            name: `${root}/mvnw`,
            content: '#!/bin/sh\necho mvnw\n',
            unixMode: 0o100755,
          },
          {
            name: `${root}/scripts/init-db.sh`,
            content: '#!/usr/bin/env bash\necho init\n',
            unixMode: 0o100755,
          },
        ]);
        res.setHeader('Content-Type', handlers.zipContentType ?? 'application/zip');
        res.setHeader('Content-Disposition', `attachment; filename="${root}.zip"`);
        res.end(zip);
        return;
      }

      res.statusCode = 404;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ code: 'NOT_FOUND', message: 'Not Found', details: [] }));
    });
  });

  await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', () => resolveListen()));
  const addr = server.address() as AddressInfo;
  const endpoint = `http://127.0.0.1:${addr.port}`;

  return {
    endpoint,
    close: () => new Promise<void>((res, rej) => server.close((e) => (e ? rej(e) : res()))),
  };
}

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop()!;
    await fn();
  }
});

describe('CLI end-to-end with local stub HTTP server', () => {
  it('warns on stale and inconsistent catalog versions without failing a dry run', async () => {
    const metadata = loadCatalogMetadata();
    const stub = await startStubServer({
      metadata: { ...metadata, catalogVersion: '1.1.0' },
      healthBody: { status: 'UP', catalogVersion: metadata.catalogVersion },
    });
    cleanups.push(() => stub.close());
    const errors: string[] = [];
    const code = await runCli(['v1', '--endpoint', stub.endpoint, '--yes', '--dry-run'], {
      isTTY: false, stdout: () => {}, stderr: (line) => errors.push(line),
    });
    expect(code).toBe(0);
    expect(errors.join(' ')).toContain('/healthz');
    expect(errors.join(' ')).toContain('1.1.0 < ');
  });

  it.each([['--app-api-url', ''], ['--app-api-url=']])('posts an explicit empty URL for %s', async (...flags) => {
    const cwd = await mkdtemp(join(tmpdir(), 'create-mugsun-empty-'));
    cleanups.push(() => rm(cwd, { recursive: true, force: true }));
    let sent: GenerateRequest | undefined;
    const stub = await startStubServer({ onZipRequest: (body) => { sent = body; } });
    cleanups.push(() => stub.close());
    const code = await runCli(['demo-app', '--endpoint', stub.endpoint, '--type', 'mobile-app', ...flags, '--yes'],
      { cwd, isTTY: false, stdout: () => {}, stderr: () => {} });
    expect(code).toBe(0);
    expect(sent?.appOptions?.apiBaseUrl).toBe('');
  });

  it('downloads, extracts safely, restores executable bits, and prints adapted nextSteps', async () => {
    const workDir = await mkdtemp(join(tmpdir(), 'create-mugsun-e2e-'));
    cleanups.push(() => rm(workDir, { recursive: true, force: true }));

    let capturedBody: GenerateRequest | undefined;
    let capturedLang: string | undefined;

    const stub = await startStubServer({
      onZipRequest: (body, headers) => {
        capturedBody = body;
        capturedLang = String(headers['accept-language'] ?? '');
      },
    });
    cleanups.push(() => stub.close());

    const stdoutLines: string[] = [];
    const stderrLines: string[] = [];

    const code = await runCli(
      [
        'order-service',
        '--endpoint',
        stub.endpoint,
        '--type',
        'starter-service',
        '--group',
        'com.acme',
        '--db',
        'postgresql',
        '--starters',
        'web,i18n,mybatis',
        '--no-compose',
        '--lang',
        'en',
        '--yes',
      ],
      {
        cwd: workDir,
        isTTY: false,
        stdout: (l) => stdoutLines.push(l),
        stderr: (l) => stderrLines.push(l),
      },
    );

    expect(code).toBe(0);
    expect(capturedLang).toContain('en');
    expect(capturedBody).toMatchObject({
      projectType: 'starter-service',
      groupId: 'com.acme',
      artifactId: 'order-service',
      database: 'postgresql',
      starters: ['web', 'i18n', 'mybatis'],
      deliveryOptions: {
        dockerCompose: false,
        dockerfile: true,
        githubCi: true,
      },
    });

    const outDir = join(workDir, 'order-service');
    expect(await readFile(join(outDir, 'pom.xml'), 'utf8')).toContain('<artifactId>order-service</artifactId>');

    if (process.platform !== 'win32') {
      expect((await stat(join(outDir, 'mvnw'))).mode & 0o777).toBe(0o755);
      expect((await stat(join(outDir, 'scripts/init-db.sh'))).mode & 0o777).toBe(0o755);
      expect((await stat(join(outDir, 'pom.xml'))).mode & 0o777).toBe(0o644);
    }

    const out = stdoutLines.join('\n');
    expect(out).toContain('cd order-service');
    expect(out).toContain('./mvnw test');
    expect(out).not.toContain('unzip order-service.zip');
  });

  it('supports --dry-run preview without touching disk and displays conflict warnings', async () => {
    const workDir = await mkdtemp(join(tmpdir(), 'create-mugsun-dry-'));
    cleanups.push(() => rm(workDir, { recursive: true, force: true }));

    let zipCalled = false;
    const stub = await startStubServer({
      onZipRequest: () => {
        zipCalled = true;
      },
    });
    cleanups.push(() => stub.close());

    const stdoutLines: string[] = [];
    const code = await runCli(
      [
        'erp-demo',
        '--endpoint',
        stub.endpoint,
        '--type',
        'backend',
        '--db',
        'dameng',
        '--modules',
        'track',
        '--dry-run',
        '--yes',
      ],
      {
        cwd: workDir,
        isTTY: false,
        stdout: (l) => stdoutLines.push(l),
        stderr: () => {},
      },
    );

    expect(code).toBe(0);
    expect(zipCalled).toBe(false);
    expect(existsSync(join(workDir, 'erp-demo'))).toBe(false);
    const out = stdoutLines.join('\n');
    expect(out).toContain('erp-demo/');
    expect(out).toContain('pom.xml');
    expect(out).toContain('TRACK_UNSUPPORTED_DATABASE');
  });

  it('refuses non-empty target dir with exit 2 unless --force is passed', async () => {
    const workDir = await mkdtemp(join(tmpdir(), 'create-mugsun-nonempty-'));
    cleanups.push(() => rm(workDir, { recursive: true, force: true }));

    const target = join(workDir, 'existing-app');
    await mkdir(target, { recursive: true });
    await writeFile(join(target, 'keep.txt'), 'important');

    let zipCalls = 0;
    const stub = await startStubServer({
      onZipRequest: () => {
        zipCalls += 1;
      },
    });
    cleanups.push(() => stub.close());

    const stderrLines: string[] = [];
    const denied = await runCli(
      ['existing-app', '--endpoint', stub.endpoint, '--type', 'starter-service', '--yes'],
      {
        cwd: workDir,
        isTTY: false,
        stdout: () => {},
        stderr: (l) => stderrLines.push(l),
      },
    );
    expect(denied).toBe(2);
    expect(zipCalls).toBe(0);
    expect(stderrLines.join('\n')).toContain('--force');

    const allowed = await runCli(
      ['existing-app', '--endpoint', stub.endpoint, '--type', 'starter-service', '--yes', '--force'],
      {
        cwd: workDir,
        isTTY: false,
        stdout: () => {},
        stderr: () => {},
      },
    );
    expect(allowed).toBe(0);
    expect(zipCalls).toBe(1);
    expect(existsSync(join(target, 'pom.xml'))).toBe(true);
  });

  it('surfaces server 400 validation errors (exit 2), 429 Retry-After (exit 1), and 503 errors (exit 1)', async () => {
    const workDir = await mkdtemp(join(tmpdir(), 'create-mugsun-err-'));
    cleanups.push(() => rm(workDir, { recursive: true, force: true }));

    // 400 structured validation error from server
    const stub400 = await startStubServer({
      zipStatus: 400,
      zipContentType: 'application/json',
      zipBody: JSON.stringify({
        code: 'INVALID_PARAMETER',
        message: 'Validation failed on server',
        requestId: '01ERR400000000000000000000',
        details: [{ field: 'groupId', reason: 'pattern', message: 'Invalid groupId' }],
      }),
    });
    cleanups.push(() => stub400.close());

    const err400Lines: string[] = [];
    const code400 = await runCli(
      ['demo-400', '--endpoint', stub400.endpoint, '--type', 'starter-service', '--yes', '--lang', 'en'],
      { cwd: workDir, isTTY: false, stdout: () => {}, stderr: (l) => err400Lines.push(l) },
    );
    expect(code400).toBe(2);
    expect(err400Lines.join('\n')).toContain('INVALID_PARAMETER');
    expect(err400Lines.join('\n')).toContain('01ERR400000000000000000000');

    // 429 rate limited
    const stub429 = await startStubServer({
      zipStatus: 429,
      zipContentType: 'application/json',
      zipHeaders: { 'Retry-After': '9' },
      zipBody: JSON.stringify({
        code: 'RATE_LIMITED',
        message: 'Generator busy',
        requestId: '01ERR429000000000000000000',
        details: [],
      }),
    });
    cleanups.push(() => stub429.close());

    const err429Lines: string[] = [];
    const code429 = await runCli(
      ['demo-429', '--endpoint', stub429.endpoint, '--type', 'starter-service', '--yes', '--lang', 'en'],
      { cwd: workDir, isTTY: false, stdout: () => {}, stderr: (l) => err429Lines.push(l) },
    );
    expect(code429).toBe(1);
    expect(err429Lines.join('\n')).toContain('RATE_LIMITED');
    expect(err429Lines.join('\n')).toContain('9s');

    // 503 template unavailable
    const stub503 = await startStubServer({
      zipStatus: 503,
      zipContentType: 'application/json',
      zipBody: JSON.stringify({
        code: 'TEMPLATE_UNAVAILABLE',
        message: 'Boot source archive unavailable',
        requestId: '01ERR503000000000000000000',
        details: [],
      }),
    });
    cleanups.push(() => stub503.close());

    const code503 = await runCli(
      ['demo-503', '--endpoint', stub503.endpoint, '--type', 'backend', '--yes'],
      { cwd: workDir, isTTY: false, stdout: () => {}, stderr: () => {} },
    );
    expect(code503).toBe(1);
  });

  it('blocks malicious Zip-Slip response from server and writes zero files', async () => {
    const workDir = await mkdtemp(join(tmpdir(), 'create-mugsun-evil-'));
    cleanups.push(() => rm(workDir, { recursive: true, force: true }));

    const evilZip = buildRawZip([
      { name: 'evil/ok.txt', content: 'ok' },
      { name: 'evil/../../escaped.txt', content: 'pwn' },
    ]);

    const stub = await startStubServer({ zipBody: evilZip });
    cleanups.push(() => stub.close());

    const stderrLines: string[] = [];
    const code = await runCli(
      ['evil-out', '--endpoint', stub.endpoint, '--type', 'starter-service', '--yes', '--lang', 'en'],
      { cwd: workDir, isTTY: false, stdout: () => {}, stderr: (l) => stderrLines.push(l) },
    );

    expect(code).toBe(1);
    expect(stderrLines.join('\n')).toContain('ZIP_SECURITY:pathTraversal');
    expect(existsSync(join(workDir, 'evil-out'))).toBe(false);
    expect(existsSync(join(workDir, 'escaped.txt'))).toBe(false);
  });

  it('runs interactive wizard when isTTY=true without --yes and supports dynamically activated cloud type', async () => {
    const workDir = await mkdtemp(join(tmpdir(), 'create-mugsun-interactive-'));
    cleanups.push(() => rm(workDir, { recursive: true, force: true }));

    const baseMeta = loadCatalogMetadata();
    const dynamicMeta = loadCatalogMetadata({
      projectTypes: baseMeta.projectTypes.map((pt) =>
        pt.id === 'cloud'
          ? { ...pt, status: 'active', comingSoon: false, supportsDatabase: true }
          : pt,
      ),
    });

    let capturedType: string | undefined;
    const stub = await startStubServer({
      metadata: dynamicMeta,
      onZipRequest: (body) => {
        capturedType = body.projectType;
      },
    });
    cleanups.push(() => stub.close());

    const code = await runCli(['--endpoint', stub.endpoint], {
      cwd: workDir,
      isTTY: true,
      stdout: () => {},
      stderr: () => {},
      promptWizard: async (_args, meta) => {
        // Prove dynamic metadata delivered the newly activated cloud type
        expect(meta.projectTypes.find((p) => p.id === 'cloud')?.comingSoon).toBe(false);
        return {
          targetDir: 'cloud-svc',
          request: {
            projectType: 'cloud',
            groupId: 'com.acme',
            artifactId: 'cloud-svc',
            name: 'cloud-svc',
            baseDir: 'cloud-svc',
            database: 'postgresql',
          },
        };
      },
    });

    expect(code).toBe(0);
    expect(capturedType).toBe('cloud');
    expect(existsSync(join(workDir, 'cloud-svc', 'pom.xml'))).toBe(true);
  });

  it('sends canonical infraServices in payload, omits when empty, and prints local console URL summary', async () => {
    const workDir = await mkdtemp(join(tmpdir(), 'create-mugsun-infra-'));
    cleanups.push(() => rm(workDir, { recursive: true, force: true }));

    const capturedZipBodies: GenerateRequest[] = [];
    const capturedPreviewBodies: GenerateRequest[] = [];
    const stub = await startStubServer({
      onZipRequest: (body) => capturedZipBodies.push(body),
      onPreviewRequest: (body) => capturedPreviewBodies.push(body),
    });
    cleanups.push(() => stub.close());

    // 1. Comma + repeatable --infra on fullstack
    const stdoutInfra: string[] = [];
    const code1 = await runCli(
      [
        'erp-infra',
        '--endpoint',
        stub.endpoint,
        '--type',
        'fullstack',
        '--infra',
        'powerjob,minio',
        '--infra',
        'mailpit',
        '--lang',
        'en',
        '--yes',
      ],
      {
        cwd: workDir,
        isTTY: false,
        stdout: (l) => stdoutInfra.push(l),
        stderr: () => {},
      },
    );
    expect(code1).toBe(0);
    expect(capturedZipBodies[0]?.infraServices).toEqual(['minio', 'powerjob', 'mailpit']);
    expect(capturedPreviewBodies[0]?.infraServices).toEqual(['minio', 'powerjob', 'mailpit']);

    const out1 = stdoutInfra.join('\n');
    expect(out1).toContain('Local service consoles:');
    expect(out1).toContain('http://127.0.0.1:9001/rustfs/console/index.html');
    expect(out1).toContain('http://127.0.0.1:7700');
    expect(out1).toContain('http://127.0.0.1:8025');
    expect(out1).toContain('RustFS · S3 (Object Storage)');
    expect(out1).toContain('PowerJob');
    expect(out1).not.toContain('PowerJob (PowerJob)');

    // 2. Without --infra, infraServices is omitted cleanly and no console block is printed
    const stdoutPlain: string[] = [];
    const code2 = await runCli(
      ['erp-plain', '--endpoint', stub.endpoint, '--type', 'fullstack', '--lang', 'en', '--yes'],
      {
        cwd: workDir,
        isTTY: false,
        stdout: (l) => stdoutPlain.push(l),
        stderr: () => {},
      },
    );
    expect(code2).toBe(0);
    expect('infraServices' in (capturedZipBodies[1] ?? {})).toBe(false);
    expect(stdoutPlain.join('\n')).not.toContain('Local service consoles:');

    // 3. starter-service with cloud + nacos
    const stdoutNacos: string[] = [];
    const code3 = await runCli(
      [
        'cloud-svc',
        '--endpoint',
        stub.endpoint,
        '--type',
        'starter-service',
        '--starters',
        'web,cloud',
        '--infra',
        'nacos',
        '--lang',
        'zh',
        '--yes',
      ],
      {
        cwd: workDir,
        isTTY: false,
        stdout: (l) => stdoutNacos.push(l),
        stderr: () => {},
      },
    );
    expect(code3).toBe(0);
    expect(capturedZipBodies[2]?.infraServices).toEqual(['nacos']);
    expect(stdoutNacos.join('\n')).toContain('本地容器服务入口：');
    expect(stdoutNacos.join('\n')).toContain('http://127.0.0.1:8849');
  });

  it('fails fast with exit 2 for invalid --infra combinations before contacting /starter.zip', async () => {
    const workDir = await mkdtemp(join(tmpdir(), 'create-mugsun-infra-err-'));
    cleanups.push(() => rm(workDir, { recursive: true, force: true }));

    let zipCalls = 0;
    const stub = await startStubServer({
      onZipRequest: () => {
        zipCalls += 1;
      },
    });
    cleanups.push(() => stub.close());

    const invalidRuns = [
      ['svc-no-cloud', '--endpoint', stub.endpoint, '--type', 'starter-service', '--starters', 'web', '--infra', 'nacos', '--yes'],
      ['mob-infra', '--endpoint', stub.endpoint, '--type', 'mobile-app', '--infra', 'minio', '--yes'],
      ['no-compose-infra', '--endpoint', stub.endpoint, '--type', 'fullstack', '--infra', 'minio', '--no-docker-compose', '--yes'],
      ['bad-infra', '--endpoint', stub.endpoint, '--type', 'fullstack', '--infra', 'unknown-box', '--yes'],
    ];

    for (const argv of invalidRuns) {
      const stderrLines: string[] = [];
      const code = await runCli(argv, {
        cwd: workDir,
        isTTY: false,
        stdout: () => {},
        stderr: (l) => stderrLines.push(l),
      });
      expect(code).toBe(2);
      expect(stderrLines.join('\n')).toContain('infraServices');
    }
    expect(zipCalls).toBe(0);
  });

  it('includes infraServices and local consoles in --dry-run preview output', async () => {
    const workDir = await mkdtemp(join(tmpdir(), 'create-mugsun-infra-dry-'));
    cleanups.push(() => rm(workDir, { recursive: true, force: true }));

    let previewPayload: GenerateRequest | undefined;
    const stub = await startStubServer({
      onPreviewRequest: (body) => {
        previewPayload = body;
      },
    });
    cleanups.push(() => stub.close());

    const stdoutLines: string[] = [];
    const code = await runCli(
      [
        'erp-dry',
        '--endpoint',
        stub.endpoint,
        '--type',
        'fullstack',
        '--infra',
        'minio,observability',
        '--dry-run',
        '--lang',
        'en',
        '--yes',
      ],
      {
        cwd: workDir,
        isTTY: false,
        stdout: (l) => stdoutLines.push(l),
        stderr: () => {},
      },
    );

    expect(code).toBe(0);
    expect(previewPayload?.infraServices).toEqual(['minio', 'observability']);
    const out = stdoutLines.join('\n');
    expect(out).toContain('Infra services: minio, observability');
    expect(out).toContain('http://127.0.0.1:9001/rustfs/console/index.html');
    expect(out).toContain('http://127.0.0.1:3000');
  });
});
