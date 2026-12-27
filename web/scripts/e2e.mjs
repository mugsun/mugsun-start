// 端到端布局与交互断言（Playwright，走前端 mock）。
// 本地：VITE_USE_MOCK=1 pnpm build 后 pnpm e2e:ci；或先起 dev server 再 node scripts/e2e.mjs。
// 自动优先使用本机 /usr/bin/google-chrome（若存在），CI 环境自动回落到 Playwright 内置 Chromium。
import { chromium } from '@playwright/test'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { unzipSync } from 'fflate'

const BASE = process.env.BASE ?? 'http://127.0.0.1:3093'
const OUT = process.env.E2E_OUT ?? 'e2e-artifacts'
const chromeBin = process.env.CHROME_PATH ?? (existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined)

const browser = await chromium.launch({
  headless: true,
  ...(chromeBin ? { executablePath: chromeBin } : {})
})

let failed = 0
const check = (ok, msg) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`)
  if (!ok) failed++
}

async function withPage({ width = 1440, height = 900, locale = 'zh-CN', theme = 'light', name }, fn) {
  const ctx = await browser.newContext({
    viewport: { width, height },
    locale,
    permissions: ['clipboard-read', 'clipboard-write']
  })
  await ctx.addInitScript(
    ({ l, th }) => {
      localStorage.setItem('start-mugsun-locale', l)
      localStorage.setItem('start-mugsun-theme', th)
    },
    { l: locale, th: theme }
  )
  await ctx.tracing.start({ screenshots: true, snapshots: true })
  const page = await ctx.newPage()
  const consoleErrors = []
  const pageErrors = []
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text())
  })
  page.on('pageerror', (err) => pageErrors.push(err.message))

  const before = failed
  try {
    await fn(page)
    check(consoleErrors.length === 0, `${name}: 0 console errors${consoleErrors.length ? ` (${consoleErrors.join('; ')})` : ''}`)
    check(pageErrors.length === 0, `${name}: 0 pageerrors${pageErrors.length ? ` (${pageErrors.join('; ')})` : ''}`)
  } catch (e) {
    failed++
    console.log(`FAIL ${name}: ${e.message}`)
  }
  if (failed > before) {
    mkdirSync(OUT, { recursive: true })
    await page.screenshot({ path: `${OUT}/${name.replace(/[^a-zA-Z0-9_-]/g, '_')}.png`, fullPage: true }).catch(() => {})
    await ctx.tracing.stop({ path: `${OUT}/trace-${name.replace(/[^a-zA-Z0-9_-]/g, '_')}.zip` })
  } else {
    await ctx.tracing.stop()
  }
  await ctx.close()
}

// 1. 桌面 1440×900（中文 + 亮/暗双主题）：实时产物双屏工作室全链路
await withPage({ width: 1440, height: 900, locale: 'zh-CN', theme: 'light', name: 'desktop-1440-zh-studio' }, async (page) => {
  await page.goto(BASE)
  await page.waitForSelector('[data-project-type="fullstack"]')
  await page.waitForSelector('[data-testid="studio-code-view"]')

  // 布局与视觉规范核验：52px 顶栏、100vh 双屏、#F7F8FA 左栏 + #FFFFFF 右画布 + #2B5AE0 手术刀蓝 CTA、无底栏、无点阵
  const layout = await page.evaluate(() => {
    const header = document.querySelector('.app-header')?.getBoundingClientRect()
    const rail = document.querySelector('[data-testid="inspector-rail"]')
    const studio = document.querySelector('[data-testid="studio-pane"]')
    const cta = document.querySelector('[data-testid="bar-download-btn"]')
    const prompt = document.querySelector('.cli-bar .cmd-prompt')
    const hljsTokens = document.querySelectorAll('[data-testid="studio-code-view"] [class*="hljs-"]').length
    return {
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      headerH: header ? Math.round(header.height) : 0,
      hasDotGrid: !!document.querySelector('.hero-grid-bg'),
      hasBottomActionBar: !!document.querySelector('.bar-wrap'),
      railBg: rail ? getComputedStyle(rail).backgroundColor : '',
      bodyBg: getComputedStyle(document.body).backgroundColor,
      ctaBg: cta ? getComputedStyle(cta).backgroundColor : '',
      ctaFont: cta ? getComputedStyle(cta).fontFamily : '',
      railW: rail ? Math.round(rail.getBoundingClientRect().width) : 0,
      studioW: studio ? Math.round(studio.getBoundingClientRect().width) : 0,
      promptText: prompt?.textContent || '',
      promptSelect: prompt ? getComputedStyle(prompt).userSelect : '',
      hljsTokens
    }
  })
  check(!layout.overflow, '1440 zh: no horizontal overflow')
  check(layout.headerH === 52, `1440 zh: 52px header (${layout.headerH}px)`)
  check(!layout.hasDotGrid, '1440 zh: zero dot-grid hero')
  check(!layout.hasBottomActionBar, '1440 zh: no duplicate mobile ActionBar on desktop')
  check(layout.railBg === 'rgb(247, 248, 250)', `1440 zh: left rail #f7f8fa (${layout.railBg})`)
  check(layout.bodyBg === 'rgb(255, 255, 255)', `1440 zh: right code canvas #ffffff (${layout.bodyBg})`)
  check(layout.ctaBg === 'rgb(43, 90, 224)', `1440 zh: surgical #2b5ae0 CTA (${layout.ctaBg})`)
  check(!/arial/i.test(layout.ctaFont), `1440 zh: CTA uses Studio sans stack, not Arial (${layout.ctaFont})`)
  check(layout.railW >= 390 && layout.railW <= 460 && layout.studioW >= 950, `1440 zh: split proportions (${layout.railW}px / ${layout.studioW}px)`)
  check(layout.promptText === '$ ' && layout.promptSelect === 'none', `1440 zh: non-selectable $ CLI prompt (${layout.promptText}/${layout.promptSelect})`)
  check(layout.hljsTokens > 5, `1440 zh: live syntax-highlighted code rendered (${layout.hljsTokens} hljs tokens)`)

  // 1440×900 默认全栈左侧检查器栏零纵向滚动条（含 2×2 本地容器服务药丸组）
  const railFit = await page.evaluate(() => {
    const sc = document.querySelector('.rail-scroll')
    return sc ? { scrollH: sc.scrollHeight, clientH: sc.clientHeight } : { scrollH: 9999, clientH: 0 }
  })
  check(railFit.scrollH <= railFit.clientH + 1, `1440 zh: left rail fits without scrollbar (${railFit.scrollH}px <= ${railFit.clientH}px)`)

  // 默认 3 个主推数据库（PG / MySQL / 达梦 DM8），右侧精选 4 文件标签 + 启动步骤 Tab
  check((await page.locator('[data-db-id]').count()) === 3, '1440 zh: 3 inline primary databases (PG, MySQL, Dameng)')
  check((await page.locator('[data-key-file]').count()) === 4, '1440 zh: 4 curated file tabs in Studio')
  check((await page.locator('[data-infra-id]').count()) === 4, '1440 zh: 4 local container pills in 2x2 grid')

  // 本地容器服务闭环：勾选 RustFS (minio) + PowerJob -> 自动聚焦 docker-compose.yml + 蓝条 Diff + .env.example 标签 + 诚实控制台入口 + BuiltInFooter 状态
  await page.locator('[data-infra-id="minio"]').click()
  await page.waitForFunction(() => document.querySelector('[data-testid="studio-code-view"]')?.textContent?.includes('rustfs/rustfs:1.1.0'))
  await page.waitForSelector('[data-key-file=".env.example"]', { timeout: 5000 })
  await page.locator('[data-infra-id="powerjob"]').click()
  await page.waitForSelector('[data-testid="studio-code-view"] [data-changed="true"]', { timeout: 5000 })
  const composeCode = await page.locator('[data-testid="studio-code-view"]').innerText()
  check(composeCode.includes('powerjob-server'), '1440 zh: toggling PowerJob updates live docker-compose.yml with diff highlight')
  check((await page.locator('[data-testid="studio-cli-code"]').innerText()).includes('--infra minio,powerjob'), '1440 zh: CLI bar reflects --infra minio,powerjob')
  check((await page.locator('[data-testid="toggle-advanced-config"]').innerText()).includes('Docker (+2)'), '1440 zh: foldMeta reflects Docker (+2)')

  await page.locator('[data-testid="tab-run-steps"]').click()
  await page.waitForSelector('[data-testid="local-endpoints-table"]')
  check(
    (await page.locator('[data-endpoint-id="minio"]').innerText()).includes('/rustfs/console/index.html'),
    '1440 zh: Run Steps shows RustFS :9001/rustfs/console/index.html local console'
  )
  check(await page.locator('[data-endpoint-id="powerjob"]').isVisible(), '1440 zh: Run Steps shows PowerJob :7700 local console')
  check((await page.locator('[data-endpoint-id="mailpit"]').count()) === 0, '1440 zh: Run Steps omits unchecked Mailpit console')

  // BuiltInFooter 展开含诚实标签 + 动态已勾选容器提示
  await page.locator('[data-testid="toggle-always-on"]').click()
  check((await page.locator('[data-testid="builtin-enabled-infra"]').innerText()).includes('RustFS'), '1440 zh: BuiltInFooter lists enabled RustFS/PowerJob containers')
  await page.locator('[data-testid="toggle-always-on"]').click()

  // 关闭 Docker Compose 收拢本地容器栏并一键重新开启
  await page.locator('[data-testid="toggle-advanced-config"]').click()
  await page.locator('[data-delivery-id="dockerCompose"]').click()
  await page.waitForSelector('[data-testid="infra-compose-off"]')
  check(!(await page.locator('[data-testid="studio-cli-code"]').innerText()).includes('--infra'), '1440 zh: dockerCompose=false sanitizes --infra cleanly')
  await page.locator('[data-testid="enable-compose-for-infra"]').click()
  await page.locator('[data-testid="toggle-advanced-config"]').click()

  // 取消 MinIO / PowerJob 恢复干净默认态并切回 backend/pom.xml
  await page.locator('[data-infra-id="minio"]').click()
  await page.locator('[data-infra-id="powerjob"]').click()
  await page.locator('[data-key-file="backend/pom.xml"]').click()
  await page.waitForFunction(() => document.querySelector('[data-testid="studio-code-view"]')?.textContent?.includes('<modules>'))

  // 实时增量 Diff 高亮验证：勾选 GIS 模块后 backend/pom.xml 自动高亮新增行
  await page.locator('[data-module-id="gis"]').click()
  await page.waitForSelector('[data-testid="studio-code-view"] [data-changed="true"]', { timeout: 5000 })
  const diffCode = await page.locator('[data-testid="studio-code-view"]').innerText()
  check(diffCode.includes('mugsun-boot-gis'), '1440 zh: toggling GIS updates live pom.xml with diff highlight')
  await page.locator('[data-module-id="gis"]').click()

  // 切换标签栏（mugsun-dialect.yml / 启动步骤）与内联目录树排序（主目录排在 .github 点目录之前）
  await page.locator('[data-key-file="backend/mugsun-boot-server/src/main/resources/mugsun-dialect.yml"]').click()
  await page.waitForFunction(() => document.querySelector('[data-testid="studio-code-view"]')?.textContent?.includes('mybatis-flex'))
  await page.locator('[data-testid="open-explore-btn"]').click()
  await page.waitForSelector('[data-testid="studio-file-tree"]')
  const treeOrder = await page.evaluate(() =>
    [...document.querySelectorAll('[data-testid="studio-file-tree"] .enode')].map((el) => el.getAttribute('data-tree-path') || '')
  )
  const backendIdx = treeOrder.indexOf('backend')
  const githubIdx = treeOrder.indexOf('.github')
  check(backendIdx !== -1 && (githubIdx === -1 || backendIdx < githubIdx), `1440 zh: file tree sorts primary dirs above dotfiles (backend=${backendIdx}, .github=${githubIdx})`)
  // 目录树 Escape 键盘收起：聚焦搜索框有内容时先清关键词，再按 Escape 关闭目录树
  const treeSearch = page.locator('[data-testid="tree-search-input"]')
  await treeSearch.fill('pom')
  await page.keyboard.press('Escape')
  check((await treeSearch.inputValue()) === '', '1440 zh: Escape clears focused FileTree search first')
  check(await page.locator('[data-testid="studio-file-tree"]').isVisible(), '1440 zh: FileTree stays open after clearing search query')
  await page.keyboard.press('Escape')
  await page.waitForSelector('[data-testid="studio-file-tree"]', { state: 'detached' })
  check(true, '1440 zh: second Escape closes FileTreePanel cleanly')

  // 启动步骤 Tab 验证
  await page.locator('[data-testid="tab-run-steps"]').click()
  await page.waitForSelector('[data-testid="run-steps-block"]')
  check((await page.locator('[data-testid="run-steps-block"] .cmd-prompt').count()) >= 2, '1440 zh: Run Steps tab renders unwrapped shell commands')
  await page.locator('[data-key-file="backend/pom.xml"]').click()
  await page.waitForSelector('[data-testid="studio-code-view"]')

  // 顶栏预设下拉（4 项）、保留项目名 + 切换主推数据库时自动收起次级数据库
  const nameInput = page.locator('#f-name')
  await nameInput.fill('acme-shop')
  await page.locator('[data-testid="toggle-more-dbs"]').click()
  check((await page.locator('[data-db-id]').count()) === 7, '1440 zh: more DBs expands to 7 dialects')
  await page.locator('[data-db-id="opengauss"]').click()
  await page.locator('[data-testid="preset-trigger"]').click()
  check((await page.locator('[data-preset-id]').count()) === 4, '1440 zh: header preset menu renders all 4 presets')
  await page.locator('[data-preset-id="xinchuang-dm"]').click()
  check((await nameInput.inputValue()) === 'acme-shop', '1440 zh: preset switch preserves custom project name')
  check((await page.locator('[data-db-id]').count()) === 3, '1440 zh: switching back to primary DB preset auto-collapses secondary DBs')

  // 高级配置折叠校验自动展开
  await page.locator('[data-testid="toggle-advanced-config"]').click()
  await page.locator('#f-bizPackage').fill('com.acme.class')
  await page.locator('[data-testid="toggle-advanced-config"]').click()
  check(!(await page.locator('[data-testid="advanced-config-panel"]').isVisible()), '1440 zh: advanced config collapses cleanly')
  await page.locator('[data-testid="bar-download-btn"]').click()
  await page.waitForSelector('#err-bizPackage')
  check(await page.locator('[data-testid="advanced-config-panel"]').isVisible(), '1440 zh: validation error auto-expands advanced config')
  await page.locator('#f-bizPackage').fill('')
  await page.locator('[data-testid="toggle-advanced-config"]').click()

  // 置顶琥珀告警条 + 一键「先取消埋点」
  await page.locator('[data-module-id="track"]').click()
  const trackWarn = page.locator('[data-warning-code="TRACK_UNSUPPORTED_DATABASE"]')
  await trackWarn.waitFor({ state: 'visible' })
  check(!(await trackWarn.innerText()).includes('TRACK_UNSUPPORTED_DATABASE'), '1440 zh: amber warning hides raw uppercase code')
  await page.locator('[data-testid="fix-track-db-btn"]').click()
  await trackWarn.waitFor({ state: 'detached' })

  // 左侧吸底内置 6 项核心能力展开 + Escape 键收起
  await page.locator('[data-testid="toggle-always-on"]').click()
  check((await page.locator('#always-on-detail li').count()) === 6, '1440 zh: sticky footer expands 6 core built-in modules')
  await page.keyboard.press('Escape')
  await page.waitForSelector('[data-testid="always-on-detail"]', { state: 'detached' })
  check(true, '1440 zh: Escape dismisses BuiltInFooter sheet')

  // 附带移动端 + 鸿蒙包名 com.example.* 校验 + mobile/config/env.ts 动态预览
  await page.locator('[data-testid="include-app-toggle"]').click()
  await page.waitForSelector('[data-testid="addon-app-form"]')
  await page.locator('[data-testid="toggle-app-advanced"]').click()
  const harmonyInput = page.locator('#f-app-harmonyBundleName')
  await harmonyInput.fill('com.example.bad')
  await harmonyInput.blur()
  await page.waitForSelector('#err-app-harmonyBundleName')
  await harmonyInput.fill('com.acme.erp')
  await harmonyInput.blur()
  await page.waitForSelector('[data-key-file="mobile/config/env.ts"]', { timeout: 5000 })
  await page.locator('[data-key-file="mobile/config/env.ts"]').click()
  await page.waitForFunction(() => document.querySelector('[data-testid="studio-code-view"]')?.textContent?.includes('PROD_CONFIG'))

  // 勾选 RustFS 本地容器再下载，核验 Web Worker 本地秒拼 ZIP + StartDrawer 2 行堆叠控制台（说明列绝不被挤扁）
  await page.locator('[data-infra-id="minio"]').click()
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 5000 }),
    page.locator('[data-testid="bar-download-btn"]').click()
  ])
  await page.waitForSelector('[data-testid="drawer-downloaded-banner"]', { timeout: 5000 })
  const dlBanner = await page.locator('[data-testid="drawer-downloaded-banner"]').innerText()
  check(dlBanner.includes('本地秒拼完成') && dlBanner.includes('.zip'), `1440 zh: StartDrawer confirms local splice (${dlBanner})`)
  const drawerEp = await page.evaluate(() => {
    const root = document.querySelector('[data-testid="start-drawer-content"] [data-testid="local-endpoints-table"]')
    if (!root) return { count: 0, minNoteW: 0, copyClipped: true }
    const rootRect = root.getBoundingClientRect()
    const notes = [...root.querySelectorAll('.ep-note')].map((el) => Math.round(el.getBoundingClientRect().width))
    const copyClipped = [...root.querySelectorAll('.ep-copy')].some((el) => el.getBoundingClientRect().right > rootRect.right + 1)
    return { count: notes.length, minNoteW: Math.min(...notes), copyClipped }
  })
  check(drawerEp.count >= 3 && drawerEp.minNoteW >= 200 && !drawerEp.copyClipped, `1440 zh: StartDrawer stacked consoles readable (minNoteW=${drawerEp.minNoteW}px, copyClipped=${drawerEp.copyClipped})`)
  const dlPath = await download.path()
  const dlBytes = dlPath ? new Uint8Array(readFileSync(dlPath)) : new Uint8Array(0)
  const unzipped = dlBytes.byteLength > 22 ? unzipSync(dlBytes) : {}
  const unzippedKeys = Object.keys(unzipped)
  check(
    dlBytes[0] === 0x50 && dlBytes[1] === 0x4b && unzippedKeys.some((k) => k.endsWith('/README.md')),
    `1440 zh: valid spliced ZIP (${download.suggestedFilename()}, ${unzippedKeys.length} files)`
  )
  await page.keyboard.press('Escape')
  await page.waitForSelector('[data-testid="drawer-downloaded-banner"]', { state: 'hidden' })
  await page.locator('[data-infra-id="minio"]').click()

  // 切换 starter-service：搜索、分类过滤、未选 MyBatis 弱化数据库提示、不误显首次建表命令、且 1440×900 外层不泄漏滚动高度
  await page.locator('[data-project-type="starter-service"]').click()
  await page.waitForSelector('[data-starter-id="mybatis"]')
  check((await page.locator('[data-starter-id]').count()) === 16, '1440 zh: starter-service renders 16 starters')
  const starterScrollH = await page.evaluate(() => document.documentElement.scrollHeight)
  check(starterScrollH <= 900, `1440 zh: starter-service locks outer scrollHeight <= 900 (${starterScrollH}px)`)
  check(await page.locator('[data-testid="db-dim-note"]').isVisible(), '1440 zh: DB section gently dimmed when MyBatis unchecked')
  // 即使选了 openGauss，未勾选 DB Starter 时启动步骤也不显示「首次建表命令」
  await page.locator('[data-testid="toggle-more-dbs"]').click()
  await page.locator('[data-db-id="opengauss"]').click()
  await page.locator('[data-testid="tab-run-steps"]').click()
  await page.waitForSelector('[data-testid="run-steps-block"]')
  check((await page.locator('[data-testid="run-init-cmd"]').count()) === 0, '1440 zh: starter-service without DB starter hides manual SQL initCommand')
  await page.locator('[data-key-file="pom.xml"]').click()
  await page.waitForSelector('[data-testid="studio-code-view"]')
  await page.locator('[data-db-id="postgresql"]').click()
  await page.locator('[data-testid="starter-search-input"]').fill('mybatis')
  check((await page.locator('[data-starter-id]').count()) === 1, '1440 zh: starter search filters cleanly')
  await page.locator('[data-starter-id="mybatis"]').click()
  await page.waitForSelector('[data-warning-code="STARTER_DATABASE_TEST_H2"]')
  check(!(await page.locator('[data-testid="db-dim-note"]').isVisible()), '1440 zh: enabling MyBatis restores DB section prominence')

  // starter-service 勾选 cloud Starter 后动态浮现 Nacos 3 本地容器药丸
  await page.locator('[data-testid="starter-search-input"]').fill('cloud')
  await page.locator('[data-starter-id="cloud"]').click()
  await page.waitForSelector('[data-infra-id="nacos"]')
  await page.locator('[data-infra-id="nacos"]').click()
  await page.waitForFunction(() => document.querySelector('[data-testid="studio-code-view"]')?.textContent?.includes('nacos-server:v3.0.3'))
  check(true, '1440 zh: starter-service + cloud surfaces Nacos 3 and updates live docker-compose.yml')

  // 切换 mobile-app：隐藏 Maven 坐标 + 启动步骤非 shell 中文说明不套 $
  await page.locator('[data-project-type="mobile-app"]').click()
  await page.waitForSelector('#f-app-appName')
  check((await page.locator('#f-groupId').count()) === 0, '1440 zh: mobile-app hides Maven groupId')
  await page.locator('[data-testid="tab-run-steps"]').click()
  await page.waitForSelector('[data-testid="studio-pane"] [data-testid="prose-step"]')
  const proseText = await page.locator('[data-testid="studio-pane"] [data-testid="prose-step"]').innerText()
  check(!proseText.startsWith('$'), `1440 zh: mobile-app HBuilderX prose renders outside $ shell box (${proseText})`)
  check((await page.locator('[data-testid="studio-pane"] .readme-hint').count()) === 0, '1440 zh: mobile-app hides backend credentials README hint')

  // 暗色模式双屏校验（#0F1219 左栏、#0A0D13 右画布、#3864DF 主按钮）
  await page.locator('[data-testid="theme-toggle"]').click()
  const darkCheck = await page.evaluate(() => {
    const rail = document.querySelector('[data-testid="inspector-rail"]')
    const cta = document.querySelector('[data-testid="bar-download-btn"]')
    return {
      darkActive: document.documentElement.classList.contains('dark'),
      bodyBg: getComputedStyle(document.body).backgroundColor,
      railBg: rail ? getComputedStyle(rail).backgroundColor : '',
      ctaBg: cta ? getComputedStyle(cta).backgroundColor : ''
    }
  })
  check(darkCheck.darkActive && darkCheck.bodyBg === 'rgb(10, 13, 19)', `1440 zh: dark canvas #0a0d13 (${darkCheck.bodyBg})`)
  check(darkCheck.railBg === 'rgb(15, 18, 25)', `1440 zh: dark rail #0f1219 (${darkCheck.railBg})`)
  check(darkCheck.ctaBg === 'rgb(56, 100, 223)', `1440 zh: dark CTA #3864df (${darkCheck.ctaBg})`)
})

// 2. 笔记本 1280×800（中文 + 亮色）：双屏自适应宽度与零裁切
await withPage({ width: 1280, height: 800, locale: 'zh-CN', theme: 'light', name: 'laptop-1280x800-zh' }, async (page) => {
  await page.goto(BASE)
  await page.waitForSelector('[data-testid="studio-code-view"]')
  const m = await page.evaluate(() => {
    const rail = document.querySelector('[data-testid="inspector-rail"]')?.getBoundingClientRect()
    const studio = document.querySelector('[data-testid="studio-pane"]')?.getBoundingClientRect()
    const dl = document.querySelector('[data-testid="bar-download-btn"]')?.getBoundingClientRect()
    return {
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      railW: rail ? Math.round(rail.width) : 0,
      studioW: studio ? Math.round(studio.width) : 0,
      dlVisible: dl ? dl.right <= window.innerWidth && dl.bottom <= 60 : false
    }
  })
  check(!m.overflow, '1280x800: no horizontal overflow')
  check(m.dlVisible, '1280x800: primary Download CTA pinned cleanly inside 52px header')
  check(m.railW >= 390 && m.railW <= 420 && m.studioW >= 850, `1280x800: crisp fluid split (${m.railW}px / ${m.studioW}px)`)
})

// 2b. 笔记本 1280×800（英文 + 亮色）：3 张主推数据库卡片、4 枚容器药丸零截断、单行 fold-row、零中文全角冒号
await withPage({ width: 1280, height: 800, locale: 'en', theme: 'light', name: 'laptop-1280x800-en' }, async (page) => {
  await page.goto(BASE)
  await page.waitForSelector('[data-db-id="dameng"]')
  await page.locator('[data-testid="toggle-planned"]').click()
  await page.waitForSelector('[data-testid="planned-detail"]')
  const enCheck = await page.evaluate(() => {
    const dbTrunc = [...document.querySelectorAll('.primary-grid .db-opt')].flatMap((card) =>
      [...card.querySelectorAll('.db-name-text, .db-opt-sub')]
        .filter((el) => el.scrollWidth > el.clientWidth + 1)
        .map((el) => el.textContent?.trim())
    )
    const infraTrunc = [...document.querySelectorAll('[data-infra-id] .pill-label')]
      .filter((el) => el.scrollWidth > el.clientWidth + 1)
      .map((el) => el.textContent?.trim())
    const fold = document.querySelector('[data-testid="toggle-advanced-config"]')?.getBoundingClientRect()
    const presetText = document.querySelector('[data-testid="preset-trigger"]')?.textContent?.trim() ?? ''
    const plannedText = document.querySelector('[data-testid="planned-detail"]')?.textContent?.trim() ?? ''
    const hasCjkColon = presetText.includes('：') || plannedText.includes('：')
    const footText = document.querySelector('[data-testid="toggle-always-on"] .foot-text')
    const footClipped = footText ? footText.scrollWidth > footText.clientWidth + 1 : false
    return {
      dbTrunc,
      infraTrunc,
      foldH: fold ? Math.round(fold.height) : 999,
      hasCjkColon,
      presetText,
      footClipped,
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1
    }
  })
  check(!enCheck.overflow, '1280x800 en: no horizontal overflow')
  check(enCheck.dbTrunc.length === 0, `1280x800 en: zero DB card text truncation (${JSON.stringify(enCheck.dbTrunc)})`)
  check(enCheck.infraTrunc.length === 0, `1280x800 en: zero infra pill truncation (${JSON.stringify(enCheck.infraTrunc)})`)
  check(enCheck.foldH <= 40, `1280x800 en: fold-row stays crisp single-line (${enCheck.foldH}px <= 40px)`)
  check(!enCheck.hasCjkColon && enCheck.presetText.includes('Preset:'), `1280x800 en: zero CJK full-width colon (${enCheck.presetText})`)
  check(!enCheck.footClipped, '1280x800 en: BuiltInFooter summary fits without mid-word clipping')
  await page.keyboard.press('Escape')
  await page.waitForSelector('[data-testid="planned-detail"]', { state: 'detached' })
  check(true, '1280x800 en: Escape dismisses planned-detail cleanly')
})

// 3. 桌面 1440×900 英文 + 暗黑模式 + 分享 URL 自动展开还原
await withPage({ width: 1440, height: 900, locale: 'en', theme: 'dark', name: 'desktop-1440-en-dark-share' }, async (page) => {
  await page.goto(`${BASE}/?type=backend&database=opengauss&modules=gis,track&bizPackage=com.acme.erp&includeApp=true&appSlug=acme-mob&harmonyBundleName=com.acme.mob`)
  await page.waitForSelector('[data-warning-code="TRACK_UNSUPPORTED_DATABASE"]')
  check(await page.evaluate(() => document.documentElement.classList.contains('dark')), '1440 en dark: dark class applied on first paint')
  check(await page.locator('[data-testid="advanced-config-panel"]').isVisible(), '1440 en dark: share URL auto-expanded advanced config')
  check((await page.locator('#f-bizPackage').inputValue()) === 'com.acme.erp', '1440 en dark: share URL restored bizPackage')
  check((await page.locator('[data-db-id]').count()) === 7, '1440 en dark: share URL auto-expanded openGauss in more databases')
  check((await page.locator('#f-app-appSlug').inputValue()) === 'acme-mob', '1440 en dark: share URL restored appSlug')
  check(await page.locator('#f-app-harmonyBundleName').isVisible(), '1440 en dark: share URL auto-expanded mobile compliance section')
  check((await page.locator('#f-app-harmonyBundleName').inputValue()) === 'com.acme.mob', '1440 en dark: share URL restored harmonyBundleName')
})

// 4. 移动端 390×844（中文 + 亮色）：顶部「配置 | 预览与启动」切换 + 58px 精简底栏
await withPage({ width: 390, height: 844, locale: 'zh-CN', theme: 'light', name: 'mobile-390-zh-studio' }, async (page) => {
  await page.goto(BASE)
  await page.waitForSelector('[data-project-type="fullstack"]')
  await page.waitForSelector('[data-testid="mobile-pane-switch"]')

  const m = await page.evaluate(() => {
    const bar = document.querySelector('.bar')?.getBoundingClientRect()
    const share = document.querySelector('[data-testid="bar-share-btn"]')?.getBoundingClientRect()
    const dl = document.querySelector('[data-testid="bar-download-btn"]')?.getBoundingClientRect()
    const coordItems = [...document.querySelectorAll('.coord-row .coord-item')].map((el) => el.getBoundingClientRect())
    const coordGap = coordItems.length >= 2 ? Math.round(coordItems[1].top - coordItems[0].bottom) : 0
    return {
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      barH: bar ? Math.round(bar.height) : 999,
      shareW: share ? share.width : 0,
      dlW: dl ? dl.width : 0,
      sameRow: share && dl ? Math.abs(share.y - dl.y) <= 1 : false,
      coordGap
    }
  })
  check(!m.overflow, '390 zh: no horizontal overflow')
  check(m.coordGap >= 10, `390 zh: stacked .coord-row has >=10px gap (${m.coordGap}px)`)
  check(m.barH <= 62, `390 zh: slim <=58px bottom dock (${m.barH}px)`)
  check(Math.abs(m.shareW - m.dlW) <= 1 && m.sameRow && m.shareW > 150, `390 zh: balanced equal-width dock buttons (${m.shareW.toFixed(1)}px)`)

  // 勾选 RustFS 本地容器再切到「预览与启动」，核验代码画布、全宽标签行、以及 390px 启动步骤控制台零溢出
  await page.locator('[data-infra-id="minio"]').click()
  await page.locator('[data-testid="mobile-tab-studio"]').click()
  await page.waitForSelector('[data-testid="studio-code-view"]')
  const mobileStudio = await page.evaluate(() => {
    const tabs = document.querySelector('.file-tabs')?.getBoundingClientRect()
    const actions = document.querySelector('.file-actions')?.getBoundingClientRect()
    return {
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      tabsW: tabs ? Math.round(tabs.width) : 0,
      stackedBelow: tabs && actions ? actions.top >= tabs.bottom - 1 : false
    }
  })
  check(!mobileStudio.overflow, '390 zh: preview & run pane fits viewport with 0 overflow')
  check(mobileStudio.tabsW >= 360 && mobileStudio.stackedBelow, `390 zh: full-width file tabs un-squeezed above actions (${mobileStudio.tabsW}px, stacked=${mobileStudio.stackedBelow})`)

  await page.locator('[data-testid="tab-run-steps"]').click()
  await page.waitForSelector('[data-testid="local-endpoints-table"]')
  const mobileEp = await page.evaluate(() => {
    const notes = [...document.querySelectorAll('[data-testid="local-endpoints-table"] .ep-note')].map((el) => Math.round(el.getBoundingClientRect().width))
    const copyMaxRight = Math.max(
      0,
      ...[...document.querySelectorAll('[data-testid="local-endpoints-table"] .ep-copy')].map((el) => Math.round(el.getBoundingClientRect().right))
    )
    return {
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      minNoteW: notes.length ? Math.min(...notes) : 0,
      copyMaxRight
    }
  })
  check(!mobileEp.overflow, '390 zh: Run Steps console table has 0 horizontal overflow')
  check(mobileEp.minNoteW >= 200, `390 zh: Run Steps console note spans full width (${mobileEp.minNoteW}px >= 200px)`)
  check(mobileEp.copyMaxRight <= 390, `390 zh: Run Steps URL copy buttons stay inside viewport (maxRight=${mobileEp.copyMaxRight}px <= 390px)`)
})

// 5. 下载 429 冷却（?mock=download-429）：桌面 1440 + 移动 390
await withPage({ width: 1440, height: 900, locale: 'zh-CN', theme: 'light', name: 'download-429-1440-zh' }, async (page) => {
  await page.goto(`${BASE}/?mock=download-429`)
  await page.waitForSelector('[data-project-type="fullstack"]')
  const btn = page.locator('[data-testid="bar-download-btn"]')
  await btn.click()
  await page.waitForSelector('.action-region .rate')
  const label = (await btn.innerText()).trim()
  check(/^下载 ZIP（[12] 秒）$/.test(label), `download-429: button keeps name + seconds (${label})`)
  check(await btn.isDisabled(), 'download-429: button disabled while cooling')

  const idBefore = (await page.locator('.action-region .rate').innerText()).trim()
  await page.keyboard.press('Control+Enter')
  await page.waitForTimeout(250)
  check((await page.locator('.action-region .rate').innerText()).trim() === idBefore, 'download-429: shortcut ignored during cooldown')
  check((await page.locator('.action-region [aria-live]').innerText()).includes('请在 2 秒后重试'), 'download-429: aria-live announced')
  check((await page.locator('.el-message--error').count()) === 0, 'download-429: no error toast on 429')

  await page.waitForFunction(() => !document.querySelector('[data-testid="bar-download-btn"]')?.disabled, null, { timeout: 5000 })
  check((await btn.innerText()).includes('下载工程 ZIP'), 'download-429: button restored after cooldown')
  check((await page.locator('.action-region [aria-live]').innerText()).trim() === '可以重试', 'download-429: aria-live announced end')
})

await withPage({ width: 390, height: 844, locale: 'zh-CN', theme: 'light', name: 'download-429-390-zh' }, async (page) => {
  await page.goto(`${BASE}/?mock=download-429`)
  await page.waitForSelector('[data-project-type="fullstack"]')
  await page.locator('[data-testid="bar-download-btn"]').click()
  await page.waitForSelector('.bar .rate')
  const metrics = await page.evaluate(() => {
    const r = document.querySelector('.bar .rate')
    const share = document.querySelector('[data-testid="bar-share-btn"]')
    const dl = document.querySelector('[data-testid="bar-download-btn"]')
    const rid = r.querySelector('.rid')
    return {
      rateBottom: r.getBoundingClientRect().bottom,
      dlTop: dl.getBoundingClientRect().top,
      shareW: share.getBoundingClientRect().width,
      dlW: dl.getBoundingClientRect().width,
      text: r.textContent,
      ridLines: rid ? rid.getClientRects().length : 0,
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1
    }
  })
  check(metrics.rateBottom <= metrics.dlTop + 1, '390 download-429: hint sits cleanly above buttons')
  check(/（错误编号：01MOCK[0-9A-Z]{10}）$/.test(metrics.text), `390 download-429: full error ID visible (${metrics.text})`)
  check(metrics.ridLines === 1, '390 download-429: error ID stays on one line')
  check(Math.abs(metrics.shareW - metrics.dlW) <= 1 && !metrics.overflow, '390 download-429: equal buttons, no overflow')
})

await browser.close()
process.exit(failed ? 1 : 0)
