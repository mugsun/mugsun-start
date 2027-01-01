import type { AppOptionFieldMeta, AppOptionsRequest, FieldSpec, GenerateRequest, Metadata } from '@/api'

/**
 * 与后端一致：javax.lang.model.SourceVersion.isKeyword(s, RELEASE_25)。
 * 即 JLS 25 §3.9 的 51 个保留关键字（含 const、goto、strictfp 和 Java 9 起的 _）；
 * 上下文关键字（var、record、yield、sealed、permits、module 等）不算，可以作包名段。
 */
export const JAVA_KEYWORDS: ReadonlySet<string> = new Set(
  'abstract assert boolean break byte case catch char class const continue default do double else enum extends final finally float for goto if implements import instanceof int interface long native new package private protected public return short static strictfp super switch synchronized this throw throws transient try void volatile while _'.split(
    ' '
  )
)

/** 字面量（SourceVersion.isKeyword 对它们同样返回 true），不能作包名段 */
export const JAVA_LITERALS: ReadonlySet<string> = new Set(['true', 'false', 'null'])

export const isReservedSegment = (s: string) => JAVA_KEYWORDS.has(s) || JAVA_LITERALS.has(s)

// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\x00-\x1f\x7f]/

export function controlFields(req: GenerateRequest): string[] {
  const fields: string[] = []
  for (const [key, value] of Object.entries(req)) {
    if (typeof value === 'string' && CONTROL_CHARS.test(value)) fields.push(key)
  }
  for (const [key, value] of Object.entries(req.appOptions ?? {})) {
    if (typeof value === 'string' && CONTROL_CHARS.test(value)) fields.push('appOptions.' + key)
  }
  return fields
}

// Retain controls until validation can report the original field.
export function trimInput(value: string): string {
  return CONTROL_CHARS.test(value) ? value : value.trim()
}

export type FieldError = 'required' | 'maxLength' | 'pattern' | 'keyword' | 'prohibitedRootPackage' | 'forbiddenPrefix' | 'invalid' | null

export interface CheckFieldOptions {
  javaPackage?: boolean
  forbidDotDot?: boolean
  forbidControlChars?: boolean
  forbiddenPrefix?: string
  httpUrl?: boolean
}

// Check the raw authority before URL can canonicalize empty ports, userinfo or IPv4 shorthand.
export function parseAppApiUrl(value: string) {
  const match = /^(https?:\/\/([a-zA-Z0-9.-]+)(?::([0-9]+))?)(\/[^?#]*)?$/.exec(value)
  if (!match || /[\s\\[\]]|%(?![0-9a-fA-F]{2})/.test(value) || CONTROL_CHARS.test(value)) return null
  const [, authority, host, port] = match
  if (!host || (port !== undefined && (Number(port) < 1 || Number(port) > 65535))) return null
  if (/^[0-9.]+$/.test(host)) {
    const octets = host.split('.')
    if (octets.length !== 4 || octets.some((s) => !/^(0|[1-9]\d{0,2})$/.test(s) || Number(s) > 255)) return null
  } else {
    const labels = host.replace(/\.$/, '').split('.')
    if (labels.some((s) => !/^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/.test(s))) return null
    if (labels.length > 1 && !/^[a-zA-Z]/.test(labels.at(-1)!)) return null
  }
  try {
    // URI.resolve collapses literal dot segments and repeated separators, but never encoded dots.
    const base = value.replace(/\/+$/, '')
    const path = (match[4] ?? '').replace(/\/+$/, '')
    const parts: string[] = []
    let parents = 0
    for (const part of path.split('/')) {
      if (!part || part === '.') continue
      if (part === '..') {
        if (parts.length) parts.pop()
        else parents++
      } else {
        parts.push(part.replaceAll('%', '%25'))
      }
    }
    const directory = new URL(authority + '/' + (parts.length ? parts.join('/') + '/' : ''))
    const join = (segment: string) => authority + '/..'.repeat(parents)
      + new URL(segment, directory).pathname.replaceAll('%25', '%')
    return {
      host,
      base,
      restBaseUrl: path.endsWith('/api') ? base : join('api'),
      shareBaseUrl: join('share')
    }
  } catch {
    return null
  }
}

export function isValidSafeHttpUrl(raw: string): boolean {
  return parseAppApiUrl(raw) !== null
}

/** 按 metadata 下发的 FieldSpec 校验；附带 Java 25 关键字、目录穿越、控制字符与禁止前缀检查 */
export function checkField(v: string, spec: FieldSpec | undefined, opts: CheckFieldOptions = {}): FieldError {
  if (!spec && !opts.javaPackage) return null
  spec ??= {}
  if (!v) return spec.required ? 'required' : null
  if (CONTROL_CHARS.test(v)) return opts.forbidControlChars ? 'invalid' : 'pattern'
  if (spec.maxLength !== undefined && v.length > spec.maxLength) return 'maxLength'
  if ((opts.forbidDotDot || spec.forbidDotDot) && (v.includes('..') || v.includes('/') || v.includes('\\') || v.includes('\0') || v.startsWith('.'))) {
    return 'pattern'
  }
  if (spec.pattern) {
    let re: RegExp | null = null
    try {
      re = new RegExp(spec.pattern)
    } catch {
      re = null
    }
    if (re && !re.test(v)) return 'pattern'
  }
  if (opts.httpUrl && !isValidSafeHttpUrl(v)) return 'pattern'
  if (opts.forbiddenPrefix && v.toLowerCase().startsWith(opts.forbiddenPrefix.toLowerCase())) {
    return 'forbiddenPrefix'
  }
  if (opts.javaPackage || spec.javaKeywordCheck) {
    const [root] = v.split('.')
    if ((spec.prohibitedRootPackages ?? ['java']).includes(root)) return 'prohibitedRootPackage'
    if (v.split('.').some(isReservedSegment)) return 'keyword'
  }
  return null
}

/** 按 metadata.appOptions.fields 的元数据校验移动端配置字段（与 mugsun-app/scripts/init-app.mjs 100% 一致） */
export function checkAppOptionField(value: string | boolean, meta: AppOptionFieldMeta | undefined): FieldError {
  if (!meta) return null
  if (meta.type === 'boolean') return null
  const raw = typeof value === 'string' ? value : ''
  if (CONTROL_CHARS.test(raw)) return 'pattern'
  const v = meta.id === 'apiBaseUrl' ? raw : raw.trim()
  if (!v) return meta.required ? 'required' : null
  if (meta.type === 'enum') {
    if (meta.values && !meta.values.some((item) => item.id === v)) return 'invalid'
    return null
  }
  const error = checkField(
    v,
    {
      required: meta.required,
      maxLength: meta.maxLength,
      pattern: meta.pattern ?? undefined
    },
    {
      forbidControlChars: true,
      forbiddenPrefix: meta.forbiddenPrefix,
      httpUrl: meta.id === 'apiBaseUrl'
    }
  )
  if (error || meta.id !== 'appSlug') return error
  return checkField(normalizeAppSlug(v), { ...meta, pattern: meta.pattern ?? undefined })
}

/**
 * 基础包名沿用 groupId，仅对 artifactId 替换连字符并转小写。
 * 与 docs/api-contract.md §3.3 保持逐字一致：shop-admin → shop_admin，in-t → in_t。
 */
export function derivePackage(group: string, artifact: string): string {
  return [group.trim(), artifact.trim().replace(/-/g, '_').toLowerCase()].filter(Boolean).join('.')
}

export function normalizeAppSlug(slug: string): string {
  return slug.trim().replace(/-+/g, '-').replace(/-$/, '')
}

// Null or omission selects catalog defaults. Empty apiBaseUrl deliberately keeps upstream config.
export function resolveRequestFields(req: GenerateRequest, meta: Metadata) {
  const d = meta.defaults
  const mobile = req.projectType === 'mobile-app'
  const app = req.appOptions
  const appOptions = { ...d.appOptions }
  for (const key of Object.keys(appOptions) as (keyof AppOptionsRequest)[]) {
    const raw = app?.[key]
    if (typeof raw === 'string' && key !== 'cleanDemo') {
      appOptions[key] = key === 'apiBaseUrl' ? raw : raw.trim()
    }
  }
  appOptions.cleanDemo = app?.cleanDemo ?? d.appOptions.cleanDemo
  appOptions.adapter ||= d.appOptions.adapter
  appOptions.appSlug = normalizeAppSlug(appOptions.appSlug)
  const groupId = mobile ? '' : req.groupId?.trim() ?? d.groupId
  const artifactId = req.artifactId?.trim() ?? (mobile ? appOptions.appSlug : d.artifactId)
  const packageName = req.packageName?.trim() || (mobile ? '' : derivePackage(groupId, artifactId))
  return {
    groupId,
    artifactId,
    name: req.name?.trim() ?? (mobile ? appOptions.appName : artifactId || d.name),
    version: req.version?.trim() || d.version,
    baseDir: req.baseDir || artifactId,
    packageName,
    bizPackage: req.bizPackage?.trim() ?? d.bizPackage ?? '',
    appOptions
  }
}

type FieldProblem = { field: string; reason: string }

// Preflight and Mock must report the same field and reason, including before trimming.
export function validateRequestFields(req: GenerateRequest, meta: Metadata): FieldProblem[] {
  const errors: FieldProblem[] = controlFields(req).map((field) => ({ field, reason: 'pattern' }))
  if (errors.length) return errors
  const add = (field: string, reason: string | null) => {
    if (reason) errors.push({ field, reason })
  }
  const r = resolveRequestFields(req, meta)
  const f = meta.fields
  const mobile = req.projectType === 'mobile-app'
  if (!mobile) {
    add('groupId', checkField(r.groupId, f.groupId))
    add('version', checkField(r.version, f.version))
    add('packageName', checkField(r.packageName, { ...f.packageName, required: true }, { javaPackage: true }))
    if (r.bizPackage) add('bizPackage', checkField(r.bizPackage, f.bizPackage, { javaPackage: true }))
  }
  add('artifactId', checkField(r.artifactId, f.artifactId))
  add('name', checkField(r.name, { ...f.name, required: true }))
  add('description', checkField(req.description?.trim() ?? '', f.description))
  const dir = r.baseDir
  if (dir.startsWith('.') || dir.includes('..') || dir.includes('/') || dir.includes('\\')) {
    add('baseDir', 'invalidPath')
  } else {
    add('baseDir', checkField(dir, { ...f.baseDir, required: true }))
  }
  if (mobile || req.includeApp) {
    for (const af of meta.appOptions.fields) {
      const value = af.id === 'appSlug' ? req.appOptions?.appSlug ?? meta.defaults.appOptions.appSlug : r.appOptions[af.id]
      add('appOptions.' + af.id, checkAppOptionField(value, af))
    }
  }
  return errors
}

export function hasClientValidationErrors(req: GenerateRequest, meta: Metadata | null): boolean {
  if (!meta) return false
  const ty = meta.projectTypes.find((t) => t.id === req.projectType)
  return !ty || !!ty.comingSoon || ty.status !== 'active' || validateRequestFields(req, meta).length > 0
}
