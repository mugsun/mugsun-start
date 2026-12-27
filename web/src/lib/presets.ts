import type { DeliveryOptionsRequest, Metadata } from '@/api'
import type { WizardFormState } from './store'

export type PresetId = 'quickstart-pg' | 'enterprise-mysql' | 'xinchuang-dm' | 'lightweight-api'

export interface QuickPreset {
  id: PresetId
  recommended?: boolean
  projectType: string
  database: string
  modules: string[]
  useDefaultStarters?: boolean
  includeApp: boolean
  deliveryOptions: DeliveryOptionsRequest
}

const DEFAULT_DELIVERY: DeliveryOptionsRequest = {
  dockerCompose: true,
  dockerfile: true,
  githubCi: true
}

const ALL_PRESETS: readonly QuickPreset[] = [
  {
    id: 'quickstart-pg',
    recommended: true,
    projectType: 'fullstack',
    database: 'postgresql',
    modules: [],
    includeApp: false,
    deliveryOptions: { ...DEFAULT_DELIVERY }
  },
  {
    id: 'enterprise-mysql',
    projectType: 'fullstack',
    database: 'mysql',
    modules: [],
    includeApp: false,
    deliveryOptions: { ...DEFAULT_DELIVERY }
  },
  {
    id: 'xinchuang-dm',
    projectType: 'fullstack',
    database: 'dameng',
    modules: [],
    includeApp: false,
    deliveryOptions: { ...DEFAULT_DELIVERY }
  },
  {
    id: 'lightweight-api',
    projectType: 'starter-service',
    database: 'postgresql',
    modules: [],
    useDefaultStarters: true,
    includeApp: false,
    deliveryOptions: { ...DEFAULT_DELIVERY }
  }
]

/** 动态过滤可用预设：只展示后端 metadata 实际支持的形态与数据库，零硬编码白名单 */
export function availablePresets(meta: Metadata | null): QuickPreset[] {
  if (!meta) return []
  const activeTypes = new Map(meta.projectTypes.filter((t) => !t.comingSoon && t.status === 'active').map((t) => [t.id, t]))
  const dbIds = new Set(meta.databases.map((d) => d.id))
  return ALL_PRESETS.filter((p) => {
    const ty = activeTypes.get(p.projectType)
    if (!ty) return false
    if (ty.supportsDatabase && !dbIds.has(p.database)) return false
    return true
  })
}

function sameSet(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false
  const s = new Set(a)
  return b.every((x) => s.has(x))
}

/** 判断当前表单技术栈是否与预设匹配（用户修改项目名/坐标不影响高亮） */
export function matchesPreset(preset: QuickPreset, form: WizardFormState, meta: Metadata | null): boolean {
  if (form.projectType !== preset.projectType) return false
  if (form.database !== preset.database) return false
  if (form.deliveryOptions.dockerCompose !== preset.deliveryOptions.dockerCompose) return false
  if (form.deliveryOptions.dockerfile !== preset.deliveryOptions.dockerfile) return false
  if (form.deliveryOptions.githubCi !== preset.deliveryOptions.githubCi) return false
  if (form.infraServices.length > 0) return false

  if (preset.useDefaultStarters) {
    const expected = meta?.defaults.starters ?? []
    return sameSet(form.starters, expected)
  }
  return form.includeApp === preset.includeApp && sameSet(form.modules, preset.modules)
}

/** 一键应用预设：只更新技术栈组合，保留用户手动修改过的项目名与坐标 */
export function applyPresetToForm(preset: QuickPreset, form: WizardFormState, meta: Metadata | null): void {
  form.projectType = preset.projectType
  form.database = preset.database
  form.deliveryOptions.dockerCompose = preset.deliveryOptions.dockerCompose
  form.deliveryOptions.dockerfile = preset.deliveryOptions.dockerfile
  form.deliveryOptions.githubCi = preset.deliveryOptions.githubCi
  form.infraServices = []

  if (preset.useDefaultStarters) {
    form.starters = [...(meta?.defaults.starters ?? [])]
  } else {
    form.modules = [...preset.modules]
    form.includeApp = preset.includeApp
  }
}
