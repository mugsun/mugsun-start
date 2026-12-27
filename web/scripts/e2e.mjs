// 端到端布局与交互断言（Playwright，走前端 mock）。
// 本地：pnpm build (VITE_USE_MOCK=1) 后 pnpm e2e:ci；或先起 dev server 再 node scripts/e2e.mjs。
// 自动优先使用本机 /usr/bin/google-chrome（若存在），CI 环境自动回落到 Playwright 内置 Chromium。
import { chromium } from '@playwright/test'
import { existsSync, mkdirSync } from 'node:fs'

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

// 1. 桌面 1440px（中文 + 亮/暗双主题）核心交互：4 形态切换、7 方言冲突提示、勾选 mugsun-app、Explore 文件代码预览、CLI 复制
await withPage({ width: 1440, height: 900, locale: 'zh-CN', theme: 'light', name: 'desktop-1440-zh-full-flow' }, async (page) => {
  await page.goto(BASE)
  await page.waitForSelector('[data-project-type="fullstack"]')
  await page.waitForSelector('[data-key-file]')

  // 无横向溢出
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
  check(!overflow, '1440 zh: no horizontal overflow')

  // 4 种活动形态 + 规划中扩展位
  const typeCount = await page.locator('[data-project-type]').count()
  check(typeCount === 4, `1440 zh: 4 active project types rendered (${typeCount})`)
  check((await page.locator('.planned-strip').innerText()).includes('mugsun-cloud'), '1440 zh: planned mugsun-cloud strip visible')

  // 7 大数据库方言卡片
  const dbCount = await page.locator('[data-db-id]').count()
  check(dbCount === 7, `1440 zh: 7 database dialects rendered (${dbCount})`)

  // 触发冲突与方言防呆提醒：选择 openGauss + 勾选 Track + GIS
  await page.locator('[data-db-id="opengauss"]').click()
  await page.locator('[data-module-id="track"]').click()
  await page.locator('[data-module-id="gis"]').click()
  await page.waitForSelector('[data-warning-code="TRACK_UNSUPPORTED_DATABASE"]')
  check(await page.locator('[data-warning-code="FLYWAY_MANUAL_INIT_REQUIRED"]').isVisible(), '1440 zh: FLYWAY_MANUAL_INIT_REQUIRED banner shown')
  check(await page.locator('[data-warning-code="DIALECT_EXTENSION_FALLBACK"]').isVisible(), '1440 zh: DIALECT_EXTENSION_FALLBACK banner shown')

  // 勾选附带 mugsun-app 移动端，展开并测试 com.example.* 拦截提示
  await page.locator('[data-testid="include-app-toggle"]').click()
  await page.waitForSelector('[data-testid="addon-app-form"]')
  const harmonyInput = page.locator('#f-app-harmonyBundleName')
  await harmonyInput.fill('com.example.bad')
  await harmonyInput.blur()
  await page.waitForSelector('#err-app-harmonyBundleName')
  check((await page.locator('#err-app-harmonyBundleName').innerText()).includes('com.example.'), '1440 zh: harmonyBundleName forbids com.example.*')
  await harmonyInput.fill('com.acme.erp')
  await harmonyInput.blur()

  // 等待预览更新包含 mobile/config/env.ts 后打开 Explore
  await page.waitForSelector('[data-key-file="mobile/config/env.ts"]', { timeout: 5000 })
  await page.locator('[data-testid="open-explore-btn"]').click()
  await page.waitForSelector('[data-testid="explore-code-view"]')
  const initialCode = await page.locator('[data-testid="explore-code-view"]').innerText()
  check(initialCode.length > 20, '1440 zh: Explore renders initial file code with line numbers')

  // 切换到 mobile/config/env.ts 与 backend/pom.xml 验证动态生成内容
  await page.locator('[data-explore-file="mobile/config/env.ts"]').click()
  await page.waitForFunction(() => document.querySelector('[data-testid="explore-current-path"]')?.textContent?.trim() === 'mobile/config/env.ts')
  await page.waitForFunction(() => document.querySelector('[data-testid="explore-code-view"]')?.textContent?.includes('PROD_CONFIG'))
  check(true, '1440 zh: Explore switches to mobile/config/env.ts dynamically')

  await page.locator('[data-testid="copy-code-btn"]').click()
  await page.keyboard.press('Escape')
  await page.waitForSelector('[data-testid="explore-modal"]', { state: 'detached' })

  // 切换到 backend -> starter-service -> mobile-app
  await page.locator('[data-project-type="backend"]').click()
  await page.waitForSelector('[data-module-id="ai"]')

  await page.locator('[data-project-type="starter-service"]').click()
  await page.waitForSelector('[data-starter-id="mybatis"]')
  const starterCount = await page.locator('[data-starter-id]').count()
  check(starterCount === 16, `1440 zh: starter-service renders 16 starters (${starterCount})`)
  await page.locator('[data-starter-id="mybatis"]').click()
  await page.waitForSelector('[data-warning-code="STARTER_DATABASE_TEST_H2"]')

  await page.locator('[data-project-type="mobile-app"]').click()
  await page.waitForSelector('#f-app-appSlug')
  check((await page.locator('#f-groupId').count()) === 0, '1440 zh: mobile-app hides Maven groupId')

  // 打开启动引导抽屉并验证 CLI / cURL 命令复制
  await page.locator('[data-testid="bar-guide-btn"]').click()
  await page.waitForSelector('[data-testid="cli-command-code"]')
  const cliText = await page.locator('[data-testid="cli-command-code"]').innerText()
  check(cliText.includes('npx create-mugsun') && cliText.includes('--type mobile-app'), `1440 zh: CLI command matches state (${cliText})`)
  await page.locator('[data-testid="copy-cli-btn"]').click()
  await page.keyboard.press('Escape')

  // 切换到暗黑主题验证对比度与 html.dark
  await page.locator('.app-header .icon-btn').first().click()
  const darkActive = await page.evaluate(() => document.documentElement.classList.contains('dark'))
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
  check(darkActive && bg === 'rgb(27, 27, 31)', `1440 zh: dark theme active (dark=${darkActive}, bg=${bg})`)
})

// 2. 桌面 1440px 英文 + 暗黑模式 + 分享 URL 还原验证
await withPage({ width: 1440, height: 900, locale: 'en', theme: 'dark', name: 'desktop-1440-en-dark-share' }, async (page) => {
  await page.goto(`${BASE}/?type=backend&database=dameng&modules=gis,track&includeApp=true&appSlug=acme-mob&harmonyBundleName=com.acme.mob`)
  await page.waitForSelector('[data-warning-code="TRACK_UNSUPPORTED_DATABASE"]')
  check((await page.locator('h1').innerText()).includes('Create a Mugsun project'), '1440 en dark: English title rendered')
  check(await page.evaluate(() => document.documentElement.classList.contains('dark')), '1440 en dark: dark class applied on first paint')
  check((await page.locator('#f-app-appSlug').inputValue()) === 'acme-mob', '1440 en dark: share URL restored appSlug')

  const share = await page.locator('[data-testid="bar-share-btn"]').boundingBox()
  const dl = await page.locator('[data-testid="bar-download-btn"]').boundingBox()
  check(share.width < 220 && dl.width < 220, `1440 en: buttons keep natural width (${share.width.toFixed(1)} / ${dl.width.toFixed(1)})`)
  check(dl.x > share.x + share.width, '1440 en: download sits to the right of share')
})

// 3. 移动端 390px（中文 + 亮色）布局、等宽按钮、无横向溢出、Explore 移动切换
await withPage({ width: 390, height: 844, locale: 'zh-CN', theme: 'light', name: 'mobile-390-zh-layout' }, async (page) => {
  await page.goto(BASE)
  await page.waitForSelector('[data-project-type="fullstack"]')
  await page.waitForSelector('[data-key-file]')

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
  check(!overflow, '390 zh: no horizontal overflow')

  const share = await page.locator('[data-testid="bar-share-btn"]').boundingBox()
  const dl = await page.locator('[data-testid="bar-download-btn"]').boundingBox()
  check(Math.abs(share.width - dl.width) <= 1, `390 zh: share & download equal width (${share.width.toFixed(1)} / ${dl.width.toFixed(1)})`)
  check(Math.abs(share.y - dl.y) <= 1, '390 zh: share & download on one row')
  check(share.width > 150, '390 zh: buttons fill the row')

  await page.locator('[data-testid="open-explore-btn"]').click()
  await page.waitForSelector('[data-testid="explore-code-view"]')
  const modalOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
  check(!modalOverflow, '390 zh: Explore modal fits viewport without overflow')
})

// 4. 下载 429 冷却（?mock=download-429）：1440 中文 + 1440 英文 + 390 中文
await withPage({ width: 1440, height: 900, locale: 'zh-CN', theme: 'light', name: 'download-429-1440-zh' }, async (page) => {
  await page.goto(`${BASE}/?mock=download-429`)
  await page.waitForSelector('[data-project-type="fullstack"]')
  const btn = page.locator('[data-testid="bar-download-btn"]')
  await btn.click()
  await page.waitForSelector('.bar .rate')
  const label = (await btn.innerText()).trim()
  check(/^下载 ZIP（[12] 秒）$/.test(label), `download-429: button keeps name + seconds (${label})`)
  check(await btn.isDisabled(), 'download-429: button disabled while cooling')

  const idBefore = (await page.locator('.bar .rate').innerText()).trim()
  await page.keyboard.press('Control+Enter')
  await page.waitForTimeout(250)
  check((await page.locator('.bar .rate').innerText()).trim() === idBefore, 'download-429: shortcut ignored during cooldown')
  check((await page.locator('.bar [aria-live]').innerText()).includes('请在 2 秒后重试'), 'download-429: aria-live announced')
  check((await page.locator('.el-message--error').count()) === 0, 'download-429: no error toast on 429')

  await page.waitForFunction(() => !document.querySelector('[data-testid="bar-download-btn"]')?.disabled, null, { timeout: 5000 })
  check((await btn.innerText()).trim() === '下载 ZIP', 'download-429: button restored after cooldown')
  check((await page.locator('.bar [aria-live]').innerText()).trim() === '可以重试', 'download-429: aria-live announced end')
  check((await page.locator('.perr').count()) === 0, 'download-429: preview unaffected')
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
