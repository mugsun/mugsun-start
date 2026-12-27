import { splitNormalizedLines } from './highlight'

const MAX_LCS_CELLS = 250_000

/**
 * 计算同一文件在配置变更前后新增或修改的行号（0-based）。
 * 对中小文件使用精确前后缀裁剪 + LCS；超大文件自动回退至多集计数比较以保证 <2ms 零卡顿。
 */
export function computeChangedLines(prevContent: string | null | undefined, nextContent: string): Set<number> {
  const changed = new Set<number>()
  if (prevContent == null || prevContent === nextContent) return changed

  const prev = splitNormalizedLines(prevContent)
  const next = splitNormalizedLines(nextContent)

  let start = 0
  while (start < prev.length && start < next.length && prev[start] === next[start]) {
    start++
  }

  let prevEnd = prev.length - 1
  let nextEnd = next.length - 1
  while (prevEnd >= start && nextEnd >= start && prev[prevEnd] === next[nextEnd]) {
    prevEnd--
    nextEnd--
  }

  const m = prevEnd - start + 1
  const n = nextEnd - start + 1
  if (n <= 0) return changed

  if (m <= 0) {
    for (let j = start; j <= nextEnd; j++) changed.add(j)
    return changed
  }

  if (m * n > MAX_LCS_CELLS) {
    const counts = new Map<string, number>()
    for (let i = start; i <= prevEnd; i++) {
      counts.set(prev[i], (counts.get(prev[i]) ?? 0) + 1)
    }
    for (let j = start; j <= nextEnd; j++) {
      const c = counts.get(next[j]) ?? 0
      if (c > 0) counts.set(next[j], c - 1)
      else changed.add(j)
    }
    return changed
  }

  // LCS DP table (flat Uint32Array for speed & minimal GC)
  const cols = n + 1
  const dp = new Uint32Array((m + 1) * cols)
  for (let i = m - 1; i >= 0; i--) {
    const pi = prev[start + i]
    const row = i * cols
    const nextRow = (i + 1) * cols
    for (let j = n - 1; j >= 0; j--) {
      if (pi === next[start + j]) {
        dp[row + j] = dp[nextRow + j + 1] + 1
      } else {
        const down = dp[nextRow + j]
        const right = dp[row + j + 1]
        dp[row + j] = down >= right ? down : right
      }
    }
  }

  let i = 0
  let j = 0
  while (i < m && j < n) {
    if (prev[start + i] === next[start + j]) {
      i++
      j++
    } else if (dp[(i + 1) * cols + j] >= dp[i * cols + j + 1]) {
      i++
    } else {
      changed.add(start + j)
      j++
    }
  }
  while (j < n) {
    changed.add(start + j)
    j++
  }

  return changed
}

export function firstChangedLine(changed: ReadonlySet<number>): number | null {
  let min: number | null = null
  for (const idx of changed) {
    if (min === null || idx < min) min = idx
  }
  return min
}
