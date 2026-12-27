import type { PreviewNode } from '@/api'

const PRIMARY_DIRS: ReadonlyMap<string, number> = new Map([
  ['backend', 1],
  ['frontend', 2],
  ['mobile', 3],
  ['src', 4],
  ['config', 5],
  ['harmony-configs', 6],
  ['scripts', 7]
])

const PRIMARY_FILES: ReadonlyMap<string, number> = new Map([
  ['pom.xml', 1],
  ['application.yml', 2],
  ['docker-compose.yml', 3],
  ['package.json', 4],
  ['manifest.json', 5],
  ['README.md', 6],
  ['Dockerfile', 7]
])

function nodeRank(n: PreviewNode): [number, number, string] {
  const isDot = n.name.startsWith('.')
  if (n.type === 'dir') {
    if (!isDot) {
      return [0, PRIMARY_DIRS.get(n.name) ?? 99, n.name.toLowerCase()]
    }
    return [2, 99, n.name.toLowerCase()]
  }
  if (!isDot) {
    const filePrio = PRIMARY_FILES.get(n.name) ?? (n.keyFile ? 50 : 99)
    return [1, filePrio, n.name.toLowerCase()]
  }
  return [3, 99, n.name.toLowerCase()]
}

function compareNodes(a: PreviewNode, b: PreviewNode): number {
  const ra = nodeRank(a)
  const rb = nodeRank(b)
  if (ra[0] !== rb[0]) return ra[0] - rb[0]
  if (ra[1] !== rb[1]) return ra[1] - rb[1]
  return ra[2].localeCompare(rb[2])
}

/**
 * 将项目核心目录与文件排在点目录（.github/.mvn/.semgrep）与点文件之前，
 * 避免目录树首屏被配置点文件占满。
 */
export function sortPreviewTree(nodes: readonly PreviewNode[]): PreviewNode[] {
  return [...nodes]
    .map((n) => (n.children ? { ...n, children: sortPreviewTree(n.children) } : n))
    .sort(compareNodes)
}

export function treeContainsFile(nodes: readonly PreviewNode[], targetPath: string): boolean {
  for (const n of nodes) {
    if (n.type === 'file' && n.path === targetPath) return true
    if (n.children && treeContainsFile(n.children, targetPath)) return true
  }
  return false
}
