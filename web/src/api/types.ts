export interface L10n {
  zh: string
  en: string
}

export interface PlatformInfo {
  mugsunCoreVersion: string
  springBootVersion: string
  javaVersion: string
  bootVersion: string
  pcVersion: string
  appVersion: string
  jacksonVersion: string
  nodeVersion: string
  pnpmVersion: string
  packaging: string
  language: string
  configFormat: string
}

export interface ProjectTypeMeta {
  id: string
  status: string
  comingSoon: boolean
  default: boolean
  name: L10n
  description: L10n
  supportsModules: boolean
  supportsStarters: boolean
  supportsDatabase: boolean
  supportsAppAddon: boolean
  supportsAppOptions: boolean
  supportsBizPackage: boolean
  supportsDeliveryOptions: boolean
  supportsInfraServices?: boolean
  sourcesRequired: string[]
  optionalSources: string[]
  requirements: string[]
}

export interface FutureExtensionMeta {
  status: string
  targetRepo: string
  plannedCapabilities: string[]
  notes: L10n
}

export interface AlwaysOnModuleMeta {
  id: string
  icon: string
  name: L10n
  description: L10n
}

export interface OptionalModuleMeta {
  id: string
  group: string
  icon: string
  default: boolean
  name: L10n
  description: L10n
  bootModuleDir?: string
  bootArtifactId?: string
  bootConfigImport?: string
  bootEnvToggle?: string
  serverSurefireExecutionsRemove?: string[]
  serverTestGlobs?: string[]
  pcModuleDir?: string
  pcEnvFlag?: string
  pcNpmRemove?: string[]
  docsUrl?: string
}

export interface DriverDependencyMeta {
  groupId: string
  artifactId: string
  version: string | null
  scope: string
  purpose: string
}

export type FeatureSupport = 'native' | 'fallback' | 'external_required' | 'unsupported'
export type DatabaseFeature = 'gis' | 'aiVector' | 'track' | 'demoMode'

export interface DatabaseMeta {
  xinchuang?: boolean
  localDocker?: boolean
  flywayMode?: 'auto' | 'plugin' | 'manual'
  featureSupport?: Partial<Record<DatabaseFeature, FeatureSupport>>
  id: string
  default: boolean
  dialectFamily: string
  name: L10n
  mavenProfile: string | null
  driverDependencies: DriverDependencyMeta[]
  flywayLocations: string
  flywayEnabled: boolean
  initScriptRequired: boolean
  initCommandHint: L10n | null
  defaultPort: number
  defaultJdbcUrl: string
  dockerImage: string | null
  trackSupported: boolean
  trackFlywayLocations: string | null
  warnings: L10n | null
}

export interface StarterCategoryMeta {
  id: string
  name: L10n
}

export interface StarterMeta {
  id: string
  groupId: string
  artifactId: string
  category: string
  scope: string
  default: boolean
  requiresWeb: boolean
  requiresDatabase: boolean
  requiresRedis: boolean
  requiresNacos: boolean
  testProfileRequired: boolean
  defaultDisabled: boolean
  bootFrozen: boolean
  name: L10n
  description: L10n
  testProperties?: Record<string, string>
  notes: L10n | null
}

export interface AppOptionsRequest {
  appName: string
  appSlug: string
  adapter: string
  apiBaseUrl: string
  wxAppId: string
  harmonyBundleName: string
  dcloudAppId: string
  companyName: string
  icpNumber: string
  contactEmail: string
  cleanDemo: boolean
}

export interface AppOptionEnumValue {
  id: string
  name: L10n
}

export interface AppOptionFieldMeta {
  id: keyof AppOptionsRequest
  cliFlag?: string
  type: 'string' | 'enum' | 'boolean'
  required: boolean
  default: string | boolean
  maxLength?: number
  pattern?: string | null
  forbiddenPrefix?: string
  advanced?: boolean
  values?: AppOptionEnumValue[]
  name: L10n
  description: L10n
  modifiesFiles?: string[]
}

export interface AppOptionsMeta {
  initScript?: string
  fields: AppOptionFieldMeta[]
}

export interface DeliveryOptionsRequest {
  dockerCompose: boolean
  dockerfile: boolean
  githubCi: boolean
}

export interface DeliveryOptionMeta {
  id: keyof DeliveryOptionsRequest
  default: boolean
  name: L10n
  description: L10n
}

export interface InfraServiceMeta {
  id: string
  default: boolean
  projectTypes: string[]
  requiresStarters: string[]
  name: L10n
  shortLabel: L10n
  badge: string
  description: L10n
  consoleUrl: string
  consoleNote: L10n
  ports: number[]
  dockerImages: string[]
  ramHint: string
}

export interface FieldSpec {
  pattern?: string
  maxLength?: number
  required?: boolean
  follows?: string
  javaKeywordCheck?: boolean
  prohibitedRootPackages?: string[]
  forbidDotDot?: boolean
}

export type TopFieldName =
  | 'groupId'
  | 'artifactId'
  | 'name'
  | 'description'
  | 'packageName'
  | 'bizPackage'
  | 'version'
  | 'baseDir'

export type FieldsMeta = Partial<Record<TopFieldName, FieldSpec>>

export interface DefaultsMeta {
  projectType: string
  groupId: string
  artifactId: string
  name: string
  description: L10n
  packageName: string
  bizPackage: string
  version: string
  baseDir: string
  database: string
  modules: string[]
  starters: string[]
  infraServices?: string[]
  includeApp: boolean
  appOptions: AppOptionsRequest
  deliveryOptions: DeliveryOptionsRequest
}

export interface DocsLinksMeta {
  home: string
  gettingStarted: string
  start?: string
  boot?: string
  core?: string
  pc?: string
  track?: string
}

export interface Metadata {
  schemaVersion: string
  catalogVersion: string
  sourceMode?: string
  sourcesReady?: Record<string, boolean>
  platform: PlatformInfo
  projectTypes: ProjectTypeMeta[]
  futureExtensions: Record<string, FutureExtensionMeta>
  alwaysOnModules: AlwaysOnModuleMeta[]
  modules: OptionalModuleMeta[]
  databases: DatabaseMeta[]
  starterCategories: StarterCategoryMeta[]
  starters: StarterMeta[]
  appOptions: AppOptionsMeta
  deliveryOptions: DeliveryOptionMeta[]
  infraServices?: InfraServiceMeta[]
  fields: FieldsMeta
  defaults: DefaultsMeta
  docs: DocsLinksMeta
}

export interface GenerateRequest {
  projectType: string
  groupId?: string
  artifactId?: string
  name?: string
  description?: string
  packageName?: string
  bizPackage?: string
  version?: string
  baseDir?: string
  database?: string
  modules?: string[]
  starters?: string[]
  infraServices?: string[]
  includeApp?: boolean
  appOptions?: Partial<AppOptionsRequest>
  deliveryOptions?: Partial<DeliveryOptionsRequest>
}

export interface PreviewNode {
  name: string
  path: string
  type: 'dir' | 'file'
  size?: number
  previewable?: boolean
  keyFile?: boolean
  language?: string | null
  children?: PreviewNode[]
  childCount?: number
}

export interface PreviewSummary {
  fileCount: number
  dirCount: number
  totalSizeBytes: number
  estimatedZipBytes: number
  projectType: string
  database?: string | null
  modules: string[]
  starters: string[]
  infraServices?: string[]
  includeApp: boolean
}

export interface PreviewWarning {
  code: string
  severity: 'warning' | 'info' | string
  field?: string
  message: L10n
}

export interface PreviewNextSteps {
  zh: string[]
  en: string[]
}

export interface PreviewResult {
  requestId: string
  root: string
  projectType: string
  truncated: boolean
  tree: PreviewNode[]
  keyFiles: string[]
  summary: PreviewSummary
  warnings: PreviewWarning[]
  nextSteps: PreviewNextSteps
  cliCommand: string
  curlCommand: string
}

export interface PreviewFileRequest {
  request: GenerateRequest
  path: string
}

export interface PreviewFileResult {
  requestId: string
  path: string
  language: string | null
  content: string
  truncated: boolean
  sizeBytes: number
}

export type WarningItem = PreviewWarning

export interface PrepareGenerateResult {
  downloadUrl: string
  filename: string
  sizeBytes: number
  fileCount: number
  rev: string
  warnings: PreviewWarning[]
  nextSteps: PreviewNextSteps
  cliCommand: string
  curlCommand: string
  requestId?: string
}

export interface OverlayBundleRef {
  id: 'boot' | 'pc' | 'app'
  url: string
  sha256: string
  sizeBytes: number
  prefix: string
}

export interface OverlayFileEntry {
  path: string
  contentBase64: string
  executable: boolean
}

export interface OverlayResponse {
  requestId: string
  filename: string
  rootDir: string
  rev: string
  fallbackDownloadUrl: string
  sizeBytes: number
  fileCount: number
  warnings: WarningItem[]
  nextSteps: PreviewNextSteps
  cliCommand: string
  curlCommand: string
  bundles: OverlayBundleRef[]
  keepEntries: Record<string, string[]>
  overlayFiles: OverlayFileEntry[]
}

export interface DownloadProgress {
  loaded: number
  total: number | null
  phase?: 'bundles' | 'splicing' | 'legacy'
}

export interface GenerateResult {
  blob: Blob
  fileName: string
  requestId: string
}

export interface ErrorDetail {
  field: string
  reason?: string
  message?: string
}

export interface ErrorBody {
  code: string
  message: string
  requestId?: string
  timestamp?: string
  details?: ErrorDetail[]
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly requestId?: string,
    public readonly details: ErrorDetail[] = [],
    public readonly retryAfter?: number
  ) {
    super(message || code)
    this.name = 'ApiError'
  }
}

export interface CallOptions {
  locale: string
  signal?: AbortSignal
  timeoutMs?: number
}

export interface GenerateOptions extends CallOptions {
  onProgress?: (progress: DownloadProgress) => void
}

export interface StartApi {
  getMetadata(options: CallOptions): Promise<Metadata>
  preview(req: GenerateRequest, options: CallOptions): Promise<PreviewResult>
  previewFile(req: GenerateRequest, path: string, options: CallOptions): Promise<PreviewFileResult>
  generateOverlay(req: GenerateRequest, options: CallOptions): Promise<OverlayResponse>
  prepareGenerate(req: GenerateRequest, options: CallOptions): Promise<PrepareGenerateResult>
  generate(req: GenerateRequest, options: GenerateOptions): Promise<GenerateResult>
}
