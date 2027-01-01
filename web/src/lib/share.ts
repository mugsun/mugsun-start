import type { AppOptionsRequest, DeliveryOptionsRequest, GenerateRequest, Metadata } from '@/api'
import { requestToQueryParams } from './commands'
import { checkAppOptionField, checkField } from './validate'

export interface ParsedShareQuery {
  projectType?: string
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

const parseBool = (v: string | null): boolean | undefined => {
  if (v === null) return undefined
  const low = v.trim().toLowerCase()
  if (low === 'true' || low === '1') return true
  if (low === 'false' || low === '0') return false
  return undefined
}

const splitCsv = (values: string[]): string[] =>
  [...new Set(values.flatMap((v) => v.split(',')).map((s) => s.trim()).filter(Boolean))]

/** 将当前配置序列化为可分享 URL Query（与 docs/api-contract.md §3.2 参数名一致） */
export function toQuery(req: GenerateRequest, meta?: Metadata | null): string {
  return requestToQueryParams(req, meta).toString()
}

/**
 * 基于 metadata 动态解析并校验分享链接，零硬编码类型/方言/模块/容器服务白名单。
 * 不合法或已下线的参数静默丢弃并回落默认值。
 */
export function fromQuery(search: string, meta: Metadata): ParsedShareQuery {
  const q = new URLSearchParams(search)
  const out: ParsedShareQuery = {}

  const activeTypes = new Set(meta.projectTypes.filter((t) => !t.comingSoon && t.status === 'active').map((t) => t.id))
  const rawType = q.get('projectType') ?? q.get('type')
  if (rawType && activeTypes.has(rawType)) out.projectType = rawType

  for (const k of ['groupId', 'artifactId', 'name', 'description', 'version', 'baseDir'] as const) {
    const v = q.get(k)
    if (v === null) continue
    if (k !== 'description' && v === '') continue
    const err = checkField(v, meta.fields[k], {
      forbidControlChars: k === 'name' || k === 'description',
      forbidDotDot: k === 'baseDir'
    })
    if (err === null) out[k] = v
  }

  for (const k of ['packageName', 'bizPackage'] as const) {
    const v = q.get(k)
    if (v === null || v === '') continue
    if (checkField(v, meta.fields[k], { javaPackage: true }) === null) out[k] = v
  }

  const rawDb = q.get('database') ?? q.get('db')
  if (rawDb && meta.databases.some((d) => d.id === rawDb)) {
    out.database = rawDb
  }

  const knownModules = new Set(meta.modules.map((m) => m.id))
  if (q.has('modules')) {
    out.modules = splitCsv(q.getAll('modules')).filter((id) => knownModules.has(id))
  }

  const knownStarters = new Set(meta.starters.map((s) => s.id))
  if (q.has('starters')) {
    out.starters = splitCsv(q.getAll('starters')).filter((id) => knownStarters.has(id))
  }

  const knownInfra = new Set((meta.infraServices ?? []).map((s) => s.id))
  if (q.has('infraServices') || q.has('infra')) {
    out.infraServices = splitCsv([...q.getAll('infraServices'), ...q.getAll('infra')]).filter((id) => knownInfra.has(id))
  }

  const incApp = parseBool(q.get('includeApp'))
  if (incApp !== undefined) out.includeApp = incApp

  const appPartial: Partial<AppOptionsRequest> = {}
  const appMap = new Map(meta.appOptions.fields.map((f) => [f.id, f]))
  for (const fieldMeta of meta.appOptions.fields) {
    const raw = q.get(fieldMeta.id) ?? q.get('appOptions.' + fieldMeta.id) ??
      (fieldMeta.id === 'apiBaseUrl' ? q.get('appApiBaseUrl') : null)
    if (raw === null) continue
    if (fieldMeta.type === 'boolean') {
      const b = parseBool(raw)
      if (b !== undefined) (appPartial as Record<string, unknown>)[fieldMeta.id] = b
    } else if (checkAppOptionField(raw, appMap.get(fieldMeta.id)) === null) {
      ;(appPartial as Record<string, unknown>)[fieldMeta.id] = raw
    }
  }
  if (Object.keys(appPartial).length > 0) out.appOptions = appPartial

  const delPartial: Partial<DeliveryOptionsRequest> = {}
  for (const d of meta.deliveryOptions) {
    const b = parseBool(q.get(d.id))
    if (b !== undefined) delPartial[d.id] = b
  }
  if (Object.keys(delPartial).length > 0) out.deliveryOptions = delPartial

  return out
}
