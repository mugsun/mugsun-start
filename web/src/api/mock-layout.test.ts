import { strFromU8, unzipSync } from 'fflate'
import { expect, it } from 'vitest'
import { MOCK_BASE, buildMockMetadata, mockFetch } from './mock'
import type { GenerateRequest } from './types'

const meta = buildMockMetadata()
const post = (path: string, request: GenerateRequest) => mockFetch(MOCK_BASE + path, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request)
})

async function archive(response: Response, root: string) {
  expect(response.status).toBe(200)
  const entries = unzipSync(new Uint8Array(await response.arrayBuffer()))
  const files = Object.keys(entries).map((path) => {
    expect(path.startsWith(root + '/')).toBe(true)
    return path.slice(root.length + 1)
  })
  const read = (path: string) => {
    expect(files).toContain(path)
    return strFromU8(entries[root + '/' + path])
  }
  return { files, read }
}

// Golden paths from ProjectGeneratorService.generateBackend/generateFullstack and BootPlatformSlicer.addBizModule.
it.concurrent.each([
  { projectType: 'backend', includeApp: false, packageName: '', bizPackage: '', pkg: 'org.demo.billing_api' },
  { projectType: 'backend', includeApp: true, packageName: 'org.base', bizPackage: '', pkg: 'org.base' },
  { projectType: 'fullstack', includeApp: false, packageName: 'org.base', bizPackage: 'org.biz', pkg: 'org.biz' },
  { projectType: 'fullstack', includeApp: true, packageName: ' ', bizPackage: ' ', pkg: 'org.demo.billing_api' }
])('$projectType includeApp=$includeApp', async ({ pkg, ...layout }) => {
  const request = { ...layout, groupId: 'org.demo', artifactId: 'billing-api', database: 'kingbase', modules: ['gis'] }
  const { files, read } = await archive(await post('/starter.zip', request), 'billing-api')
  const frontend = layout.projectType === 'fullstack'
  const prefix = frontend || layout.includeApp ? 'backend/' : ''
  const biz = prefix + 'billing-api-biz/'
  const java = biz + 'src/main/java/' + pkg.replaceAll('.', '/') + '/'
  expect(files.includes('pom.xml')).toBe(!prefix)
  expect(files.some((p) => p.startsWith('frontend/'))).toBe(frontend)
  expect(files.some((p) => p.startsWith('mobile/'))).toBe(layout.includeApp)
  expect(files).toEqual(expect.arrayContaining([
    'README.md', 'docker-compose.yml', 'scripts/init-env.sh', '.github/workflows/ci.yml',
    ...['pom.xml', 'mvnw', 'Dockerfile', 'scripts/init-db.sh', 'mugsun-boot-core/pom.xml', 'mugsun-boot-gis/pom.xml',
      'mugsun-boot-core/src/main/resources/application.yml',
      'mugsun-boot-server/src/main/resources/mugsun-dialect.yml'].map((p) => prefix + p),
    biz + 'pom.xml', java + 'dto/BizInfoResponse.java', java + 'BillingApiBizAutoConfiguration.java',
    biz + 'src/test/java/' + pkg.replaceAll('.', '/') + '/controller/BillingApiBizControllerTest.java'
  ]))
  if (prefix) {
    expect(files).not.toContain('backend/docker-compose.yml')
    expect(files).not.toContain('backend/scripts/init-env.sh')
    expect(files).not.toContain('scripts/init-db.sh')
  }
  expect(read(prefix + 'pom.xml').match(/<module>.*?<\/module>/g)).toEqual(
    ['mugsun-boot-core', 'mugsun-boot-gis', 'billing-api-biz', 'mugsun-boot-server'].map((m) => '<module>' + m + '</module>')
  )
  const ci = read('.github/workflows/ci.yml')
  expect(ci).toContain('run: chmod +x mvnw && ./mvnw -B -pl billing-api-biz,mugsun-boot-server -am -Pfast test')
  expect(ci.includes('working-directory: backend')).toBe(!!prefix)
  expect(ci.includes('working-directory: frontend')).toBe(frontend)
  expect(ci.includes('pnpm/action-setup')).toBe(frontend)
  expect(read(prefix + 'mugsun-boot-server/pom.xml')).toContain('<mainClass>com.mugsun.boot.MugsunApplication</mainClass>')
  expect(read(biz + 'pom.xml')).toContain('<artifactId>mugsun-boot</artifactId>')
  expect(read(biz + 'src/test/java/' + pkg.replaceAll('.', '/') + '/controller/BillingApiBizControllerTest.java'))
    .toContain('registersAutoConfigurationImports')
  expect(read(prefix + 'mugsun-boot-server/pom.xml')).toContain('<artifactId>billing-api-biz</artifactId>')
  expect(read(java + 'controller/BillingApiBizController.java')).toContain('package ' + pkg + '.controller;')
  expect(read(biz + 'src/main/resources/META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports'))
    .toBe(pkg + '.BillingApiBizAutoConfiguration\n')
  if (frontend) {
    const manager = 'pnpm@' + meta.platform.pnpmVersion
    expect(JSON.parse(read('frontend/package.json')).packageManager).toBe(manager)
    expect(read('frontend/Dockerfile')).toContain(manager)
    expect(read('.github/workflows/ci.yml')).toContain(meta.platform.pnpmVersion)
  }
  if (layout.includeApp) expect(files).toEqual(expect.arrayContaining(['mobile/package.json', 'mobile/config/env.ts', 'mobile/manifest.json']))
  const preview = await (await post('/api/v1/preview', request)).json()
  expect(preview.keyFiles).toContain(java + 'BillingApiBizAutoConfiguration.java')
  expect(preview.nextSteps.en).toContain('set -a && source .env && set +a && ' +
    (prefix ? '(cd backend && ./scripts/init-db.sh)' : './scripts/init-db.sh'))
})

// StarterAppGenerator.buildPomXml always includes the Boot compile dependency, even for test-only selections.
it.concurrent.each([
  { artifactId: 'spring', cls: 'SpringApplication', starters: ['test'], packageName: '', pkg: 'org.demo.spring', mvc: false },
  { artifactId: 'spring-boot', cls: 'SpringBootApplication', starters: ['web'], packageName: '', pkg: 'org.demo.spring_boot', mvc: true },
  { artifactId: 'billing', cls: 'BillingApplication', starters: ['doc'], packageName: 'org.base', pkg: 'org.base', mvc: true },
  { artifactId: 'batch', cls: 'BatchApplication', starters: [], packageName: '', pkg: 'org.demo.batch', mvc: false },
  { artifactId: 'data', cls: 'DataApplication', starters: ['mybatis'], packageName: '', pkg: 'org.demo.data', mvc: false }
])('starter-service $artifactId', async ({ cls, pkg, mvc, ...options }) => {
  const request = { projectType: 'starter-service', groupId: 'org.demo', bizPackage: 'org.biz', ...options }
  const { files, read } = await archive(await post('/starter.zip', request), request.artifactId)
  const path = pkg.replaceAll('.', '/') + '/'
  const java = 'src/main/java/' + path
  expect(files).toEqual(expect.arrayContaining([
    'pom.xml', 'mvnw', 'mvnw.cmd', '.mvn/wrapper/maven-wrapper.properties', 'src/main/resources/application.yml',
    java + 'dto/GreetingResponse.java', java + 'service/GreetingService.java',
    'src/test/java/' + path + cls + 'Tests.java', 'src/test/resources/application-test.yml'
  ]))
  expect(files.includes(java + 'controller/GreetingController.java')).toBe(mvc)
  expect(files.some((p) => p.includes('-biz/'))).toBe(false)
  const app = read(java + cls + '.java')
  expect(app).toContain('package ' + pkg + ';')
  expect(app).toContain('@org.springframework.boot.autoconfigure.SpringBootApplication')
  expect(app).toContain('org.springframework.boot.SpringApplication.run(' + cls + '.class, args);')
  expect(app).not.toContain('import org.springframework.boot')
  const pom = read('pom.xml')
  expect(pom).toContain('<id>ban-jackson2-autoconfigure</id>')
  expect(pom).toContain('<exclude>org.springframework.boot:spring-boot-starter-jackson2</exclude>')
  const tests = read('src/test/java/' + path + cls + 'Tests.java')
  expect(tests.includes('contextLoadsAndSerializesWithJackson3')).toBe(options.starters.includes('web'))
  expect(read('.github/workflows/ci.yml')).toContain('run: chmod +x mvnw && ./mvnw -B verify')
  const deps = [...pom.matchAll(/<dependency>([\s\S]*?)<\/dependency>/g)].map((m) => m[1])
  const dep = (name: string) => deps.find((d) => d.includes('<artifactId>' + name + '</artifactId>'))
  expect(dep('mugsun-bom')).toContain('<scope>import</scope>')
  expect(dep('mugsun-bom')).toContain('<type>pom</type>')
  const boot = dep(mvc ? 'spring-boot-starter-webmvc' : 'spring-boot-starter')
  expect(boot).toContain('<groupId>org.springframework.boot</groupId>')
  expect(boot).not.toContain('<scope>')
  expect(dep('spring-boot-starter-test')).toContain('<scope>test</scope>')
  for (const id of options.starters) expect(dep(meta.starters.find((s) => s.id === id)!.artifactId)).toBeDefined()
  expect(!!dep('mugsun-core-tool')).toBe(!options.starters.length)
  expect(!!dep('spring-boot-starter-flyway')).toBe(options.starters.includes('mybatis'))
  if (options.starters.includes('test') || options.starters.includes('mybatis')) expect(dep('h2')).toContain('<scope>test</scope>')
})

it.concurrent.each(['backend', 'fullstack', 'starter-service'])('omits disabled delivery files for %s', async (projectType) => {
  const req = { projectType, includeApp: projectType === 'backend', artifactId: 'billing', database: 'kingbase',
    deliveryOptions: { dockerCompose: false, dockerfile: false, githubCi: false } }
  const { files } = await archive(await post('/starter.zip', req), 'billing')
  expect(files.some((p) => /(^|\/)(Dockerfile|docker-compose\.yml|init-env\.sh|ci\.yml)$/.test(p))).toBe(false)
  expect(files.includes('backend/scripts/init-db.sh')).toBe(projectType !== 'starter-service')
})

it.concurrent.each(['apiBaseUrl', 'appApiBaseUrl', 'appOptions.apiBaseUrl'])('mobile-app GET preserves %s=', async (key) => {
  const url = MOCK_BASE + '/starter.zip?type=mobile-app&appSlug=my--app--&' + key + '='
  const { files, read } = await archive(await mockFetch(url), 'my-app')
  expect(files).toEqual(expect.arrayContaining(['manifest.json', 'config/env.ts', 'config/compliance.ts', 'pages.json', 'package.json']))
  expect(files).not.toContain('pom.xml')
  expect(files.some((p) => p.startsWith('mobile/'))).toBe(false)
  expect(JSON.parse(read('package.json')).name).toBe('my-app')
  expect(read('config/env.ts')).toContain("restBaseUrl: 'https://origin.example.test/api'")
  expect(read('config/compliance.ts')).toContain("shareBaseUrl: 'https://origin.example.test/share'")
})

it('keeps the empty URL in prepared downloads and overlay fallback URLs', async () => {
  const request = { projectType: 'backend', includeApp: true, artifactId: 'billing', appOptions: { apiBaseUrl: '' } }
  for (const stage of ['prepare', 'overlay']) {
    const result = await (await post('/api/v1/generate/' + stage, request)).json()
    const url = result.downloadUrl ?? result.fallbackDownloadUrl
    expect(new URL(url, 'https://api.example.test').searchParams.get('apiBaseUrl')).toBe('')
    const { read } = await archive(await mockFetch(MOCK_BASE + url), 'billing')
    expect(read('mobile/config/env.ts')).toContain("apiBaseUrl: 'https://origin.example.test'")
  }
})
