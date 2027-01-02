export type Locale = 'zh' | 'en';

export interface LocalizedText {
  zh: string;
  en: string;
}

export interface LocalizedSteps {
  zh: string[];
  en: string[];
}

export interface MetadataPlatform {
  mugsunCoreVersion: string;
  springBootVersion: string;
  javaVersion: string;
  bootVersion: string;
  pcVersion: string;
  appVersion: string;
  jacksonVersion?: string;
  nodeVersion?: string;
  pnpmVersion?: string;
  packaging?: string;
  language?: string;
  configFormat?: string;
}

export interface MetadataProjectType {
  id: string;
  status?: 'active' | 'planned' | string;
  comingSoon?: boolean;
  default?: boolean;
  name: LocalizedText;
  description: LocalizedText;
  supportsModules: boolean;
  supportsStarters: boolean;
  supportsDatabase: boolean;
  supportsAppAddon: boolean;
  supportsAppOptions?: boolean;
  supportsBizPackage: boolean;
  supportsDeliveryOptions: boolean;
  supportsInfraServices?: boolean;
  sourcesRequired?: string[];
  optionalSources?: string[];
  requirements?: string[];
}

export interface MetadataModule {
  id: string;
  group?: string;
  icon?: string;
  default?: boolean;
  name: LocalizedText;
  description: LocalizedText;
  docsUrl?: string;
}

export interface MetadataDatabase {
  id: string;
  default?: boolean;
  dialectFamily?: string;
  xinchuang?: boolean;
  localDocker?: boolean;
  flywayMode?: 'auto' | 'plugin' | 'manual';
  featureSupport?: {
    gis: 'native' | 'fallback';
    aiVector: 'native' | 'fallback';
    track: 'native' | 'external_required';
    demoMode: 'native' | 'unsupported';
  };
  name: LocalizedText;
  flywayEnabled?: boolean;
  initScriptRequired?: boolean;
  initCommandHint?: LocalizedText | null;
  defaultPort?: number;
  defaultJdbcUrl?: string;
  trackSupported?: boolean;
  warnings?: LocalizedText | null;
}

export interface MetadataStarterCategory {
  id: string;
  name: LocalizedText;
}

export interface MetadataStarter {
  id: string;
  groupId: string;
  artifactId: string;
  category: string;
  scope?: string;
  default?: boolean;
  requiresWeb?: boolean;
  requiresDatabase?: boolean;
  requiresRedis?: boolean;
  requiresNacos?: boolean;
  defaultDisabled?: boolean;
  bootFrozen?: boolean;
  name: LocalizedText;
  description: LocalizedText;
  notes?: LocalizedText | null;
}

export interface MetadataAppOptionEnumValue {
  id: string;
  name: LocalizedText;
}

export interface MetadataAppOptionField {
  id: string;
  cliFlag?: string;
  type: 'string' | 'enum' | 'boolean' | string;
  required?: boolean;
  default?: string | boolean;
  maxLength?: number;
  pattern?: string | null;
  forbiddenPrefix?: string;
  advanced?: boolean;
  values?: MetadataAppOptionEnumValue[];
  name: LocalizedText;
  description: LocalizedText;
}

export interface MetadataDeliveryOption {
  id: string;
  default?: boolean;
  name: LocalizedText;
  description: LocalizedText;
}

export interface MetadataInfraService {
  id: string;
  default?: boolean;
  projectTypes: string[];
  requiresStarters?: string[];
  name: LocalizedText;
  shortLabel?: LocalizedText;
  badge?: string;
  description: LocalizedText;
  consoleUrl?: string;
  consoleNote?: LocalizedText;
  ports?: number[];
  dockerImages?: string[];
  ramHint?: string;
}

export interface MetadataFieldRule {
  pattern?: string;
  maxLength?: number;
  required?: boolean;
  follows?: string;
  javaKeywordCheck?: boolean;
  prohibitedRootPackages?: string[];
  forbidDotDot?: boolean;
}

export interface MetadataDefaults {
  projectType: string;
  groupId: string;
  artifactId: string;
  name: string;
  description: LocalizedText | string;
  packageName: string;
  bizPackage: string;
  version: string;
  baseDir: string;
  database: string;
  modules: string[];
  starters: string[];
  infraServices?: string[];
  includeApp: boolean;
  appOptions: AppOptions;
  deliveryOptions: DeliveryOptions;
  backendPort?: number;
  frontendPort?: number;
}

export interface MetadataResponse {
  schemaVersion: string;
  catalogVersion: string;
  sourceMode?: string;
  sourcesReady?: Record<string, boolean>;
  platform: MetadataPlatform;
  projectTypes: MetadataProjectType[];
  futureExtensions?: Record<string, unknown>;
  alwaysOnModules?: Array<{
    id: string;
    name: LocalizedText;
    description: LocalizedText;
  }>;
  modules: MetadataModule[];
  databases: MetadataDatabase[];
  starterCategories?: MetadataStarterCategory[];
  starters: MetadataStarter[];
  appOptions?: {
    initScript?: string;
    fields: MetadataAppOptionField[];
  };
  deliveryOptions: MetadataDeliveryOption[];
  infraServices?: MetadataInfraService[];
  fields?: Record<string, MetadataFieldRule>;
  defaults: MetadataDefaults;
  docs?: Record<string, string>;
}

export interface AppOptions {
  appName: string;
  appSlug: string;
  adapter: string;
  apiBaseUrl: string;
  wxAppId: string;
  harmonyBundleName: string;
  dcloudAppId: string;
  companyName: string;
  icpNumber: string;
  contactEmail: string;
  cleanDemo: boolean;
}

export interface DeliveryOptions {
  [id: string]: boolean;
  dockerCompose: boolean;
  dockerfile: boolean;
  githubCi: boolean;
}

export interface GenerateRequest {
  projectType: string;
  groupId?: string;
  artifactId?: string;
  name?: string;
  description?: string;
  packageName?: string;
  bizPackage?: string;
  version?: string;
  baseDir?: string;
  database?: string;
  modules?: string[];
  starters?: string[];
  infraServices?: string[];
  includeApp?: boolean;
  appOptions?: Partial<AppOptions>;
  deliveryOptions?: Partial<DeliveryOptions>;
  backendPort?: number;
  frontendPort?: number;
}

export interface PreviewTreeNode {
  name: string;
  path: string;
  type: 'dir' | 'file';
  size?: number;
  previewable?: boolean;
  keyFile?: boolean;
  language?: string | null;
  children?: PreviewTreeNode[];
  childCount?: number;
}

export interface PreviewSummary {
  fileCount: number;
  dirCount: number;
  totalSizeBytes: number;
  estimatedZipBytes: number;
  projectType: string;
  database?: string | null;
  modules?: string[];
  starters?: string[];
  infraServices?: string[];
  includeApp?: boolean;
}

export interface PreviewWarning {
  code: string;
  severity: 'warning' | 'info' | 'error' | string;
  field?: string;
  message: LocalizedText;
}

export interface PreviewResponse {
  requestId?: string;
  root: string;
  projectType: string;
  truncated?: boolean;
  tree: PreviewTreeNode[];
  keyFiles?: string[];
  summary: PreviewSummary;
  warnings: PreviewWarning[];
  nextSteps?: LocalizedSteps;
  cliCommand?: string;
  curlCommand?: string;
}

export interface HealthSourceStatus {
  ready: boolean;
  version?: string;
  mode?: string;
}

export interface HealthResponse {
  status: 'UP' | 'DEGRADED' | 'DOWN' | string;
  catalogVersion?: string;
  mugsunCoreVersion?: string;
  sourceMode?: string;
  sources?: Record<string, HealthSourceStatus>;
}

export interface ErrorDetail {
  field?: string;
  reason?: string;
  message: string;
}

export interface ErrorResponse {
  code?: string;
  message?: string;
  requestId?: string;
  timestamp?: string;
  details?: ErrorDetail[];
}

export interface ParsedCliArgs {
  targetDir?: string;
  projectType?: string;
  groupId?: string;
  artifactId?: string;
  name?: string;
  description?: string;
  packageName?: string;
  bizPackage?: string;
  versionStr?: string;
  baseDir?: string;
  database?: string;
  modules?: string[];
  starters?: string[];
  startersExplicit?: boolean;
  infraServices?: string[];
  includeApp?: boolean;
  appName?: string;
  appSlug?: string;
  appAdapter?: string;
  appApiUrl?: string;
  wxAppId?: string;
  harmonyBundleName?: string;
  dcloudAppId?: string;
  companyName?: string;
  icpNumber?: string;
  contactEmail?: string;
  cleanDemo?: boolean;
  backendPort?: number;
  frontendPort?: number;
  dockerCompose?: boolean;
  dockerfile?: boolean;
  githubCi?: boolean;
  endpoint: string;
  lang?: Locale;
  dryRun: boolean;
  yes: boolean;
  force: boolean;
  help: boolean;
  version: boolean;
}

export interface ValidationIssue {
  field: string;
  reason: string;
  message: string;
}

export interface ExtractResult {
  targetDir: string;
  strippedRoot?: string;
  fileCount: number;
  dirCount: number;
  executableCount: number;
  totalBytes: number;
}
