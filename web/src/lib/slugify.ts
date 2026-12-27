/**
 * 将自由输入的项目名 / 应用名转换为合法英文标识（满足 ^[a-z][a-z0-9-]*$）。
 * 纯中文或无法提取合法字母开头前缀时返回 null，由调用方优雅保留当前合法值。
 */
export function slugifyIdentifier(raw: string, minLength = 1, maxLength = 50): string | null {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[\s_./]+/g, '-')
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[^a-z]+/, '')
    .replace(/-+$/, '')
    .slice(0, maxLength)
    .replace(/-+$/, '')
  if (cleaned.length < minLength) return null
  return /^[a-z][a-z0-9-]*$/.test(cleaned) ? cleaned : null
}

/** 工作室右侧代码标签栏优先级：覆盖真实服务端（mugsun-dialect.yml / mugsun-boot-server/pom.xml / compliance.ts）与 mock 关键文件 */
const STUDIO_TAB_PRIORITY: readonly string[] = [
  'backend/pom.xml',
  'pom.xml',
  'config/env.ts',
  'backend/mugsun-boot-server/src/main/resources/mugsun-dialect.yml',
  'mugsun-boot-server/src/main/resources/mugsun-dialect.yml',
  'backend/mugsun-boot-server/src/main/resources/application.yml',
  'mugsun-boot-server/src/main/resources/application.yml',
  'src/main/resources/application.yml',
  'manifest.json',
  'config/compliance.ts',
  'docker-compose.yml',
  'frontend/package.json',
  'mobile/config/env.ts',
  'mobile/config/compliance.ts',
  'backend/mugsun-boot-server/pom.xml',
  'mugsun-boot-server/pom.xml',
  'harmony-configs/AppScope/app.json5',
  'package.json',
  '.env.example',
  'README.md'
]

/** 启用本地第三方容器服务时的标签优先级：优先展示 docker-compose.yml、方言/本地开发 YAML、.env.example 与构建文件 */
const INFRA_STUDIO_TAB_PRIORITY: readonly string[] = [
  'docker-compose.yml',
  'backend/mugsun-boot-server/src/main/resources/mugsun-dialect.yml',
  'mugsun-boot-server/src/main/resources/mugsun-dialect.yml',
  'src/main/resources/application.yml',
  '.env.example',
  'backend/pom.xml',
  'pom.xml',
  'backend/mugsun-boot-server/src/main/resources/application.yml',
  'mugsun-boot-server/src/main/resources/application.yml',
  'frontend/package.json',
  'mobile/config/env.ts',
  'README.md'
]

export function selectStudioKeyFiles(
  keyFiles: readonly string[],
  max = 4,
  options?: { hasInfra?: boolean }
): string[] {
  const priority = options?.hasInfra ? INFRA_STUDIO_TAB_PRIORITY : STUDIO_TAB_PRIORITY
  if (keyFiles.length <= max) {
    const order = new Map(priority.map((p, i) => [p, i]))
    return [...keyFiles].sort((a, b) => (order.get(a) ?? 999) - (order.get(b) ?? 999))
  }
  const set = new Set(keyFiles)
  const picked: string[] = []
  const add = (p: string) => {
    if (set.has(p) && !picked.includes(p)) picked.push(p)
  }

  for (const cand of priority) {
    if (picked.length >= max) break
    add(cand)
  }
  // 未启用本地容器时，若附带移动端则确保 mobile/config/env.ts 优先进入标签栏
  if (!options?.hasInfra && set.has('mobile/config/env.ts') && !picked.includes('mobile/config/env.ts')) {
    picked[picked.length - 1] = 'mobile/config/env.ts'
  }
  for (const kf of keyFiles) {
    if (picked.length >= max) break
    add(kf)
  }
  return picked.slice(0, max)
}

/** 工作室文件标签精简显示：常见深层配置直出短名，重名路径自动逐级补充父目录消歧 */
export function formatStudioTabLabels(paths: readonly string[]): Map<string, string> {
  const shortOf = (p: string): string => {
    if (p.endsWith('/src/main/resources/mugsun-dialect.yml') || p === 'src/main/resources/mugsun-dialect.yml') {
      return 'mugsun-dialect.yml'
    }
    if (p.endsWith('/src/main/resources/application.yml') || p === 'src/main/resources/application.yml') {
      return 'application.yml'
    }
    if (p === 'config/compliance.ts' || p === 'mobile/config/compliance.ts') {
      return 'compliance.ts'
    }
    const segs = p.split('/')
    if (segs.length <= 2) return p
    return segs[segs.length - 1]
  }

  const labels = new Map<string, string>()
  for (const p of paths) labels.set(p, shortOf(p))

  const countMap = () => {
    const m = new Map<string, number>()
    for (const v of labels.values()) m.set(v, (m.get(v) ?? 0) + 1)
    return m
  }

  const maxDepth = paths.reduce((m, p) => Math.max(m, p.split('/').length), 2)
  for (let depth = 2; depth <= maxDepth; depth++) {
    const counts = countMap()
    let hasCollision = false
    for (const p of paths) {
      if ((counts.get(labels.get(p)!) ?? 0) <= 1) continue
      hasCollision = true
      const segs = p.split('/')
      labels.set(p, depth >= segs.length ? p : segs.slice(-depth).join('/'))
    }
    if (!hasCollision) break
  }

  return labels
}

export interface ParsedRunStep {
  command: string
  note: string
  copyable: boolean
}

const SHELL_CMD_PREFIX =
  /^(?:(?:unzip|cd|docker|cp|mkdir|mv|rm|cat|echo|export|env|set|source|git|java|mvnw|mvn|node|npm|pnpm|npx|curl|gsql|ksql|bash|sh)\b|\.[\\/][a-z0-9._/-]+(?:\s|$))/i

/**
 * 将 nextSteps 的单行拆分为「可直接粘贴执行的纯命令」与「淡色补充注解」，
 * 避免点击单行复制时把括号里的中文或英文说明一并带进终端。
 */
export function parseRunStep(raw: string): ParsedRunStep {
  const text = raw.trim()
  const zhParen = text.match(/^(.*?)\s*（([^）]+)）\s*$/)
  if (zhParen && SHELL_CMD_PREFIX.test(zhParen[1].trim())) {
    return { command: zhParen[1].trim(), note: zhParen[2].trim(), copyable: true }
  }
  const enParen = text.match(/^(.*?)\s+\(([^)]+)\)\s*$/)
  if (enParen && SHELL_CMD_PREFIX.test(enParen[1].trim())) {
    return { command: enParen[1].trim(), note: enParen[2].trim(), copyable: true }
  }
  return {
    command: text,
    note: '',
    copyable: SHELL_CMD_PREFIX.test(text)
  }
}
