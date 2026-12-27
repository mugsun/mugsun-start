import type { AppOptionFieldMeta, FieldSpec, GenerateRequest, Metadata } from '@/api'

/**
 * 与后端一致：javax.lang.model.SourceVersion.isKeyword(s, RELEASE_21)。
 * 即 JLS 21 §3.9 的 51 个保留关键字（含 const、goto、strictfp 和 Java 9 起的 _）；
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
const CONTROL_CHARS = /[\r\n\x00]/

export type FieldError = 'required' | 'maxLength' | 'pattern' | 'keyword' | 'forbiddenPrefix' | 'invalid' | null

export interface CheckFieldOptions {
  javaPackage?: boolean
  forbidDotDot?: boolean
  forbidControlChars?: boolean
  forbiddenPrefix?: string
  httpUrl?: boolean
}

/** 校验 http(s) URL 且禁止空白字符与内嵌凭据（user:pass@host） */
export function isValidSafeHttpUrl(raw: string): boolean {
  if (/\s/.test(raw)) return false
  try {
    const u = new URL(raw)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false
    if (!u.hostname) return false
    if (u.username || u.password) return false
    return true
  } catch {
    return false
  }
}

/** 按 metadata 下发的 FieldSpec 校验；附带 Java 21 关键字、目录穿越、控制字符与禁止前缀检查 */
export function checkField(v: string, spec: FieldSpec | undefined, opts: CheckFieldOptions = {}): FieldError {
  if (!spec) return null
  if (!v) return spec.required ? 'required' : null
  if (opts.forbidControlChars && CONTROL_CHARS.test(v)) return 'invalid'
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
  if ((opts.javaPackage || spec.javaKeywordCheck) && v.split('.').some(isReservedSegment)) {
    return 'keyword'
  }
  return null
}

/** 按 metadata.appOptions.fields 的元数据校验移动端配置字段（与 mugsun-app/scripts/init-app.mjs 100% 一致） */
export function checkAppOptionField(value: string | boolean, meta: AppOptionFieldMeta | undefined): FieldError {
  if (!meta) return null
  if (meta.type === 'boolean') return null
  const v = typeof value === 'string' ? value.trim() : ''
  if (!v) return meta.required ? 'required' : null
  if (CONTROL_CHARS.test(v)) return 'invalid'
  if (meta.type === 'enum') {
    if (meta.values && !meta.values.some((item) => item.id === v)) return 'invalid'
    return null
  }
  return checkField(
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
}

/**
 * 包名 = Group + "." + Artifact，连字符换成 _，整体转小写。
 * 与 docs/api-contract.md §3.3 保持逐字一致：shop-admin → shop_admin，in-t → in_t。
 */
export function derivePackage(group: string, artifact: string): string {
  return [group, artifact].filter(Boolean).join('.').replace(/-/g, '_').toLowerCase()
}

/**
 * 客户端快速预检：用于防抖自动预览前判断表单是否已存在前端已知的格式/关键字错误，
 * 避免用户在输入非法坐标（如 123.invalid..group 或 com.class.app）时向服务端发出注定 400 的预览请求。
 */
export function hasClientValidationErrors(req: GenerateRequest, meta: Metadata | null): boolean {
  if (!meta) return false
  const ty = meta.projectTypes.find((t) => t.id === req.projectType)
  if (!ty || ty.comingSoon || ty.status !== 'active') return true

  const f = meta.fields
  const mobileOnly = !ty.supportsDatabase && !ty.supportsModules && !ty.supportsStarters && ty.supportsAppOptions

  if (!mobileOnly) {
    if (checkField(req.groupId ?? '', f.groupId) !== null) return true
    if (checkField(req.artifactId ?? '', f.artifactId) !== null) return true
    if (checkField((req.name ?? '').trim(), { ...f.name, required: true }, { forbidControlChars: true }) !== null) return true
    if (checkField(req.version ?? '', f.version) !== null) return true
    if (ty.supportsStarters) {
      if (checkField(req.packageName ?? '', { ...f.packageName, required: true }, { javaPackage: true }) !== null) return true
    }
    if (ty.supportsBizPackage && req.bizPackage) {
      if (checkField(req.bizPackage, f.bizPackage, { javaPackage: true }) !== null) return true
    }
  }

  if (checkField(req.baseDir ?? '', f.baseDir, { forbidDotDot: true }) !== null) return true
  if (checkField(req.description ?? '', f.description, { forbidControlChars: true }) !== null) return true

  const checkApp = mobileOnly || (ty.supportsAppAddon && Boolean(req.includeApp))
  if (checkApp && req.appOptions) {
    for (const af of meta.appOptions.fields) {
      if (af.type === 'boolean') continue
      const val = req.appOptions[af.id]
      if (checkAppOptionField(typeof val === 'string' ? val : '', af) !== null) return true
    }
  }

  return false
}
