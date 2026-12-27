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

/** 精选优先级：右侧工作台最多展示 4 个高价值关键文件，避免超长深层路径撑爆版面 */
const KEY_FILE_PRIORITY: readonly string[] = [
  'README.md',
  'docker-compose.yml',
  'mobile/config/env.ts',
  'config/env.ts',
  'backend/pom.xml',
  'pom.xml',
  'frontend/package.json',
  'package.json',
  'manifest.json',
  'src/main/resources/application.yml',
  'backend/mugsun-boot-server/src/main/resources/application.yml',
  'mugsun-boot-server/src/main/resources/application.yml',
  'harmony-configs/AppScope/app.json5'
]

export function selectFeaturedKeyFiles(keyFiles: readonly string[], max = 4): string[] {
  if (keyFiles.length <= max) return [...keyFiles]
  const set = new Set(keyFiles)
  const picked: string[] = []
  const add = (p: string) => {
    if (set.has(p) && !picked.includes(p)) picked.push(p)
  }

  // 若启用了移动端附带工程，优先保证 mobile/config/env.ts 可直接一键触达
  add('README.md')
  add('mobile/config/env.ts')

  for (const cand of KEY_FILE_PRIORITY) {
    if (picked.length >= max) break
    add(cand)
  }
  for (const kf of keyFiles) {
    if (picked.length >= max) break
    add(kf)
  }
  return picked.slice(0, max)
}

/** 芯片显示用精简短路径：优先保留末两段（父目录/文件名）以区分同名文件，悬停 title 仍展示完整路径 */
export function shortenFilePath(path: string, maxLen = 28): string {
  if (path.length <= maxLen) return path
  const segs = path.split('/')
  if (segs.length <= 2) return path
  const lastTwo = `${segs[segs.length - 2]}/${segs[segs.length - 1]}`
  if (lastTwo.length + 2 <= maxLen + 4) return `…/${lastTwo}`
  return segs[segs.length - 1]
}

/**
 * 为同一批快捷文件芯片生成不重名的短标签：
 * 默认使用 shortenFilePath（优先保留末两段如 …/mugsun-demo-biz/pom.xml）；
 * 若仍有碰撞，则逐级向上补充父目录段直至每个芯片文本唯一。
 */
export function formatKeyFileLabels(paths: readonly string[], maxLen = 30): Map<string, string> {
  const labels = new Map<string, string>()
  for (const p of paths) labels.set(p, shortenFilePath(p, maxLen))

  const hasDupes = () => {
    const counts = new Map<string, number>()
    for (const v of labels.values()) counts.set(v, (counts.get(v) ?? 0) + 1)
    return counts
  }

  const maxDepth = paths.reduce((m, p) => Math.max(m, p.split('/').length), 2)
  for (let depth = 2; depth <= maxDepth; depth++) {
    const counts = hasDupes()
    let hasCollision = false
    for (const p of paths) {
      const cur = labels.get(p)!
      if ((counts.get(cur) ?? 0) <= 1) continue
      hasCollision = true
      const segs = p.split('/')
      labels.set(p, depth >= segs.length ? p : `…/${segs.slice(-depth).join('/')}`)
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
  /^(?:(?:unzip|cd|docker|cp|mkdir|mv|rm|cat|echo|export|env|git|java|mvnw|mvn|node|npm|pnpm|npx|curl|gsql|ksql|bash|sh)\b|\.[\\/][a-z0-9._/-]+(?:\s|$))/i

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
