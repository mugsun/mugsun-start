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

// 1. 桌面 1440px（中文 + 亮/暗双主题）核心交互：首屏紧凑度、快捷预设、渐进披露、中文命名回退、冲突一键化解、Explore 双栏、4 形态切换、CLI/cURL 抽屉
await withPage({ width: 1440, height: 900, locale: 'zh-CN', theme: 'light', name: 'desktop-1440-zh-full-flow' }, async (page) => {
  await page.goto(BASE)
  await page.waitForSelector('[data-project-type="fullstack"]')
  await page.waitForSelector('[data-key-file]')

  // 无横向溢出 + 去 AI 味布局指标（无顶栏版本胶囊、首屏见 CTA 与 3 步命令、页面总高紧凑）
  const layout = await page.evaluate(() => {
    const dl = document.querySelector('[data-testid="bar-download-btn"]')?.getBoundingClientRect()
    const steps = document.querySelector('[data-testid="run-steps-block"]')?.getBoundingClientRect()
    return {
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      totalHeight: document.documentElement.scrollHeight,
      hasVerPill: !!document.querySelector('.ver-pill'),
      hasBottomActionBar: !!document.querySelector('.bar-wrap'),
      dlBottom: dl ? dl.bottom : 9999,
      stepsBottom: steps ? steps.bottom : 9999
    }
  })
  check(!layout.overflow, '1440 zh: no horizontal overflow')
  check(!layout.hasVerPill, '1440 zh: header version pill removed')
  check(!layout.hasBottomActionBar, '1440 zh: no duplicate bottom ActionBar on desktop')
  check(layout.dlBottom <= 900 && layout.stepsBottom <= 900, `1440 zh: CTA & 3-step run block above the fold (dl=${Math.round(layout.dlBottom)}, steps=${Math.round(layout.stepsBottom)})`)
  check(layout.totalHeight <= 1450, `1440 zh: compact total page height (${layout.totalHeight}px)`)

  // 企业蓝主题 + 微质感核验（#2b5ae0 主色、#f4f6f9 画布、冷调代码区、$ 不可选中提示符、蓝标 B 版）
  const visualLight = await page.evaluate(() => {
    const bodyBg = getComputedStyle(document.body).backgroundColor
    const cta = document.querySelector('[data-testid="bar-download-btn"]')
    const ctaBg = cta ? getComputedStyle(cta).backgroundColor : ''
    const logoSrc = document.querySelector('.brand img')?.getAttribute('src') || ''
    const prompt = document.querySelector('.cmd-prompt')
    const promptSelect = prompt ? getComputedStyle(prompt).userSelect : ''
    const cmdBg = document.querySelector('.cmd-list') ? getComputedStyle(document.querySelector('.cmd-list')).backgroundColor : ''
    return { bodyBg, ctaBg, logoSrc, promptText: prompt?.textContent || '', promptSelect, cmdBg }
  })
  check(visualLight.bodyBg === 'rgb(244, 246, 249)', `1440 zh: light cool canvas #f4f6f9 (${visualLight.bodyBg})`)
  check(visualLight.ctaBg === 'rgb(43, 90, 224)', `1440 zh: Enterprise Blue CTA #2b5ae0 (${visualLight.ctaBg})`)
  check(visualLight.cmdBg === 'rgb(243, 246, 251)', `1440 zh: cool code surface #f3f6fb (${visualLight.cmdBg})`)
  check(visualLight.promptText === '$ ' && visualLight.promptSelect === 'none', `1440 zh: non-selectable $ prompt (${visualLight.promptText}/${visualLight.promptSelect})`)
  check(visualLight.logoSrc.length > 0 && !visualLight.logoSrc.includes('mugsun-icon-dark'), '1440 zh: light blue brand mark loaded')

  // 点击下载主按钮验证浏览器 Web Worker 本地秒拼真实有效 ZIP + 抽屉准确文案（「本地秒拼完成，已保存 ...」）
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 5000 }),
    page.locator('[data-testid="bar-download-btn"]').click()
  ])
  await page.waitForSelector('[data-testid="drawer-downloaded-banner"]', { timeout: 5000 })
  const dlBanner = await page.locator('[data-testid="drawer-downloaded-banner"]').innerText()
  check(
    dlBanner.includes('本地秒拼完成') && dlBanner.includes('已保存') && dlBanner.includes('.zip'),
    `1440 zh: StartDrawer banner reports instant local splice (${dlBanner})`
  )
  const dlPath = await download.path()
  const dlBytes = dlPath ? new Uint8Array(readFileSync(dlPath)) : new Uint8Array(0)
  const unzipped = dlBytes.byteLength > 22 ? unzipSync(dlBytes) : {}
  const unzippedKeys = Object.keys(unzipped)
  check(
    dlBytes[0] === 0x50 && dlBytes[1] === 0x4b && unzippedKeys.some((k) => k.endsWith('/README.md')) && unzippedKeys.some((k) => k.endsWith('/backend/pom.xml')),
    `1440 zh: Web Worker spliced valid ZIP (${download.suggestedFilename()}, ${dlBytes.byteLength} bytes, ${unzippedKeys.length} files)`
  )
  await page.keyboard.press('Escape')
  await page.waitForSelector('[data-testid="drawer-downloaded-banner"]', { state: 'hidden' })

  // 4 个快捷起步预设 + 4 种活动形态 + 规划中扩展行
  const presetCount = await page.locator('[data-preset-id]').count()
  check(presetCount === 4, `1440 zh: 4 quick presets rendered (${presetCount})`)
  const typeCount = await page.locator('[data-project-type]').count()
  check(typeCount === 4, `1440 zh: 4 active project types rendered (${typeCount})`)
  check((await page.locator('.planned-strip').innerText()).includes('mugsun-cloud'), '1440 zh: planned mugsun-cloud strip visible')

  // 默认仅露 2 个主推数据库，其余 5 个在折叠区；右侧关键文件最多 4 项
  check((await page.locator('[data-db-id]').count()) === 2, '1440 zh: 2 primary databases shown by default')
  check((await page.locator('[data-key-file]').count()) <= 4, '1440 zh: at most 4 featured key files shown in workspace panel')

  // 单输入框项目名称联动：英文自动 slugify + 纯中文优雅回退 + 切预设保留项目名
  const nameInput = page.locator('#f-name')
  await nameInput.fill('My ERP')
  check((await page.locator('.derived-main').innerText()).includes('my-erp'), '1440 zh: project name auto-slugifies to my-erp')
  await nameInput.fill('智慧仓储')
  check((await page.locator('.slug-fallback').innerText()).includes('my-erp'), '1440 zh: Chinese project name keeps valid slug with hint')
  await nameInput.fill('acme-shop')

  // 点击国产信创预设：自动切至达梦并展开更多数据库（7 项），同时保留项目名
  await page.locator('[data-preset-id="xinchuang-dm"]').click()
  check((await page.locator('[data-db-id]').count()) === 7, '1440 zh: Dameng preset auto-expands all 7 databases')
  check((await nameInput.inputValue()) === 'acme-shop', '1440 zh: preset switch preserves custom project name')

  // 折叠高级配置报错自动展开验证
  await page.locator('[data-testid="toggle-advanced-config"]').click()
  await page.locator('#f-bizPackage').fill('com.acme.class')
  await page.locator('[data-testid="toggle-advanced-config"]').click()
  check(!(await page.locator('[data-testid="advanced-config-panel"]').isVisible()), '1440 zh: advanced config collapses cleanly')
  await page.locator('[data-testid="bar-download-btn"]').click()
  await page.waitForSelector('#err-bizPackage')
  check(await page.locator('[data-testid="advanced-config-panel"]').isVisible(), '1440 zh: validation error auto-expands advanced config')
  await page.locator('#f-bizPackage').fill('')
  await page.locator('[data-testid="toggle-advanced-config"]').click()

  // 冲突提醒 + 一键化解：选 openGauss + 勾选埋点 & GIS
  await page.locator('[data-db-id="opengauss"]').click()
  await page.locator('[data-module-id="track"]').click()
  await page.locator('[data-module-id="gis"]').click()
  const trackWarn = page.locator('[data-warning-code="TRACK_UNSUPPORTED_DATABASE"]')
  await trackWarn.waitFor({ state: 'visible' })
  check(!(await trackWarn.innerText()).includes('TRACK_UNSUPPORTED_DATABASE'), '1440 zh: warning hides internal uppercase error code')
  check(await page.locator('[data-warning-code="FLYWAY_MANUAL_INIT_REQUIRED"]').isVisible(), '1440 zh: FLYWAY_MANUAL_INIT_REQUIRED notice shown')
  check(await page.locator('[data-warning-code="DIALECT_EXTENSION_FALLBACK"]').isVisible(), '1440 zh: DIALECT_EXTENSION_FALLBACK info shown')

  // 一键「先取消埋点」消除冲突
  await page.locator('[data-testid="fix-track-db-btn"]').click()
  await trackWarn.waitFor({ state: 'detached' })
  check(true, '1440 zh: one-click Remove Analytics resolves conflict')

  // 内置能力一行摘要展开验证
  check(!(await page.locator('[data-testid="always-on-detail"]').isVisible()), '1440 zh: always-on capabilities collapsed into 1-line summary')
  await page.locator('[data-testid="toggle-always-on"]').click()
  check((await page.locator('#always-on-detail li').count()) === 6, '1440 zh: always-on details expand to 6 clean items')
  await page.locator('[data-testid="toggle-always-on"]').click()

  // 勾选第 4 项附带移动端，展开合规项测试 com.example.* 拦截
  await page.locator('[data-testid="include-app-toggle"]').click()
  await page.waitForSelector('[data-testid="addon-app-form"]')
  await page.locator('[data-testid="toggle-app-advanced"]').click()
  const harmonyInput = page.locator('#f-app-harmonyBundleName')
  await harmonyInput.fill('com.example.bad')
  await harmonyInput.blur()
  await page.waitForSelector('#err-app-harmonyBundleName')
  check((await page.locator('#err-app-harmonyBundleName').innerText()).includes('com.example.'), '1440 zh: harmonyBundleName forbids com.example.*')
  await harmonyInput.fill('com.acme.erp')
  await harmonyInput.blur()

  // 等待右侧工作台更新包含 mobile/config/env.ts 后直开 Explore 双栏弹窗
  await page.waitForSelector('[data-key-file="mobile/config/env.ts"]', { timeout: 5000 })
  await page.locator('[data-testid="open-explore-btn"]').click()
  await page.waitForSelector('[data-testid="explore-code-view"]')
  const initialCode = await page.locator('[data-testid="explore-code-view"]').innerText()
  check(initialCode.length > 20, '1440 zh: Explore renders initial file code with line numbers')

  // 验证树节点含完整路径 title 悬浮且顶部快捷文件芯片无重名碰撞
  const exploreHealth = await page.evaluate(() => {
    const chips = [...document.querySelectorAll('[data-explore-file]')].map((el) => el.textContent?.trim() || '')
    const nodes = [...document.querySelectorAll('.enode')]
    return {
      chipCount: chips.length,
      uniqueChips: new Set(chips).size,
      nodesHaveTitle: nodes.length > 0 && nodes.every((n) => !!n.getAttribute('title'))
    }
  })
  check(exploreHealth.chipCount === exploreHealth.uniqueChips, `1440 zh: Explore quick chips unique (${exploreHealth.uniqueChips}/${exploreHealth.chipCount})`)
  check(exploreHealth.nodesHaveTitle, '1440 zh: Explore tree nodes expose full path title tooltips')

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
  await page.waitForSelector('#f-app-appName')
  check((await page.locator('#f-groupId').count()) === 0, '1440 zh: mobile-app hides Maven groupId')

  // 打开启动引导抽屉并验证 CLI / cURL 双 Tab 命令复制
  await page.locator('[data-testid="bar-guide-btn"]').click()
  await page.waitForSelector('[data-testid="cli-command-code"]')
  const cliText = await page.locator('[data-testid="cli-command-code"]').innerText()
  check(cliText.includes('npx create-mugsun') && cliText.includes('--type mobile-app'), `1440 zh: CLI command matches state (${cliText})`)
  await page.locator('[data-testid="copy-cli-btn"]').click()
  await page.locator('[data-testid="drawer-tab-curl"]').click()
  const curlText = await page.locator('[data-testid="curl-command-code"]').innerText()
  check(curlText.includes('curl -fSL') && curlText.includes('type=mobile-app'), '1440 zh: cURL tab command matches state')
  await page.keyboard.press('Escape')

  // 切换到暗黑主题验证对比度、企业蓝暗色画布 #0b0d12 与 html.dark
  await page.locator('.app-header .icon-btn').first().click()
  const darkCheck = await page.evaluate(() => {
    const darkActive = document.documentElement.classList.contains('dark')
    const bg = getComputedStyle(document.body).backgroundColor
    const cta = document.querySelector('[data-testid="bar-download-btn"]')
    const ctaBg = cta ? getComputedStyle(cta).backgroundColor : ''
    const cmdBg = document.querySelector('.cmd-list') ? getComputedStyle(document.querySelector('.cmd-list')).backgroundColor : ''
    return { darkActive, bg, ctaBg, cmdBg }
  })
  check(darkCheck.darkActive && darkCheck.bg === 'rgb(11, 13, 18)', `1440 zh: dark theme active #0b0d12 (dark=${darkCheck.darkActive}, bg=${darkCheck.bg})`)
  check(darkCheck.ctaBg === 'rgb(56, 100, 223)', `1440 zh: dark Enterprise Blue CTA #3864df (${darkCheck.ctaBg})`)
  check(darkCheck.cmdBg === 'rgb(14, 17, 24)', `1440 zh: dark cool code surface #0e1118 (${darkCheck.cmdBg})`)
})

// 2. 桌面 1440px 英文 + 暗黑模式 + 分享 URL 自动展开还原验证
await withPage({ width: 1440, height: 900, locale: 'en', theme: 'dark', name: 'desktop-1440-en-dark-share' }, async (page) => {
  await page.goto(`${BASE}/?type=backend&database=dameng&modules=gis,track&bizPackage=com.acme.erp&includeApp=true&appSlug=acme-mob&harmonyBundleName=com.acme.mob`)
  await page.waitForSelector('[data-warning-code="TRACK_UNSUPPORTED_DATABASE"]')
  check((await page.locator('h1').innerText()).includes('Create your Mugsun project'), '1440 en dark: English title rendered')
  check(await page.evaluate(() => document.documentElement.classList.contains('dark')), '1440 en dark: dark class applied on first paint')
  check(await page.locator('[data-testid="advanced-config-panel"]').isVisible(), '1440 en dark: share URL auto-expanded advanced config')
  check((await page.locator('#f-bizPackage').inputValue()) === 'com.acme.erp', '1440 en dark: share URL restored bizPackage')
  check((await page.locator('[data-db-id]').count()) === 7, '1440 en dark: share URL auto-expanded Dameng in more databases')
  check((await page.locator('#f-app-appSlug').inputValue()) === 'acme-mob', '1440 en dark: share URL restored appSlug')
  check(await page.locator('#f-app-harmonyBundleName').isVisible(), '1440 en dark: share URL auto-expanded mobile compliance section')
  check((await page.locator('#f-app-harmonyBundleName').inputValue()) === 'com.acme.mob', '1440 en dark: share URL restored harmonyBundleName')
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

// 4. 下载 429 冷却（?mock=download-429）：1440 中文（右栏工作台）+ 390 中文（吸底操作条）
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
  check((await btn.innerText()).includes('下载项目压缩包'), 'download-429: button restored after cooldown')
  check((await page.locator('.action-region [aria-live]').innerText()).trim() === '可以重试', 'download-429: aria-live announced end')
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
