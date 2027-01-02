import type { GenerateRequest, L10n, Metadata } from '@/api/types'
import { capabilities, databaseImpacts } from './capabilities'

export const goals = ['admin', 'backend', 'webMobile', 'service', 'mobile', 'evaluate'] as const
export const scales = ['prototype', 'small', 'growth', 'domains'] as const
export const requirements = ['none', 'domestic', 'sm4', 'audit'] as const

// Scenario membership is a recommendation. Only catalog entries can enter the request.
export const scenarios = {
  api: ['web', 'doc', 'i18n'],
  persistence: ['web', 'mybatis', 'datasource', 'doc', 'test'],
  cache: ['web', 'cache', 'lock', 'observability'],
  events: ['web', 'mq', 'tx', 'trace'],
  reporting: ['web', 'mybatis', 'excel', 'i18n'],
  integration: ['web', 'http', 'trace', 'observability', 'test']
} as const

export interface Answers {
  goal: typeof goals[number]
  scale: typeof scales[number]
  requirement: typeof requirements[number]
  database: string
  modules: string[]
  includeApp: boolean
  scenario: keyof typeof scenarios | 'custom'
  starters?: string[]
  showSkills: boolean
}

export function recommend(meta: Metadata, a: Answers) {
  const standalone = a.goal === 'service'
  const mobile = a.goal === 'mobile'
  const projectType = mobile ? 'mobile-app' : standalone ? 'starter-service' :
    a.goal === 'backend' || a.goal === 'evaluate' ? 'backend' : 'fullstack'
  const domestic = a.requirement === 'domestic'
  const explicit = meta.databases.find((d) => d.id === a.database)
  const automatic = domestic ? meta.databases.find((d) => capabilities(d).xinchuang) : undefined
  const db = explicit ?? automatic ?? meta.databases.find((d) => d.id === meta.defaults.database) ?? meta.databases[0]
  const request: GenerateRequest = { projectType }
  const reasons: L10n[] = []
  const reason = (zh: string, en: string) => reasons.push({ zh, en })

  if (mobile) {
    request.appOptions = { ...meta.defaults.appOptions }
    reason('仅生成跨端应用，直接连接已有接口。', 'Generate a cross-platform client that connects to an existing API.')
  } else if (standalone) {
    const selected: readonly string[] = a.scenario === 'custom' ? a.starters ?? meta.defaults.starters : scenarios[a.scenario]
    request.starters = meta.starters.filter((s) => selected.includes(s.id)).map((s) => s.id)
    reason('独立服务按场景组合 Starter，可单独构建和发布。', 'A standalone service combines the selected starters and builds and ships independently.')
  } else {
    request.modules = meta.modules.filter((m) => a.modules.includes(m.id)).map((m) => m.id)
    request.includeApp = a.goal === 'webMobile' || a.includeApp
    if (request.includeApp) request.appOptions = { ...meta.defaults.appOptions }
    if (projectType === 'backend') {
      reason('先用 mugsun-boot 模块化单体交付接口，保留清晰的业务边界。', 'Start with the mugsun-boot modular monolith and keep API domains separate.')
    } else {
      reason('管理后台采用 mugsun-pc 和 mugsun-boot 模块化单体，前后端一起交付。', 'Deliver the admin UI with mugsun-pc and a mugsun-boot modular monolith.')
    }
  }

  if (a.scale === 'domains') {
    reason('多团队按域独立发版、分库时，可评估 mugsun-cloud Cell/Split。当前向导不生成微服务套件。',
      'For teams shipping domains with separate databases, evaluate mugsun-cloud Cell/Split. This generator does not produce the microservice suite.')
  } else if (a.scale === 'growth') {
    reason('高并发先做压测与容量规划，按实际瓶颈扩容。', 'Load test first and scale the measured bottlenecks as traffic grows.')
  } else if (a.scale === 'prototype') {
    reason('原型阶段先跑通核心流程，按需启用扩展。', 'Validate the core flow first and add extensions as needed.')
  } else {
    reason('中小团队可统一迭代，减少跨服务联调与运维。', 'A shared release cycle keeps integration and operations manageable for a small team.')
  }

  if (mobile) {
    reason('数据库与迁移由服务端管理，移动工程无需选库。', 'The API server handles storage and migrations. The client needs no database selection.')
  } else if (db) {
    request.database = db.id
    if (domestic && !capabilities(db).xinchuang) {
      reason('当前数据库不满足国产库偏好。请确认选型，或选择自动推荐。', 'The selected database does not match the domestic requirement. Review it or choose automatic selection.')
    } else if (domestic) {
      reason(`${db.name.zh} 属于目录标注的国产数据库，请核对目标环境兼容性。`, `${db.name.en} is listed as a domestic database. Verify compatibility in your environment.`)
    } else if (explicit) {
      reason(`保留指定的 ${db.name.zh}，可沿用现有运维经验。`, `Keep your chosen ${db.name.en} and reuse your operational expertise.`)
    } else {
      reason(`默认选用 ${db.name.zh}，与平台默认配置一致。`, `Use ${db.name.en} to match the platform defaults.`)
    }
  }

  if (a.requirement === 'sm4') {
    reason('国密传输需另行配置 SM4-GCM，并验证客户端与网关互通。生成工程不会自动启用。', 'Configure SM4-GCM separately and test client and gateway interoperability. Generation does not enable it.')
  } else if (a.requirement === 'audit') {
    reason('验收前请逐项核对密码配置、审计记录及部署环境。生成结果不代表合规认证。', 'Review cryptography settings, audit records and deployment before acceptance. Generation does not certify compliance.')
  } else if (request.includeApp) {
    reason('同时交付移动端，便于与后端联调。', 'Include the mobile client for integration testing with the backend.')
  }
  return { request, reasons, impacts: databaseImpacts(request, meta), showSkills: a.showSkills }
}
