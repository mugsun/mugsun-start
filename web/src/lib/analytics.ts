/**
 * 100% 可选、环境变量驱动、隐私安全的站内分析层（51.LA V6 + Microsoft Clarity）。
 *
 * 隐私与安全红线：
 * - 默认零遥测：所有环境变量为空时（本地开发、CI、自托管 docker run）不注入任何脚本、不产生任何网络请求。
 * - 严格 ID 白名单校验（/^[A-Za-z0-9_-]{4,64}$/），拒绝非法字符注入。
 * - 仅上报枚举 ID（形态、方言、模块、容器、预设、已知模板文件名），绝不上报项目名/坐标/包名/主体/备案/邮箱/AppID 等私有输入。
 * - 所有第三方调用包裹 try/catch，被广告拦截器屏蔽或离线时零控制台报错。
 */

export interface AnalyticsConfig {
  la51Id?: string
  la51Ck?: string
  clarityId?: string
}

export type AnalyticsEventMap = {
  preset_select: {
    preset: string
  }
  download_zip: {
    type: string
    database: string
    modules: string
    infra: string
    includeApp: string
    method: string
  }
  copy_cli: {
    type: string
    database: string
    modules: string
    infra: string
    includeApp: string
  }
  inspect_open: {
    type: string
    database: string
  }
  inspect_tab: {
    tab: string
    file: string
  }
  share_config: {
    type: string
    database: string
    infra: string
  }
}

export type AnalyticsEventName = keyof AnalyticsEventMap

export interface AnalyticsTags {
  site?: string
  lang?: string
  theme?: string
  project_type?: string
  database?: string
}

interface La51Global {
  init?: (opts: { id: string; ck: string; autoTrack: boolean; hashMode: boolean }) => void
  track?: (name: string, props?: Record<string, string>) => void
}

type ClarityFn = ((...args: unknown[]) => void) & { q?: unknown[][] }

interface AnalyticsWindow extends Window {
  LA?: La51Global
  clarity?: ClarityFn
}

const SAFE_ID_RE = /^[A-Za-z0-9_-]{4,64}$/
const SAFE_ENUM_RE = /^[A-Za-z0-9._-]{1,48}$/
const LA51_SCRIPT_ID = 'LA_COLLECT'
const CLARITY_SCRIPT_ID = 'MS_CLARITY'
const LA51_SDK_URL = 'https://sdk.51.la/js-sdk-pro.min.js'
const MAX_PENDING_EVENTS = 32

const ALLOWED_PROP_KEYS: Readonly<Record<AnalyticsEventName, ReadonlySet<string>>> = {
  preset_select: new Set(['preset']),
  download_zip: new Set(['type', 'database', 'modules', 'infra', 'includeApp', 'method']),
  copy_cli: new Set(['type', 'database', 'modules', 'infra', 'includeApp']),
  inspect_open: new Set(['type', 'database']),
  inspect_tab: new Set(['tab', 'file']),
  share_config: new Set(['type', 'database', 'infra'])
}

const ALLOWED_TAG_KEYS: ReadonlySet<string> = new Set(['site', 'lang', 'theme', 'project_type', 'database'])

/** 仅放行框架固有模板相对路径或安全模板文件名，绝不泄漏用户自定义模块/Java 类名 */
const KNOWN_TEMPLATE_FILES: ReadonlySet<string> = new Set([
  'README.md',
  'pom.xml',
  'backend/pom.xml',
  'frontend/package.json',
  'package.json',
  'docker-compose.yml',
  'docker-compose.observability.yml',
  '.env.example',
  'scripts/init-env.sh',
  'init-env.sh',
  'Dockerfile',
  '.github/workflows/ci.yml',
  'ci.yml',
  'mugsun-dialect.yml',
  'application.yml',
  'application-dev.yml',
  'application-prod.yml',
  'application-test.yml',
  'V1__baseline.sql',
  'prometheus.yml',
  'vite.config.ts',
  'mobile/config/env.ts',
  'mobile/config/compliance.ts',
  'config/env.ts',
  'config/compliance.ts',
  'env.ts',
  'compliance.ts',
  'harmony-configs/AppScope/app.json5',
  'app.json5',
  'manifest.json',
  'pages.json'
])

let la51Enabled = false
let la51Ready = false
let clarityEnabled = false
const pendingLa51Events: Array<{ name: AnalyticsEventName; props: Record<string, string> }> = []

export function sanitizeAnalyticsId(raw?: string | null): string | null {
  if (!raw) return null
  const trimmed = raw.trim()
  return SAFE_ID_RE.test(trimmed) ? trimmed : null
}

/** 将枚举数组安全拼接为逗号分隔串，空数组返回 'none' */
export function joinEnumIds(ids?: readonly string[] | null): string {
  if (!ids || ids.length === 0) return 'none'
  const clean = ids.map((s) => s.trim()).filter((s) => SAFE_ENUM_RE.test(s))
  return clean.length > 0 ? clean.join(',') : 'none'
}

/** 将预览文件路径脱敏为固有模板键名，防止包含用户 artifactId/bizPackage 的自定义文件名外泄 */
export function sanitizeTemplateFileKey(path?: string | null): string {
  if (!path) return 'none'
  const normalized = path.trim().replace(/^\/+/, '')
  if (!normalized) return 'none'
  if (KNOWN_TEMPLATE_FILES.has(normalized)) return normalized
  const base = normalized.split('/').pop() ?? ''
  if (KNOWN_TEMPLATE_FILES.has(base)) return base
  const dotIdx = base.lastIndexOf('.')
  if (dotIdx > 0 && dotIdx < base.length - 1) {
    const ext = base.slice(dotIdx + 1).toLowerCase()
    if (/^[a-z0-9]{1,10}$/.test(ext)) return `*.${ext}`
  }
  return 'other'
}

function sanitizeEventProps(name: AnalyticsEventName, props: Record<string, unknown>): Record<string, string> {
  const allowed = ALLOWED_PROP_KEYS[name]
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(props)) {
    if (!allowed.has(k)) continue
    if (typeof v === 'boolean') {
      out[k] = v ? 'true' : 'false'
    } else if (typeof v === 'string') {
      const trimmed = v.trim()
      if (trimmed) out[k] = trimmed.slice(0, 128)
    }
  }
  return out
}

function getAnalyticsWindow(): AnalyticsWindow | null {
  return typeof window !== 'undefined' ? (window as AnalyticsWindow) : null
}

function flushLa51Queue(): void {
  const win = getAnalyticsWindow()
  if (!la51Ready || !win?.LA?.track) return
  while (pendingLa51Events.length > 0) {
    const item = pendingLa51Events.shift()
    if (!item) break
    try {
      win.LA.track(item.name, item.props)
    } catch {
      /* ignore ad-block / SDK errors */
    }
  }
}

export function initAnalytics(override?: AnalyticsConfig): { la51: boolean; clarity: boolean } {
  const win = getAnalyticsWindow()
  if (!win || typeof document === 'undefined') return { la51: false, clarity: false }

  const rawLa51Id = override !== undefined ? override.la51Id : import.meta.env.VITE_LA51_ID
  const rawLa51Ck = override !== undefined ? override.la51Ck : import.meta.env.VITE_LA51_CK
  const rawClarityId = override !== undefined ? override.clarityId : import.meta.env.VITE_CLARITY_ID

  const la51Id = sanitizeAnalyticsId(rawLa51Id)
  const rawCkTrimmed = (rawLa51Ck ?? '').trim()
  const la51Ck = la51Id ? (rawCkTrimmed ? sanitizeAnalyticsId(rawCkTrimmed) : la51Id) : null
  const clarityId = sanitizeAnalyticsId(rawClarityId)

  let loadedLa51 = false
  let loadedClarity = false

  if (la51Id && la51Ck) {
    la51Enabled = true
    loadedLa51 = true
    const onSdkReady = () => {
      if (la51Ready) return
      try {
        if (typeof win.LA?.init === 'function') {
          win.LA.init({ id: la51Id, ck: la51Ck, autoTrack: true, hashMode: false })
          la51Ready = true
          flushLa51Queue()
        }
      } catch {
        /* ignore SDK init errors */
      }
    }

    if (!document.getElementById(LA51_SCRIPT_ID)) {
      const script = document.createElement('script')
      script.id = LA51_SCRIPT_ID
      script.charset = 'UTF-8'
      script.async = true
      script.src = LA51_SDK_URL
      script.onload = onSdkReady
      script.onerror = () => {
        /* silently ignore when blocked or offline */
      }
      document.head.append(script)
    } else if (typeof win.LA?.init === 'function') {
      onSdkReady()
    }
  }

  if (clarityId) {
    clarityEnabled = true
    loadedClarity = true
    try {
      if (typeof win.clarity !== 'function') {
        const stub: ClarityFn = (...args: unknown[]) => {
          ;(stub.q = stub.q || []).push(args)
        }
        stub.q = []
        win.clarity = stub
      }
    } catch {
      /* ignore readonly global */
    }

    if (!document.getElementById(CLARITY_SCRIPT_ID)) {
      const script = document.createElement('script')
      script.id = CLARITY_SCRIPT_ID
      script.async = true
      script.src = `https://www.clarity.ms/tag/${clarityId}`
      script.onerror = () => {
        /* silently ignore when blocked or offline */
      }
      document.head.append(script)
    }

    setAnalyticsTags({ site: 'mugsun-start' })
  }

  return { la51: loadedLa51, clarity: loadedClarity }
}

export function setAnalyticsTags(tags: AnalyticsTags): void {
  if (!clarityEnabled) return
  const win = getAnalyticsWindow()
  if (!win || typeof win.clarity !== 'function') return
  for (const [key, val] of Object.entries(tags)) {
    if (!ALLOWED_TAG_KEYS.has(key) || typeof val !== 'string') continue
    const clean = val.trim()
    if (!clean) continue
    try {
      win.clarity('set', key, clean.slice(0, 64))
    } catch {
      /* ignore ad-block / Clarity errors */
    }
  }
}

export function trackEvent<K extends AnalyticsEventName>(name: K, props: AnalyticsEventMap[K]): void {
  if (!la51Enabled && !clarityEnabled) return
  const cleanProps = sanitizeEventProps(name, props as unknown as Record<string, unknown>)
  const win = getAnalyticsWindow()
  if (!win) return

  if (la51Enabled) {
    if (la51Ready && typeof win.LA?.track === 'function') {
      try {
        win.LA.track(name, cleanProps)
      } catch {
        /* ignore SDK errors */
      }
    } else if (pendingLa51Events.length < MAX_PENDING_EVENTS) {
      pendingLa51Events.push({ name, props: cleanProps })
    }
  }

  if (clarityEnabled && typeof win.clarity === 'function') {
    try {
      win.clarity('event', name)
    } catch {
      /* ignore Clarity errors */
    }
  }
}

/** 仅用于单元测试重置模块级状态 */
export function __resetAnalyticsForTest(): void {
  la51Enabled = false
  la51Ready = false
  clarityEnabled = false
  pendingLa51Events.length = 0
  if (typeof document !== 'undefined') {
    document.getElementById(LA51_SCRIPT_ID)?.remove()
    document.getElementById(CLARITY_SCRIPT_ID)?.remove()
  }
  const win = getAnalyticsWindow()
  if (win) {
    delete win.LA
    delete win.clarity
  }
}
