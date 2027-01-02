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
  const page = await ctx.newPage()
  const consoleErrors = []
  const pageErrors = []
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(m.text())
  })
  page.on('pageerror', (e) => pageErrors.push(e.message))

  try {
    await fn(page)
  } catch (e) {
    failed++
    console.error(`FAIL ${name}: ${e.message}`)
    mkdirSync(OUT, { recursive: true })
    await page.screenshot({ path: `${OUT}/${name}-fail.png`, fullPage: true }).catch(() => {})
  }
  check(consoleErrors.length === 0, `${name}: ${consoleErrors.length} console errors${consoleErrors.length ? ' — ' + consoleErrors.join('; ') : ''}`)
  check(pageErrors.length === 0, `${name}: ${pageErrors.length} pageerrors${pageErrors.length ? ' — ' + pageErrors.join('; ') : ''}`)
  await ctx.close()
}

// 1. 桌面 1440×900（中文 + 亮色）：瑞士印刷建筑规格单、三色品牌体系、全画布检视器、容器编排、暗黑模式
await withPage({ width: 1440, height: 900, locale: 'zh-CN', theme: 'light', name: 'desktop-1440-zh-swiss' }, async (page) => {
  await page.goto(BASE)
  await page.getByTestId('mode-expert').click()
  await page.waitForSelector('[data-testid="spec-sheet"]')
  await page.waitForSelector('[data-testid="dock-spec"]')

  const m = await page.evaluate(() => {
    const bodyBg = getComputedStyle(document.body).backgroundColor
    const header = document.querySelector('[data-testid="app-header"]')?.getBoundingClientRect()
    const dock = document.querySelector('[data-testid="action-dock"]')
    const dockBg = dock ? getComputedStyle(dock).backgroundColor : ''
    const cta = document.querySelector('[data-testid="bar-download-btn"]')
    const ctaBg = cta ? getComputedStyle(cta).backgroundColor : ''
    const ctaFont = cta ? getComputedStyle(cta).fontFamily : ''
    const sheet = document.querySelector('[data-testid="spec-sheet"]')?.getBoundingClientRect()
    const kbdCount = document.querySelectorAll('button kbd').length
    const toggleSwitchCount = document.querySelectorAll('.switch').length
    return {
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      docH: document.documentElement.scrollHeight,
      headerH: header ? Math.round(header.height) : 0,
      bodyBg,
      dockBg,
      ctaBg,
      ctaFont,
      sheetW: sheet ? Math.round(sheet.width) : 0,
      kbdCount,
      toggleSwitchCount
    }
  })

  check(!m.overflow, '1440 zh: no horizontal overflow')
  check(m.headerH === 64, `1440 zh: 64px VitePress-matched header height (${m.headerH}px)`)
  check(m.bodyBg === 'rgb(255, 255, 255)', `1440 zh: pure white #ffffff canvas (${m.bodyBg})`)
  check(m.dockBg === 'rgb(244, 243, 240)', `1440 zh: warm stone #f4f3f0 bottom dock (${m.dockBg})`)
  check(m.ctaBg === 'rgb(12, 12, 12)', `1440 zh: solid ink black #0c0c0c CTA (${m.ctaBg})`)
  check(!/arial/i.test(m.ctaFont), `1440 zh: CTA uses Swiss sans stack, not Arial (${m.ctaFont})`)
  check(m.sheetW === 1080, `1440 zh: 1080px centered architectural sheet (${m.sheetW}px)`)
  check(m.kbdCount === 0, '1440 zh: zero kbd pills inside buttons')
  check(m.toggleSwitchCount === 0, '1440 zh: zero iOS pill toggle sliders')
  check(m.docH <= 900, `1440 zh: default fullstack spec sheet fits cleanly on 1440x900 (${m.docH}px <= 900px)`)
  check((await page.locator('[data-preset-id]').count()) === 4, '1440 zh: 4 plain typographic preset links')
  check((await page.locator('[data-db-id]').count()) === 3, '1440 zh: 3 primary hairline database rows')
  check((await page.locator('[data-module-id]').count()) === 3, '1440 zh: 3 optional module hairline rows')
  check((await page.locator('[data-infra-id]').count()) === 4, '1440 zh: 4 local container hairline rows')

  // 勾选 RustFS + PowerJob -> 底部规格同步 -> 打开全画布检视器（01 源码与目录 / 02 启动步骤 / 03 CLI 与分享）
  await page.locator('[data-infra-id="minio"]').click()
  await page.locator('[data-infra-id="powerjob"]').click()
  const dockSpec = await page.locator('[data-testid="dock-spec"]').innerText()
  check(dockSpec.includes('RustFS') && dockSpec.includes('PowerJob'), `1440 zh: bottom dock reflects +RustFS +PowerJob (${dockSpec})`)

  await page.locator('[data-testid="open-inspector-btn"]').click()
  await page.waitForSelector('[data-testid="inspector-modal"]')
  await page.waitForFunction(() => document.querySelector('[data-testid="studio-code-view"]')?.textContent?.includes('rustfs/rustfs:1.1.0'))
  const composeCode = await page.locator('[data-testid="studio-code-view"]').innerText()
  check(composeCode.includes('powerjob-server'), '1440 zh: Inspector auto-shows live docker-compose.yml with RustFS & PowerJob')
  check((await page.locator('[data-testid="studio-code-view"] [data-changed="true"]').count()) > 0, '1440 zh: Inspector marks added services with left-gutter gold bars')
  check((await page.locator('[data-testid="studio-code-view"] [class*="hljs-"]').count()) > 10, '1440 zh: warm syntax highlighting rendered in Inspector')
  await page.waitForSelector('[data-key-file=".env.example"]', { timeout: 5000 })

  // 目录树排序（主目录 backend 排在 .github 点目录之前）+ 搜索框两段式 Escape（先清关键词，再关检视器）
  const treeOrder = await page.evaluate(() =>
    [...document.querySelectorAll('[data-testid="studio-file-tree"] .enode')].map((el) => el.getAttribute('data-tree-path') || '')
  )
  const backendIdx = treeOrder.indexOf('backend')
  const githubIdx = treeOrder.indexOf('.github')
  check(backendIdx !== -1 && (githubIdx === -1 || backendIdx < githubIdx), `1440 zh: file tree sorts primary dirs above dotfiles (backend=${backendIdx}, .github=${githubIdx})`)

  // Tab 02: 启动步骤 + 本地服务入口 3 列表
  await page.locator('[data-testid="tab-run-steps"]').click()
  await page.waitForSelector('[data-testid="local-endpoints-table"]')
  check((await page.locator('[data-testid="run-steps-block"] .cmd-prompt').count()) >= 2, '1440 zh: Inspector Run Steps renders unwrapped shell commands')
  check((await page.locator('[data-endpoint-id="minio"]').innerText()).includes('/rustfs/console/index.html'), '1440 zh: Run Steps shows RustFS :9001/rustfs/console/index.html console')
  check(await page.locator('[data-endpoint-id="powerjob"]').isVisible(), '1440 zh: Run Steps shows PowerJob :7700 console')
  check((await page.locator('[data-endpoint-id="mailpit"]').count()) === 0, '1440 zh: Run Steps omits unchecked Mailpit console')

  // Tab 03: CLI 与分享 + 规范主站 CLI/自托管文档入口
  await page.locator('[data-testid="insp-tab-cli"]').click()
  await page.waitForSelector('[data-testid="inspector-cli-pane"]')
  check((await page.locator('[data-testid="studio-cli-code"]').innerText()).includes('--infra minio,powerjob'), '1440 zh: Inspector CLI reflects --infra minio,powerjob')
  check(await page.locator('[data-testid="inspector-share-btn"]').isVisible(), '1440 zh: Inspector exposes share link copy')
  const startDocsLink = page.locator('[data-testid="inspector-start-docs-link"]')
  check((await startDocsLink.getAttribute('href')) === 'https://mugsun.com/start/', '1440 zh: Inspector Tab 03 links to canonical https://mugsun.com/start/')

  // 切回 Tab 01 测试搜索框两段式 Escape
  await page.locator('[data-testid="insp-tab-code"]').click()
  const treeSearch = page.locator('[data-testid="tree-search-input"]')
  await treeSearch.fill('pom')
  await page.keyboard.press('Escape')
  check((await treeSearch.inputValue()) === '', '1440 zh: first Escape clears focused Inspector search query')
  check(await page.locator('[data-testid="inspector-modal"]').isVisible(), '1440 zh: Inspector stays open after clearing search query')
  await page.keyboard.press('Escape')
  await page.waitForSelector('[data-testid="inspector-modal"]', { state: 'detached' })
  check(true, '1440 zh: second Escape closes Inspector cleanly')

  // BuiltInFooter 展开含 6 项核心能力 + 动态已勾选容器提示 + Escape 收起
  await page.locator('[data-testid="toggle-always-on"]').click()
  check((await page.locator('#always-on-detail li').count()) === 6, '1440 zh: BuiltInFooter expands 6 core built-in modules')
  check((await page.locator('[data-testid="builtin-enabled-infra"]').innerText()).includes('RustFS'), '1440 zh: BuiltInFooter lists enabled RustFS/PowerJob containers')
  await page.keyboard.press('Escape')
  await page.waitForSelector('[data-testid="always-on-detail"]', { state: 'detached' })
  check(true, '1440 zh: Escape dismisses BuiltInFooter sheet')

  // 关闭 Docker Compose 收拢本地容器栏并一键重新开启
  await page.locator('[data-testid="toggle-advanced-config"]').click()
  await page.locator('[data-delivery-id="dockerCompose"]').click()
  await page.waitForSelector('[data-testid="infra-compose-off"]')
  await page.locator('[data-testid="enable-compose-for-infra"]').click()
  await page.locator('[data-testid="toggle-advanced-config"]').click()

  // 预设切换保留自定义项目名 + 切回主推数据库自动收起其余 4 种方言
  const nameInput = page.locator('#f-name')
  await nameInput.fill('acme-shop')
  await page.locator('[data-testid="toggle-more-dbs"]').click()
  check((await page.locator('[data-db-id]').count()) === 7, '1440 zh: more DBs expands to 7 dialects')
  await page.locator('[data-db-id="opengauss"]').click()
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

  // 条件提示条 + 一键「移除埋点」
  await page.locator('[data-module-id="track"]').click()
  const trackWarn = page.locator('[data-warning-code="TRACK_UNSUPPORTED_DATABASE"]')
  await trackWarn.waitFor({ state: 'visible' })
  check(!(await trackWarn.innerText()).includes('TRACK_UNSUPPORTED_DATABASE'), '1440 zh: notice strip hides raw uppercase code')
  await page.locator('[data-testid="fix-track-db-btn"]').click()
  await trackWarn.waitFor({ state: 'detached' })

  // 附带移动端 + 鸿蒙包名 com.example.* 校验
  await page.locator('[data-testid="include-app-toggle"]').click()
  await page.waitForSelector('[data-testid="addon-app-form"]')
  await page.locator('[data-testid="toggle-app-advanced"]').click()
  const harmonyInput = page.locator('#f-app-harmonyBundleName')
  await harmonyInput.fill('com.example.bad')
  await harmonyInput.blur()
  await page.waitForSelector('#err-app-harmonyBundleName')
  await harmonyInput.fill('com.acme.erp')
  await harmonyInput.blur()

  // 勾选 RustFS 本地容器再下载，核验 Web Worker 本地秒拼 ZIP + StartDrawer 2 行堆叠控制台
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

  // 切换 starter-service：17 Starters、未选 MyBatis 弱化数据库、不误显首次建表命令、勾选 cloud 浮现 Nacos 3
  await page.locator('[data-project-type="starter-service"]').click()
  await page.waitForSelector('[data-starter-id="mybatis"]')
  check((await page.locator('[data-starter-id]').count()) === 17, '1440 zh: starter-service renders 17 starters')
  check(await page.locator('[data-testid="db-dim-note"]').isVisible(), '1440 zh: DB section gently dimmed when MyBatis unchecked')
  await page.locator('[data-testid="toggle-more-dbs"]').click()
  await page.locator('[data-db-id="opengauss"]').click()
  await page.locator('[data-testid="open-inspector-btn"]').click()
  await page.locator('[data-testid="tab-run-steps"]').click()
  await page.waitForSelector('[data-testid="run-steps-block"]')
  check((await page.locator('[data-testid="run-init-cmd"]').count()) === 0, '1440 zh: starter-service without DB starter hides manual SQL initCommand')
  await page.keyboard.press('Escape')
  await page.waitForSelector('[data-testid="inspector-modal"]', { state: 'detached' })

  await page.locator('[data-db-id="postgresql"]').click()
  await page.locator('[data-testid="starter-search-input"]').fill('mybatis')
  check((await page.locator('[data-starter-id]').count()) === 1, '1440 zh: starter search filters cleanly')
  await page.locator('[data-starter-id="mybatis"]').click()
  check(!(await page.locator('[data-testid="db-dim-note"]').isVisible()), '1440 zh: enabling MyBatis restores DB section prominence')

  await page.locator('[data-testid="starter-search-input"]').fill('cloud')
  await page.locator('[data-starter-id="cloud"]').click()
  await page.waitForSelector('[data-infra-id="nacos"]')
  await page.locator('[data-infra-id="nacos"]').click()
  await page.locator('[data-testid="open-inspector-btn"]').click()
  await page.waitForFunction(() => document.querySelector('[data-testid="studio-code-view"]')?.textContent?.includes('nacos-server:v3.0.3'))
  check(true, '1440 zh: starter-service + cloud surfaces Nacos 3 and updates live docker-compose.yml')
  await page.keyboard.press('Escape')
  await page.waitForSelector('[data-testid="inspector-modal"]', { state: 'detached' })

  // 切换 mobile-app：隐藏 Maven 坐标 + 双栏铺开合规表单 + 检视器启动步骤非 shell 中文说明不套 $
  await page.locator('[data-project-type="mobile-app"]').click()
  await page.waitForSelector('#f-app-appName')
  check((await page.locator('#f-groupId').count()) === 0, '1440 zh: mobile-app hides Maven groupId')
  check(await page.locator('#f-app-harmonyBundleName').isVisible(), '1440 zh: mobile-app displays compliance fields in right column')
  await page.locator('[data-testid="open-inspector-btn"]').click()
  await page.locator('[data-testid="tab-run-steps"]').click()
  await page.waitForSelector('[data-testid="prose-step"]')
  const proseText = await page.locator('[data-testid="prose-step"]').innerText()
  check(!proseText.startsWith('$'), `1440 zh: mobile-app HBuilderX prose renders outside $ shell box (${proseText})`)
  check((await page.locator('[data-testid="inspector-modal"] .readme-hint').count()) === 0, '1440 zh: mobile-app hides backend credentials README hint')
  await page.keyboard.press('Escape')

  // 暗色模式校验（#070707 曜石黑画布、#0E0E10 底坞、#FFFFFF 纯白实心 CTA）
  await page.locator('[data-testid="theme-toggle"]').click()
  const darkCheck = await page.evaluate(() => {
    const dock = document.querySelector('[data-testid="action-dock"]')
    const cta = document.querySelector('[data-testid="bar-download-btn"]')
    return {
      darkActive: document.documentElement.classList.contains('dark'),
      bodyBg: getComputedStyle(document.body).backgroundColor,
      dockBg: dock ? getComputedStyle(dock).backgroundColor : '',
      ctaBg: cta ? getComputedStyle(cta).backgroundColor : ''
    }
  })
  check(darkCheck.darkActive && darkCheck.bodyBg === 'rgb(7, 7, 7)', `1440 zh: obsidian dark canvas #070707 (${darkCheck.bodyBg})`)
  check(darkCheck.dockBg === 'rgb(14, 14, 16)', `1440 zh: obsidian dark dock #0e0e10 (${darkCheck.dockBg})`)
  check(darkCheck.ctaBg === 'rgb(255, 255, 255)', `1440 zh: pure white dark CTA #ffffff (${darkCheck.ctaBg})`)
})

// 2. 笔记本 1280×800（英文 + 亮色）：零横向溢出、零中文全角冒号、零截断
await withPage({ width: 1280, height: 800, locale: 'en', theme: 'light', name: 'laptop-1280x800-en' }, async (page) => {
  await page.goto(BASE)
  await page.getByTestId('mode-expert').click()
  await page.waitForSelector('[data-db-id="dameng"]')
  await page.locator('[data-testid="toggle-planned"]').click()
  await page.waitForSelector('[data-testid="planned-detail"]')
  const enCheck = await page.evaluate(() => {
    const bodyText = document.body.innerText
    const hasCjkColon = bodyText.includes('：')
    const dbTrunc = [...document.querySelectorAll('[data-db-id] .db-name')].filter((el) => el.scrollWidth > el.clientWidth + 1)
    const infraTrunc = [...document.querySelectorAll('[data-infra-id] .row-name')].filter((el) => el.scrollWidth > el.clientWidth + 1)
    const cta = document.querySelector('[data-testid="bar-download-btn"]')?.getBoundingClientRect()
    return {
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      hasCjkColon,
      dbTrunc: dbTrunc.length,
      infraTrunc: infraTrunc.length,
      ctaVisible: cta ? cta.right <= window.innerWidth && cta.bottom <= window.innerHeight + 1 : false
    }
  })
  check(!enCheck.overflow, '1280x800 en: no horizontal overflow')
  check(!enCheck.hasCjkColon, '1280x800 en: zero CJK full-width colon anywhere in EN UI')
  check(enCheck.dbTrunc === 0 && enCheck.infraTrunc === 0, '1280x800 en: zero DB or infra label truncation')
  check(enCheck.ctaVisible, '1280x800 en: primary CTA pinned cleanly inside sticky bottom dock')
  await page.keyboard.press('Escape')
  await page.waitForSelector('[data-testid="planned-detail"]', { state: 'detached' })
  check(true, '1280x800 en: Escape dismisses planned-detail cleanly')
})

// 3. 桌面 1440×900 英文 + 暗黑模式 + 分享 URL 自动展开还原（含 infraServices）
await withPage({ width: 1440, height: 900, locale: 'en', theme: 'dark', name: 'desktop-1440-en-dark-share' }, async (page) => {
  await page.goto(
    `${BASE}/?type=backend&database=opengauss&modules=gis,track&infraServices=minio,mailpit&bizPackage=com.acme.erp&includeApp=true&appSlug=acme-mob&harmonyBundleName=com.acme.mob`
  )
  await page.waitForSelector('[data-warning-code="TRACK_UNSUPPORTED_DATABASE"]')
  check(await page.evaluate(() => document.documentElement.classList.contains('dark')), '1440 en dark: dark class applied on first paint')
  check(await page.locator('[data-testid="advanced-config-panel"]').isVisible(), '1440 en dark: share URL auto-expanded advanced config')
  check((await page.locator('#f-bizPackage').inputValue()) === 'com.acme.erp', '1440 en dark: share URL restored bizPackage')
  check((await page.locator('[data-db-id]').count()) === 7, '1440 en dark: share URL auto-expanded openGauss in more databases')
  check(await page.locator('[data-infra-id="minio"]').evaluate((el) => el.classList.contains('is-checked')), '1440 en dark: share URL restored RustFS (minio)')
  check(await page.locator('[data-infra-id="mailpit"]').evaluate((el) => el.classList.contains('is-checked')), '1440 en dark: share URL restored Mailpit')
  check((await page.locator('#f-app-appSlug').inputValue()) === 'acme-mob', '1440 en dark: share URL restored appSlug')
  check(await page.locator('#f-app-harmonyBundleName').isVisible(), '1440 en dark: share URL auto-expanded mobile compliance section')
  check((await page.locator('#f-app-harmonyBundleName').inputValue()) === 'com.acme.mob', '1440 en dark: share URL restored harmonyBundleName')
})

// 4. 移动端 390×844（中文 + 亮色）：单列建筑规格单 + 精简 2 钮底坞 + 全画布移动检视器
await withPage({ width: 390, height: 844, locale: 'zh-CN', theme: 'light', name: 'mobile-390-zh-swiss' }, async (page) => {
  await page.goto(BASE)
  await page.getByTestId('mode-expert').click()
  await page.waitForSelector('[data-project-type="fullstack"]')

  const m = await page.evaluate(() => {
    const dock = document.querySelector('[data-testid="action-dock"]')?.getBoundingClientRect()
    const insp = document.querySelector('[data-testid="open-inspector-btn"]')?.getBoundingClientRect()
    const dl = document.querySelector('[data-testid="bar-download-btn"]')?.getBoundingClientRect()
    const coordItems = [...document.querySelectorAll('.coord-row .coord-item')].map((el) => el.getBoundingClientRect())
    const coordGap = coordItems.length >= 2 ? Math.round(coordItems[1].top - coordItems[0].bottom) : 0
    return {
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      dockH: dock ? Math.round(dock.height) : 999,
      inspW: insp ? insp.width : 0,
      dlW: dl ? dl.width : 0,
      sameRow: insp && dl ? Math.abs(insp.y - dl.y) <= 1 : false,
      coordGap
    }
  })
  check(!m.overflow, '390 zh: no horizontal overflow')
  check(m.coordGap >= 10, `390 zh: stacked .coord-row has >=10px gap (${m.coordGap}px)`)
  check(m.dockH <= 64, `390 zh: compact mobile bottom dock (${m.dockH}px <= 64px)`)
  check(Math.abs(m.inspW - m.dlW) <= 1 && m.sameRow && m.inspW > 150, `390 zh: balanced 2-action dock buttons (${m.inspW.toFixed(1)}px)`)

  // 勾选 RustFS 本地容器再打开检视器 -> 启动步骤：核验 390px 控制台零溢出与复制按钮在屏内
  await page.locator('[data-infra-id="minio"]').click()
  await page.locator('[data-testid="open-inspector-btn"]').click()
  await page.waitForSelector('[data-testid="inspector-modal"]')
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
  check(!mobileEp.overflow, '390 zh: Inspector Run Steps console table has 0 horizontal overflow')
  check(mobileEp.minNoteW >= 200, `390 zh: Inspector Run Steps console note spans full width (${mobileEp.minNoteW}px >= 200px)`)
  check(mobileEp.copyMaxRight <= 390, `390 zh: Inspector Run Steps copy buttons stay inside viewport (maxRight=${mobileEp.copyMaxRight}px <= 390px)`)
})

// 5. 下载 429 冷却（?mock=download-429）：桌面 1440 + 移动 390
await withPage({ width: 1440, height: 900, locale: 'zh-CN', theme: 'light', name: 'download-429-1440-zh' }, async (page) => {
  await page.goto(`${BASE}/?mock=download-429`)
  await page.getByTestId('mode-expert').click()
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
  await page.getByTestId('mode-expert').click()
  await page.waitForSelector('[data-project-type="fullstack"]')
  await page.locator('[data-testid="bar-download-btn"]').click()
  await page.waitForSelector('.action-region .rate')
  const m = await page.evaluate(() => {
    const rate = document.querySelector('.action-region .rate')
    const rid = rate?.querySelector('.rid')
    const dock = document.querySelector('[data-testid="action-dock"]')
    const insp = document.querySelector('[data-testid="open-inspector-btn"]')?.getBoundingClientRect()
    const dl = document.querySelector('[data-testid="bar-download-btn"]')?.getBoundingClientRect()
    return {
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      rateText: rate?.textContent?.trim() ?? '',
      rateAbove: rate && dock ? rate.getBoundingClientRect().bottom <= dock.getBoundingClientRect().top + 2 : false,
      ridLines: rid ? rid.getClientRects().length : 9,
      sameWidth: insp && dl ? Math.abs(insp.width - dl.width) <= 1 : false
    }
  })
  check(m.rateAbove, '390 download-429: notice strip sits cleanly above dock')
  check(/错误编号：01[0-9A-Z]+）$/.test(m.rateText), `390 download-429: full error ID visible (${m.rateText})`)
  check(m.ridLines === 1, '390 download-429: error ID stays on one line')
  check(m.sameWidth && !m.overflow, '390 download-429: equal buttons, no overflow')
})

// 6. ?lang=en 启动覆盖校验（即使 localStorage 为 zh-CN，跨子域带 ?lang=en 直达仍以英文启动）+ 1024px 导航零换行
await withPage({ width: 1024, height: 768, locale: 'zh-CN', theme: 'dark', name: 'boot-lang-override-1024' }, async (page) => {
  await page.goto(`${BASE}/?lang=en`)
  await page.getByTestId('mode-expert').click()
  await page.waitForSelector('[data-testid="spec-sheet"]')
  const nav = await page.evaluate(() => {
    const header = document.querySelector('[data-testid="app-header"]')?.getBoundingClientRect()
    const unifiedLinks = [...document.querySelectorAll('[data-testid="unified-site-nav"] [data-nav-id]')]
    const wrapped = unifiedLinks.some((el) => el.getClientRects().length > 1)
    return {
      lang: document.documentElement.lang,
      title: document.querySelector('.page-title')?.textContent?.trim() ?? '',
      headerH: header ? Math.round(header.height) : 0,
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      unifiedCount: unifiedLinks.length,
      wrapped
    }
  })
  check(nav.lang === 'en' && nav.title === 'Create a Mugsun project', `1024 ?lang=en: boot overrides zh-CN storage cleanly (${nav.lang}, "${nav.title}")`)
  check(nav.headerH === 64, `1024 ?lang=en: 64px header (${nav.headerH}px)`)
  check(!nav.overflow && !nav.wrapped, `1024 ?lang=en: zero overflow or nav wrap (unifiedCount=${nav.unifiedCount})`)
  if (process.env.EXPECT_UNIFIED_NAV === '1') {
    check(nav.unifiedCount === 5, `1024 ?lang=en: unified nav renders all 5 sibling items (${nav.unifiedCount})`)
    const guideHref = await page.locator('[data-nav-id="guide"]').getAttribute('href')
    const homeHref = await page.locator('[data-testid="brand-home-link"]').getAttribute('href')
    check(guideHref === 'https://mugsun.com/en/guide/introduction', `1024 ?lang=en: EN Guide href (${guideHref})`)
    check(homeHref === 'https://mugsun.com/en/', `1024 ?lang=en: EN logo returns same-tab to https://mugsun.com/en/ (${homeHref})`)
  }
})

await browser.close()
process.exit(failed ? 1 : 0)
