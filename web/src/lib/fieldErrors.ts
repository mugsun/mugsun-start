import type { ErrorDetail } from '@/api'

export const TOP_FORM_FIELDS = [
  'groupId',
  'artifactId',
  'name',
  'baseDir',
  'packageName',
  'bizPackage',
  'version',
  'description'
] as const

export const APP_FORM_FIELDS = [
  'appOptions.appName',
  'appOptions.appSlug',
  'appOptions.adapter',
  'appOptions.apiBaseUrl',
  'appOptions.wxAppId',
  'appOptions.harmonyBundleName',
  'appOptions.dcloudAppId',
  'appOptions.companyName',
  'appOptions.icpNumber',
  'appOptions.contactEmail'
] as const

export type FormFieldKey = (typeof TOP_FORM_FIELDS)[number] | (typeof APP_FORM_FIELDS)[number]

export const FORM_FIELDS: ReadonlySet<string> = new Set<string>([...TOP_FORM_FIELDS, ...APP_FORM_FIELDS])

export const FIELD_ERROR_KEYS: Record<FormFieldKey, Record<string, string>> = {
  groupId: { required: 'form.err.groupRequired', pattern: 'form.err.group', maxLength: 'form.err.group' },
  artifactId: { required: 'form.err.artifactRequired', pattern: 'form.err.artifact', maxLength: 'form.err.artifact' },
  name: { required: 'form.err.nameRequired', maxLength: 'form.err.name', pattern: 'form.err.controlChars', invalid: 'form.err.controlChars' },
  baseDir: { invalidPath: 'form.err.baseDir', pattern: 'form.err.baseDir', maxLength: 'form.err.baseDir', invalid: 'form.err.baseDir' },
  packageName: { required: 'form.err.packageRequired', pattern: 'form.err.packageName', maxLength: 'form.err.packageName', prohibitedRootPackage: 'form.err.prohibitedRootPackage', keyword: 'form.err.packageName' },
  bizPackage: { pattern: 'form.err.bizPackage', maxLength: 'form.err.bizPackage', prohibitedRootPackage: 'form.err.prohibitedRootPackage', keyword: 'form.err.bizPackage' },
  version: { pattern: 'form.err.version', maxLength: 'form.err.version' },
  description: { maxLength: 'form.err.description', pattern: 'form.err.controlChars', invalid: 'form.err.controlChars' },
  'appOptions.appName': { required: 'app.err.appNameRequired', maxLength: 'app.err.appName', pattern: 'form.err.controlChars', invalid: 'form.err.controlChars' },
  'appOptions.appSlug': { required: 'app.err.appSlugRequired', pattern: 'app.err.appSlug', maxLength: 'app.err.appSlug' },
  'appOptions.adapter': { required: 'app.err.adapter', invalid: 'app.err.adapter', unsupported: 'app.err.adapter' },
  'appOptions.apiBaseUrl': { pattern: 'app.err.apiBaseUrl', maxLength: 'app.err.apiBaseUrl', invalid: 'app.err.apiBaseUrl' },
  'appOptions.wxAppId': { pattern: 'app.err.wxAppId', maxLength: 'app.err.wxAppId' },
  'appOptions.harmonyBundleName': {
    pattern: 'app.err.harmonyBundleName',
    maxLength: 'app.err.harmonyBundleName',
    forbiddenPrefix: 'app.err.harmonyForbiddenPrefix'
  },
  'appOptions.dcloudAppId': { pattern: 'app.err.dcloudAppId', maxLength: 'app.err.dcloudAppId' },
  'appOptions.companyName': { maxLength: 'app.err.companyName', pattern: 'form.err.controlChars', invalid: 'form.err.controlChars' },
  'appOptions.icpNumber': { maxLength: 'app.err.icpNumber', pattern: 'form.err.controlChars', invalid: 'form.err.controlChars' },
  'appOptions.contactEmail': { pattern: 'app.err.contactEmail', maxLength: 'app.err.contactEmail' }
}

/** 服务端有时用简短字段名（如 appName / harmonyBundleName），归一化成表单元数据键 */
export function normalizeServerField(field: string): FormFieldKey | null {
  if (FORM_FIELDS.has(field)) return field as FormFieldKey
  const prefixed = `appOptions.${field}`
  if (FORM_FIELDS.has(prefixed)) return prefixed as FormFieldKey
  return null
}

/** 按 (field, reason) 查 i18n 文案键 */
export function fieldErrorKey(field: string, reason?: string): string | null {
  const norm = normalizeServerField(field)
  if (!norm) return null
  const map = FIELD_ERROR_KEYS[norm]
  if (reason && map[reason]) return map[reason]
  return map.pattern ?? map.maxLength ?? map.required ?? map.invalid ?? null
}

/** 过滤出能映射回页面表单字段的 details */
export function formDetails(details: readonly ErrorDetail[]): Array<ErrorDetail & { formField: FormFieldKey }> {
  const out: Array<ErrorDetail & { formField: FormFieldKey }> = []
  for (const d of details) {
    const formField = normalizeServerField(d.field)
    if (formField) out.push({ ...d, formField })
  }
  return out
}
