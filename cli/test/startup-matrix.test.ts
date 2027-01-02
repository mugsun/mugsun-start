import { expect, it } from 'vitest';
import { buildNextSteps, labelTerminals, starterCapabilities } from '../src/render.js';
import { computeWarnings, validateGenerateRequest } from '../src/validation.js';
import { loadCatalogMetadata } from './helpers/fixtures.js';

const meta = loadCatalogMetadata();

// Golden service targets from StarterAppGenerator (test uses H2, cloud alone is offline).
// Nacos requires Compose. Vary CI instead of constructing an invalid disabled-Compose request.
const cases = meta.databases.flatMap(({ id: database }) => [
  { starters: [], service: '' },
  { starters: ['web'], service: '' },
  { starters: ['test'], service: '' },
  { starters: ['mybatis'], service: database === 'postgresql' ? 'postgres' : database === 'mysql' ? 'mysql' : '' },
  { starters: ['cache'], service: 'redis' },
  { starters: ['lock'], service: 'redis' },
  { starters: ['mq'], service: 'redis' },
  { starters: ['cloud'], service: '' },
  { starters: ['cloud'], service: 'nacos' },
].flatMap(({ starters, service }) => [false, true].flatMap((dockerfile) => [false, true].map((flag) => {
  const nacos = service === 'nacos';
  const dockerCompose = nacos || flag;
  const deliveryOptions = { dockerCompose, dockerfile, githubCi: nacos && flag };
  const request = {
    projectType: 'starter-service', artifactId: 'billing', database, starters, deliveryOptions,
    infraServices: nacos ? ['nacos'] : [],
  };
  const start = dockerCompose && Boolean(service);
  const expected = [
    ...(start ? ['./scripts/init-env.sh && docker compose up -d'] : []),
    './mvnw -B test',
    (start ? 'set -a && source .env && set +a && ' : '') + './mvnw spring-boot:run',
  ];
  return { request, expected, service, composeFile: dockerCompose && (!!service || dockerfile) };
}))));

it('covers 252 distinct legal starter configurations', () => {
  expect(cases).toHaveLength(252);
  expect(new Set(cases.map(({ request }) => JSON.stringify(request))).size).toBe(252);
});

it.each(cases)('Server fallback #%# $request', ({ request, expected, composeFile, service }) => {
  expect(validateGenerateRequest(request, meta, 'en')).toEqual([]);
  const caps = starterCapabilities(request, meta);
  expect(caps.hasCompose).toBe(composeFile);
  expect(caps.dbContainer).toBe(service === 'postgres' || service === 'mysql');
  expect(caps.redis).toBe(service === 'redis');
  expect(caps.nacos).toBe(service === 'nacos');
  for (const locale of ['en', 'zh'] as const) {
    const steps = buildNextSteps({ request, metadata: meta, targetDir: '.', locale });
    expect(steps).toEqual(expected);
  }
});

it('keeps every server step and identifies terminals for both launch guides', () => {
  const params = {
    request: { projectType: 'fullstack', database: 'mysql', artifactId: 'v1' },
    metadata: meta, locale: 'en' as const, targetDir: "v1 a'b",
  };
  const serverNextSteps = [
    'unzip v1.zip && cd v1', 'a', 'b', 'c', 'd',
    'cd backend && ./mvnw spring-boot:run', 'cd frontend && pnpm dev',
  ];
  const steps = buildNextSteps({ ...params, serverNextSteps });
  expect(steps).toHaveLength(7);
  for (const guide of [steps, buildNextSteps(params)]) {
    expect(guide[0]).toBe("cd 'v1 a'\\''b'");
    const labeled = labelTerminals(guide, params.request.projectType, params.locale);
    expect(labeled.at(-2)).toContain('Terminal 1');
    expect(labeled.at(-1)).toContain('Terminal 2');
    expect(guide.at(-1)).toContain('cd frontend');
  }
});

it.each(['gis', 'ai'])('limits local MySQL warnings to %s', (id) => {
  const warning = computeWarnings({
    projectType: 'backend', artifactId: 'v1', database: 'mysql', modules: [id],
  }, meta).find((item) => item.code === 'DIALECT_EXTENSION_FALLBACK');
  for (const text of [warning?.message.zh, warning?.message.en]) {
    expect(text).toContain(id === 'gis' ? 'PostGIS MVT' : 'pgvector');
    expect(text).not.toContain(id === 'gis' ? 'AI' : 'GIS');
  }
});
