import { reactive, ref, computed, watch } from 'vue'
import { api, apiBase, isAbort, ApiError } from '@/api'
import type {
  AppOptionsRequest,
  DeliveryOptionsRequest,
  FieldsMeta,
  GenerateRequest,
  Metadata,
  OverlayResponse,
  PrepareGenerateResult,
  PreviewFileResult,
  PreviewNextSteps,
  PreviewResult,
  PreviewWarning,
  ProjectTypeMeta
} from '@/api'
import { derivePackage, normalizeAppSlug, trimInput } from './validate'
import { fromQuery } from './share'
import { loc } from './l10n'
import { fieldErrorKey, formDetails, type FormFieldKey } from './fieldErrors'
import { safeServerMessage } from './messageGuard'
import { i18n } from '@/i18n'
import { createCooldown, COOLDOWN_DEFAULT_S } from './cooldown'
import { computeInstantWarnings, mergeWarnings } from './warnings'
import { buildCliCommand, buildCurlCommand, buildNextSteps } from './commands'
import { slugifyIdentifier } from './slugify'
import { canonicalizeDocsUrl } from './siteCookie'

const locale = () => String(i18n.global.locale.value)

export const metadata = ref<Metadata | null>(null)
export const metaState = ref<'loading' | 'ready' | 'error'>('loading')

export const fields = computed<FieldsMeta>(() => metadata.value?.fields ?? {})

export interface WizardFormState {
  projectType: string
  groupId: string
  artifactId: string
  name: string
  description: string
  packageName: string
  bizPackage: string
  version: string
  baseDir: string
  database: string
  modules: string[]
  starters: string[]
  infraServices: string[]
  includeApp: boolean
  appOptions: AppOptionsRequest
  deliveryOptions: DeliveryOptionsRequest
}

function emptyAppOptions(): AppOptionsRequest {
  return {
    appName: '',
    appSlug: '',
    adapter: '',
    apiBaseUrl: '',
    wxAppId: '',
    harmonyBundleName: '',
    dcloudAppId: '',
    companyName: '',
    icpNumber: '',
    contactEmail: '',
    cleanDemo: false
  }
}

function emptyDeliveryOptions(): DeliveryOptionsRequest {
  return {
    dockerCompose: true,
    dockerfile: true,
    githubCi: true
  }
}

export const form = reactive<WizardFormState>({
  projectType: '',
  groupId: '',
  artifactId: '',
  name: '',
  description: '',
  packageName: '',
  bizPackage: '',
  version: '',
  baseDir: '',
  database: '',
  modules: [],
  starters: [],
  infraServices: [],
  includeApp: false,
  appOptions: emptyAppOptions(),
  deliveryOptions: emptyDeliveryOptions()
})

/** 手动改过之后不再自动联动 */
export const manual = reactive({
  artifactId: false,
  name: false,
  baseDir: false,
  packageName: false,
  description: false,
  appSlug: false
})

/** 当用户输入纯中文等无法提取英文 slug 的项目名时，记录已回退沿用现有合法 artifactId */
export const nameSlugFallback = ref(false)

/** 渐进披露折叠区状态（URL 还原、校验报错或服务端报错时自动展开） */
export const uiState = reactive({
  advancedConfig: false,
  mobileAdvanced: false,
  addonAdvanced: false
})

/** 服务端 INVALID_PARAMETER 的 details，按表单键（含 appOptions.*）显示在字段下方 */
export const serverErrors = reactive<Partial<Record<FormFieldKey, string>>>({})

/* ---------- 元数据派生视图（零硬编码类型/模块/方言白名单） ---------- */
export const activeProjectTypes = computed<ProjectTypeMeta[]>(() =>
  (metadata.value?.projectTypes ?? []).filter((t) => !t.comingSoon && t.status === 'active')
)
export const plannedProjectTypes = computed<ProjectTypeMeta[]>(() =>
  (metadata.value?.projectTypes ?? []).filter((t) => t.comingSoon || t.status === 'planned')
)
export const futureExtensions = computed(() => metadata.value?.futureExtensions ?? {})
export const currentTypeMeta = computed<ProjectTypeMeta | null>(
  () => metadata.value?.projectTypes.find((t) => t.id === form.projectType) ?? activeProjectTypes.value[0] ?? null
)
export const isMobileOnly = computed(() => {
  const t = currentTypeMeta.value
  return Boolean(t && !t.supportsDatabase && !t.supportsModules && !t.supportsStarters && t.supportsAppOptions)
})
export const showAppOptions = computed(() => {
  const t = currentTypeMeta.value
  if (!t || !t.supportsAppOptions) return false
  return t.supportsAppAddon ? form.includeApp : true
})
export const alwaysOnModules = computed(() => metadata.value?.alwaysOnModules ?? [])
export const optionalModules = computed(() =>
  (metadata.value?.modules ?? []).map((m) => (m.docsUrl ? { ...m, docsUrl: canonicalizeDocsUrl(m.docsUrl) } : m))
)
export const databases = computed(() => metadata.value?.databases ?? [])
export const currentDatabaseMeta = computed(
  () => metadata.value?.databases.find((d) => d.id === form.database) ?? metadata.value?.databases.find((d) => d.default) ?? null
)
export const starterCategories = computed(() => metadata.value?.starterCategories ?? [])
export const starters = computed(() => metadata.value?.starters ?? [])
export const appOptionFields = computed(() => metadata.value?.appOptions.fields ?? [])
export const deliveryOptionsMeta = computed(() => metadata.value?.deliveryOptions ?? [])
export const infraServicesMeta = computed(() => metadata.value?.infraServices ?? [])
export const applicableInfraServices = computed(() => {
  const t = currentTypeMeta.value
  if (!t || !t.supportsInfraServices) return []
  return infraServicesMeta.value.filter(
    (s) =>
      s.projectTypes.includes(t.id) &&
      s.requiresStarters.every((req) => form.starters.includes(req))
  )
})
/** 经过当前形态、已选 Starter 与 dockerCompose 开关严格过滤后的有效本地容器服务列表 */
export const effectiveInfraServices = computed<string[]>(() => {
  if (!currentTypeMeta.value?.supportsInfraServices || !form.deliveryOptions.dockerCompose) return []
  const allowed = new Set(applicableInfraServices.value.map((s) => s.id))
  const picked = new Set(form.infraServices.filter((id) => allowed.has(id)))
  return applicableInfraServices.value.map((s) => s.id).filter((id) => picked.has(id))
})
export const docsLinks = computed(() => {
  const raw = metadata.value?.docs
  if (!raw) {
    return {
      home: 'https://mugsun.com/',
      gettingStarted: 'https://mugsun.com/guide/getting-started',
      start: 'https://mugsun.com/start/'
    }
  }
  return {
    home: canonicalizeDocsUrl(raw.home),
    gettingStarted: canonicalizeDocsUrl(raw.gettingStarted),
    start: raw.start ? canonicalizeDocsUrl(raw.start) : 'https://mugsun.com/start/',
    boot: raw.boot ? canonicalizeDocsUrl(raw.boot) : undefined,
    core: raw.core ? canonicalizeDocsUrl(raw.core) : undefined,
    pc: raw.pc ? canonicalizeDocsUrl(raw.pc) : undefined,
    track: raw.track ? canonicalizeDocsUrl(raw.track) : undefined
  }
})

/** 判断高级配置中是否有非默认自定义项（用于摘要微标与 URL 还原自动展开） */
export const hasCustomAdvancedConfig = computed(() => {
  const d = metadata.value?.defaults
  if (!d) return false
  const autoPkg = derivePackage(form.groupId, form.artifactId)
  return (
    form.groupId !== d.groupId ||
    manual.artifactId ||
    (form.baseDir !== '' && form.baseDir !== form.artifactId) ||
    (!isMobileOnly.value && form.packageName.trim() !== '' && form.packageName.trim() !== autoPkg) ||
    form.bizPackage.trim() !== '' ||
    (form.version.trim() !== '' && form.version.trim() !== d.version) ||
    manual.description ||
    !form.deliveryOptions.dockerCompose ||
    !form.deliveryOptions.dockerfile ||
    !form.deliveryOptions.githubCi
  )
})

/** 检查当前所选形态依赖的上游源码是否就绪 */
export const missingSources = computed<string[]>(() => {
  const ready = metadata.value?.sourcesReady
  const t = currentTypeMeta.value
  if (!ready || !t) return []
  const req = [...t.sourcesRequired]
  if (t.supportsAppAddon && form.includeApp && !req.includes('app')) req.push('app')
  return req.filter((s) => ready[s] === false)
})

/* ---------- 表单联动 ---------- */
watch(
  () => [form.groupId, form.artifactId] as const,
  ([g, a]) => {
    if (!manual.packageName) form.packageName = derivePackage(g, a)
    if (!isMobileOnly.value) {
      if (!manual.name) form.name = a
      if (!manual.baseDir) form.baseDir = a
    }
  }
)

watch(
  () => form.appOptions.appSlug,
  (slug) => {
    if (isMobileOnly.value && !manual.baseDir) form.baseDir = normalizeAppSlug(slug)
  }
)

watch(isMobileOnly, (mobile) => {
  if (!manual.baseDir) form.baseDir = mobile ? normalizeAppSlug(form.appOptions.appSlug) : form.artifactId
})

watch(
  () => i18n.global.locale.value,
  () => {
    if (!manual.description && metadata.value) {
      form.description = loc(metadata.value.defaults.description, locale())
    }
  }
)

// 编辑字段时清掉该字段的服务端错误
const topClearKeys: Array<keyof Pick<WizardFormState, 'groupId' | 'artifactId' | 'name' | 'baseDir' | 'packageName' | 'bizPackage' | 'version' | 'description'>> = [
  'groupId',
  'artifactId',
  'name',
  'baseDir',
  'packageName',
  'bizPackage',
  'version',
  'description'
]
for (const k of topClearKeys) {
  watch(() => form[k], () => {
    delete serverErrors[k]
  })
}
const appClearKeys: Array<keyof AppOptionsRequest> = [
  'appName',
  'appSlug',
  'adapter',
  'apiBaseUrl',
  'wxAppId',
  'harmonyBundleName',
  'dcloudAppId',
  'companyName',
  'icpNumber',
  'contactEmail'
]
for (const k of appClearKeys) {
  watch(
    () => form.appOptions[k],
    () => {
      delete serverErrors[`appOptions.${k}` as FormFieldKey]
    }
  )
}

/**
 * 新手友好的「项目名称」主输入框联动：
 * - 英文/数字/连字符/空格/下划线自动 slugify 写入 artifactId（连带同步 baseDir & packageName）；
 * - 纯中文等无法提取英文标识的输入保持现有合法 artifactId 并打开柔和提示。
 */
export function onProjectNameInput(val: string) {
  form.name = val
  manual.name = true
  if (manual.artifactId) {
    nameSlugFallback.value = false
    return
  }
  const slug = slugifyIdentifier(val, 1, fields.value.artifactId?.maxLength ?? 50)
  if (slug) {
    form.artifactId = slug
    nameSlugFallback.value = false
  } else {
    nameSlugFallback.value = val.trim().length > 0
  }
}

export function onArtifactIdInput() {
  manual.artifactId = true
  nameSlugFallback.value = false
}

export function restoreArtifactId() {
  manual.artifactId = false
  const slug = slugifyIdentifier(form.name, 1, fields.value.artifactId?.maxLength ?? 50)
  if (slug) {
    form.artifactId = slug
    nameSlugFallback.value = false
  } else if (metadata.value) {
    form.artifactId = metadata.value.defaults.artifactId
    nameSlugFallback.value = form.name.trim().length > 0
  }
}

/** 移动端应用名称自动推导 appSlug（未手动修改 appSlug 时） */
export function onAppNameInput(val: string) {
  form.appOptions.appName = val
  if (manual.appSlug) return
  const slug = slugifyIdentifier(val, 2, 50)
  if (slug) form.appOptions.appSlug = slug
}

export function restoreAppSlug() {
  manual.appSlug = false
  const slug = slugifyIdentifier(form.appOptions.appName, 2, 50)
  if (slug) form.appOptions.appSlug = slug
  else if (metadata.value) form.appOptions.appSlug = metadata.value.defaults.appOptions.appSlug
}

export function restorePackage() {
  manual.packageName = false
  form.packageName = derivePackage(form.groupId, form.artifactId)
}

export function restoreBaseDir() {
  manual.baseDir = false
  form.baseDir = isMobileOnly.value ? normalizeAppSlug(form.appOptions.appSlug) : form.artifactId
}

export function restoreName() {
  manual.name = false
  nameSlugFallback.value = false
  form.name = form.artifactId
}

export function removeModule(id: string) {
  form.modules = form.modules.filter((m) => m !== id)
}

export function resetDefaultStarters() {
  if (!metadata.value) return
  form.starters = [...metadata.value.defaults.starters]
}

export function clearStarters() {
  form.starters = []
}

/* ---------- 分享链接参数：等 metadata 加载完成后用真实元数据进行校验与回填 ---------- */
let pendingSearch = ''
export function applyQuery(search: string) {
  pendingSearch = search
  if (metadata.value) applyParsedShare(metadata.value, search)
}

function applyParsedShare(m: Metadata, search: string) {
  const q = fromQuery(search, m)
  if (Object.keys(q).length === 0) return
  const d = m.defaults
  if (q.projectType) form.projectType = q.projectType
  if (q.groupId !== undefined) form.groupId = q.groupId
  if (q.artifactId !== undefined) form.artifactId = q.artifactId
  if (q.name !== undefined) {
    form.name = q.name
    manual.name = q.name !== form.artifactId
    const slug = slugifyIdentifier(q.name, 1, m.fields.artifactId?.maxLength ?? 50)
    if (q.artifactId !== undefined && slug !== q.artifactId) {
      manual.artifactId = slug !== null
      nameSlugFallback.value = slug === null && q.name.trim().length > 0
    }
  }
  if (q.baseDir !== undefined) {
    form.baseDir = q.baseDir
    const autoDir = form.projectType === 'mobile-app' ? normalizeAppSlug(q.appOptions?.appSlug ?? form.appOptions.appSlug) : form.artifactId
    manual.baseDir = q.baseDir !== autoDir
  }
  if (q.packageName !== undefined) {
    form.packageName = q.packageName
    manual.packageName = q.packageName !== derivePackage(form.groupId, form.artifactId)
  }
  if (q.bizPackage !== undefined) form.bizPackage = q.bizPackage
  if (q.version !== undefined) form.version = q.version
  if (q.description !== undefined) {
    form.description = q.description
    manual.description = true
  }
  if (q.database !== undefined) form.database = q.database
  if (q.modules !== undefined) form.modules = [...q.modules]
  if (q.starters !== undefined) form.starters = [...q.starters]
  if (q.infraServices !== undefined) form.infraServices = [...q.infraServices]
  if (q.includeApp !== undefined) form.includeApp = q.includeApp
  if (q.appOptions) {
    Object.assign(form.appOptions, q.appOptions)
    if (q.appOptions.appSlug !== undefined && q.appOptions.appSlug !== d.appOptions.appSlug) {
      manual.appSlug = true
    }
  }
  if (q.deliveryOptions) Object.assign(form.deliveryOptions, q.deliveryOptions)

  // 若分享链接带入折叠区内的非默认参数，自动展开对应面板以便用户一眼核对
  const hasNonDefaultAdvanced =
    (q.groupId !== undefined && q.groupId !== d.groupId) ||
    Boolean(q.bizPackage) ||
    (q.version !== undefined && q.version !== d.version) ||
    manual.baseDir ||
    manual.packageName ||
    manual.description ||
    q.deliveryOptions?.dockerCompose === false ||
    q.deliveryOptions?.dockerfile === false ||
    q.deliveryOptions?.githubCi === false
  if (hasNonDefaultAdvanced && form.projectType !== 'mobile-app') {
    uiState.advancedConfig = true
  }

  const hasAppAdvanced = Boolean(
    q.appOptions &&
      (q.appOptions.wxAppId ||
        q.appOptions.harmonyBundleName ||
        q.appOptions.dcloudAppId ||
        q.appOptions.companyName ||
        q.appOptions.icpNumber ||
        q.appOptions.contactEmail ||
        q.appOptions.cleanDemo)
  )
  const hasMobileIdentityOverride = Boolean(
    (q.appOptions?.appSlug && q.appOptions.appSlug !== d.appOptions.appSlug) || manual.baseDir || manual.description
  )
  if (form.projectType === 'mobile-app' && (hasAppAdvanced || hasMobileIdentityOverride)) {
    uiState.mobileAdvanced = true
  }
  if (form.projectType !== 'mobile-app' && form.includeApp && (hasAppAdvanced || (q.appOptions?.adapter && q.appOptions.adapter !== d.appOptions.adapter))) {
    uiState.addonAdvanced = true
  }
}

function hydrateDefaultsFromMetadata(m: Metadata) {
  const d = m.defaults
  const defaultType = m.projectTypes.find((t) => t.default && !t.comingSoon)?.id ?? m.projectTypes.find((t) => !t.comingSoon)?.id ?? d.projectType
  form.projectType = defaultType
  form.groupId = d.groupId
  form.artifactId = d.artifactId
  form.name = d.name
  form.baseDir = d.baseDir
  form.packageName = d.packageName || derivePackage(d.groupId, d.artifactId)
  form.bizPackage = d.bizPackage
  form.version = d.version
  form.description = loc(d.description, locale())
  form.database = d.database
  form.modules = [...d.modules]
  form.starters = [...d.starters]
  form.infraServices = [...(d.infraServices ?? [])]
  form.includeApp = d.includeApp
  Object.assign(form.appOptions, d.appOptions)
  Object.assign(form.deliveryOptions, d.deliveryOptions)
  Object.assign(manual, { artifactId: false, name: false, baseDir: false, packageName: false, description: false, appSlug: false })
  nameSlugFallback.value = false
}

/* ---------- metadata 加载（只采用最新一次，取消旧请求） ---------- */
let metaCtrl: AbortController | null = null
let hydratedOnce = false

function reconcileSelection(m: Metadata) {
  const ids = new Set(m.databases.map((d) => d.id))
  const modules = form.modules.filter((id) => m.modules.some((mod) => mod.id === id))
  const starters = form.starters.filter((id) => m.starters.some((s) => s.id === id))
  if (ids.has(form.database) && modules.length === form.modules.length && starters.length === form.starters.length) return
  if (!ids.has(form.database)) {
    form.database = ids.has(m.defaults.database) ? m.defaults.database : (m.databases[0]?.id ?? '')
  }
  form.modules = modules
  form.starters = starters
  previewCtrl?.abort()
  previewCtrl = null
  preview.value = null
  previewRequestKey.value = ''
  previewState.value = 'idle'
  previewError.value = null
  preparedGuide.value = null
  resetPreviewFile()
}
export async function loadMetadata() {
  metaCtrl?.abort()
  const ctrl = (metaCtrl = new AbortController())
  metaState.value = 'loading'
  try {
    const m = await api.getMetadata({ locale: locale(), signal: ctrl.signal })
    if (ctrl !== metaCtrl) return
    metadata.value = m
    if (!hydratedOnce) {
      hydratedOnce = true
      hydrateDefaultsFromMetadata(m)
      if (pendingSearch) applyParsedShare(m, pendingSearch)
    }
    reconcileSelection(m)
    metaState.value = 'ready'
  } catch (e) {
    if (isAbort(e) || ctrl !== metaCtrl) return
    metadata.value = null
    metaState.value = 'error'
  }
}

/* ---------- 构建契约 GenerateRequest（仅带当前形态适用字段） ---------- */
export function toRequest(): GenerateRequest {
  const t = currentTypeMeta.value
  const projectType = form.projectType || metadata.value?.defaults.projectType || 'fullstack'
  const mobileOnly = t ? !t.supportsDatabase && !t.supportsModules && !t.supportsStarters && t.supportsAppOptions : projectType === 'mobile-app'

  const req: GenerateRequest = { projectType }
  const appOptions = {
    ...form.appOptions,
    apiBaseUrl: form.appOptions.apiBaseUrl ?? metadata.value?.defaults.appOptions.apiBaseUrl
  }
  if (mobileOnly) {
    req.name = form.appOptions.appName || form.name
    req.baseDir = (manual.baseDir && form.baseDir) || normalizeAppSlug(form.appOptions.appSlug)
    if (form.description) req.description = form.description
    req.appOptions = appOptions
    return req
  }

  req.groupId = form.groupId
  req.artifactId = form.artifactId
  req.name = form.name || form.artifactId
  req.baseDir = form.baseDir || form.artifactId
  req.version = trimInput(form.version) || metadata.value?.defaults.version
  if (form.description) req.description = form.description

  const derived = derivePackage(form.groupId, form.artifactId)
  const pkg = trimInput(form.packageName) || derived
  if (!t || t.supportsStarters || pkg !== derived) req.packageName = pkg
  if (!t || t.supportsStarters) {
    req.starters = [...form.starters]
  }
  if (!t || t.supportsBizPackage) {
    if (trimInput(form.bizPackage)) req.bizPackage = trimInput(form.bizPackage)
  }
  if (!t || t.supportsDatabase) {
    req.database = form.database
  }
  if (t?.supportsModules) {
    req.modules = [...form.modules]
  }
  if (t?.supportsInfraServices) {
    req.infraServices = [...effectiveInfraServices.value]
  }
  if (t?.supportsAppAddon) {
    req.includeApp = form.includeApp
    if (form.includeApp) req.appOptions = appOptions
  }
  if (!t || t.supportsDeliveryOptions) {
    req.deliveryOptions = { ...form.deliveryOptions }
  }
  return req
}

export function applyServerErrors(e: unknown): number {
  if (!(e instanceof ApiError) || e.code !== 'INVALID_PARAMETER') return 0
  const mapped = formDetails(e.details)
  for (const d of mapped) {
    const msg = safeServerMessage(d.message, {
      locale: locale(),
      status: e.status,
      code: e.code,
      requestId: e.requestId,
      field: d.field
    })
    const key = fieldErrorKey(d.field, d.reason)
    serverErrors[d.formField] = msg || (key ? String(i18n.global.t(key)) : (d.reason ?? ''))
  }
  return mapped.length
}

/* ---------- 目录预览（POST /api/v1/preview）与实时冲突提示 ---------- */
export const preview = ref<PreviewResult | null>(null)
export const previewRequestKey = ref('')
export const previewState = ref<'idle' | 'loading' | 'ready' | 'error'>('idle')
export const previewError = ref<ApiError | null>(null)
let previewCtrl: AbortController | null = null
export const previewCooldown = createCooldown()
export const previewCooldownUntil = previewCooldown.until
export const PREVIEW_COOLDOWN_DEFAULT = COOLDOWN_DEFAULT_S
let pendingAfterCooldown: ReturnType<typeof setTimeout> | undefined
let limitedKey: string | null = null

export type LastDownloadMode =
  | 'spliced-cached'
  | 'spliced-fetched'
  | 'fallback-native'
  | 'native'
  | 'mock-blob'
  | 'legacy-fallback'

export interface LastDownloadInfo {
  filename: string
  sizeBytes: number | null
  fileCount: number | null
  mode?: LastDownloadMode
}

interface PreparedGuideState {
  requestKey: string
  warnings: PreviewWarning[]
  nextSteps: PreviewNextSteps
  cliCommand: string
  curlCommand: string
}

export const lastDownload = ref<LastDownloadInfo | null>(null)
const preparedGuide = ref<PreparedGuideState | null>(null)

export const requestKey = () => JSON.stringify(toRequest())
export const previewMatchesForm = computed(() => preview.value !== null && previewRequestKey.value === requestKey())
const preparedMatchesForm = computed(() => preparedGuide.value !== null && preparedGuide.value.requestKey === requestKey())

export function applyPreparedResult(key: string, res: PrepareGenerateResult, mode: LastDownloadMode = 'native') {
  lastDownload.value = {
    filename: res.filename,
    sizeBytes: Number.isFinite(res.sizeBytes) ? res.sizeBytes : null,
    fileCount: Number.isFinite(res.fileCount) ? res.fileCount : null,
    mode
  }
  preparedGuide.value = {
    requestKey: key,
    warnings: Array.isArray(res.warnings) ? res.warnings : [],
    nextSteps: res.nextSteps,
    cliCommand: res.cliCommand,
    curlCommand: res.curlCommand
  }
}

export function applyOverlayResult(
  key: string,
  res: OverlayResponse,
  mode: LastDownloadMode,
  actualSizeBytes?: number | null
) {
  const finalSize =
    actualSizeBytes !== undefined && actualSizeBytes !== null && Number.isFinite(actualSizeBytes)
      ? actualSizeBytes
      : Number.isFinite(res.sizeBytes)
        ? res.sizeBytes
        : null
  lastDownload.value = {
    filename: res.filename,
    sizeBytes: finalSize,
    fileCount: Number.isFinite(res.fileCount) ? res.fileCount : null,
    mode
  }
  preparedGuide.value = {
    requestKey: key,
    warnings: Array.isArray(res.warnings) ? res.warnings : [],
    nextSteps: res.nextSteps,
    cliCommand: res.cliCommand,
    curlCommand: res.curlCommand
  }
}

export function setFallbackDownloadInfo(filename: string, sizeBytes: number | null) {
  lastDownload.value = { filename, sizeBytes, fileCount: null, mode: 'legacy-fallback' }
}

export const instantWarnings = computed(() => computeInstantWarnings(toRequest(), metadata.value))
export const activeWarnings = computed(() => {
  const serverWarns = preparedMatchesForm.value
    ? preparedGuide.value?.warnings
    : previewMatchesForm.value
      ? preview.value?.warnings
      : undefined
  return mergeWarnings(instantWarnings.value, serverWarns)
})

export const effectiveCliCommand = computed(() => {
  if (preparedMatchesForm.value && preparedGuide.value?.cliCommand) return preparedGuide.value.cliCommand
  return previewMatchesForm.value && preview.value?.cliCommand
    ? preview.value.cliCommand
    : buildCliCommand(toRequest(), metadata.value)
})
export const effectiveCurlCommand = computed(() => {
  if (preparedMatchesForm.value && preparedGuide.value?.curlCommand) return preparedGuide.value.curlCommand
  if (previewMatchesForm.value && preview.value?.curlCommand) return preview.value.curlCommand
  const origin =
    apiBase === '/'
      ? typeof location !== 'undefined'
        ? location.origin
        : 'https://start.mugsun.com'
      : apiBase || 'https://start.mugsun.com'
  return buildCurlCommand(toRequest(), origin, metadata.value)
})
export const effectiveNextSteps = computed(() => {
  if (preparedMatchesForm.value && preparedGuide.value?.nextSteps) return preparedGuide.value.nextSteps
  return previewMatchesForm.value && preview.value?.nextSteps
    ? preview.value.nextSteps
    : buildNextSteps(toRequest(), metadata.value)
})

export async function loadPreview() {
  if (metaState.value !== 'ready') return
  const wait = previewCooldownUntil.value - Date.now()
  if (wait > 0) {
    clearTimeout(pendingAfterCooldown)
    pendingAfterCooldown = setTimeout(() => {
      pendingAfterCooldown = undefined
      if (requestKey() !== limitedKey) void loadPreview()
    }, wait)
    return
  }
  previewCtrl?.abort()
  const ctrl = (previewCtrl = new AbortController())
  const req = toRequest()
  const key = JSON.stringify(req)
  previewState.value = 'loading'
  try {
    const r = await api.preview(req, { locale: locale(), signal: ctrl.signal })
    if (ctrl !== previewCtrl) return
    preview.value = r
    previewRequestKey.value = key
    previewError.value = null
    previewState.value = 'ready'
  } catch (e) {
    if (isAbort(e) || ctrl !== previewCtrl) return
    previewError.value = e instanceof ApiError ? e : null
    if (e instanceof ApiError && e.code === 'RATE_LIMITED') {
      limitedKey = requestKey()
      previewCooldown.start(e.retryAfter)
    }
    applyServerErrors(e)
    previewState.value = 'error'
  }
}

/* ---------- 单文件代码预览（POST /api/v1/preview/file，独立 AbortController 与 429 冷却） ---------- */
export const previewFilePath = ref<string | null>(null)
export const previewFileData = ref<PreviewFileResult | null>(null)
export const previewFileState = ref<'idle' | 'loading' | 'ready' | 'error'>('idle')
export const previewFileError = ref<ApiError | null>(null)
export const previewFileCooldown = createCooldown()
let previewFileCtrl: AbortController | null = null

export async function loadPreviewFile(path: string) {
  previewFilePath.value = path
  if (previewFileCooldown.active.value) return
  previewFileCtrl?.abort()
  const ctrl = (previewFileCtrl = new AbortController())
  previewFileState.value = 'loading'
  previewFileError.value = null
  try {
    const r = await api.previewFile(toRequest(), path, { locale: locale(), signal: ctrl.signal })
    if (ctrl !== previewFileCtrl) return
    previewFileData.value = r
    previewFileState.value = 'ready'
  } catch (e) {
    if (isAbort(e) || ctrl !== previewFileCtrl) return
    previewFileData.value = null
    previewFileError.value = e instanceof ApiError ? e : null
    if (e instanceof ApiError && e.code === 'RATE_LIMITED') {
      previewFileCooldown.start(e.retryAfter)
    }
    previewFileState.value = 'error'
  }
}

export function resetPreviewFile() {
  previewFileCtrl?.abort()
  previewFileCtrl = null
  previewFilePath.value = null
  previewFileData.value = null
  previewFileError.value = null
  previewFileState.value = 'idle'
}

/* ---------- 下载 429 冷却（与预览互相独立） ---------- */
export const downloadCooldown = createCooldown()
export const downloadError = ref<ApiError | null>(null)

export function beginDownload(): boolean {
  if (downloadCooldown.active.value) return false
  downloadError.value = null
  return true
}

watch(
  () => requestKey(),
  () => {
    if (!downloadCooldown.active.value) downloadError.value = null
  }
)

export function onDownloadRateLimited(e: ApiError) {
  downloadError.value = e
  downloadCooldown.start(e.retryAfter)
}

/** 测试用：重置全部模块级状态 */
export function __resetForTest() {
  metaCtrl?.abort()
  previewCtrl?.abort()
  previewFileCtrl?.abort()
  clearTimeout(pendingAfterCooldown)
  previewCooldown.reset()
  previewFileCooldown.reset()
  downloadCooldown.reset()
  downloadError.value = null
  lastDownload.value = null
  preparedGuide.value = null
  metaCtrl = previewCtrl = previewFileCtrl = null
  hydratedOnce = false
  pendingSearch = ''
  limitedKey = null
  metadata.value = null
  metaState.value = 'loading'
  preview.value = null
  previewRequestKey.value = ''
  previewError.value = null
  previewState.value = 'idle'
  previewFilePath.value = null
  previewFileData.value = null
  previewFileError.value = null
  previewFileState.value = 'idle'
  nameSlugFallback.value = false
  Object.assign(uiState, { advancedConfig: false, mobileAdvanced: false, addonAdvanced: false })
  Object.assign(manual, { artifactId: false, name: false, baseDir: false, packageName: false, description: false, appSlug: false })
  Object.assign(form, {
    projectType: '',
    groupId: '',
    artifactId: '',
    name: '',
    description: '',
    packageName: '',
    bizPackage: '',
    version: '',
    baseDir: '',
    database: '',
    modules: [],
    starters: [],
    infraServices: [],
    includeApp: false
  })
  Object.assign(form.appOptions, emptyAppOptions())
  Object.assign(form.deliveryOptions, emptyDeliveryOptions())
  for (const k of Object.keys(serverErrors)) delete serverErrors[k as FormFieldKey]
}
