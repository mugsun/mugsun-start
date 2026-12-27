import { describe, expect, it } from 'vitest'
import { computeChangedLines, firstChangedLine } from './diff'

describe('client-side live line-diff engine', () => {
  it('returns empty set when previous snapshot is missing or identical', () => {
    expect(computeChangedLines(null, 'line1\nline2\n').size).toBe(0)
    expect(computeChangedLines('line1\nline2\n', 'line1\nline2\n').size).toBe(0)
    expect(firstChangedLine(new Set())).toBeNull()
  })

  it('detects newly added module lines and modified coordinates in pom.xml', () => {
    const before = [
      '<project>',
      '  <groupId>com.example</groupId>',
      '  <modules>',
      '    <module>mugsun-boot-core</module>',
      '    <module>mugsun-boot-server</module>',
      '  </modules>',
      '</project>',
      ''
    ].join('\n')

    const after = [
      '<project>',
      '  <groupId>com.acme</groupId>',
      '  <modules>',
      '    <module>mugsun-boot-core</module>',
      '    <module>mugsun-boot-gis</module>',
      '    <module>mugsun-boot-server</module>',
      '  </modules>',
      '</project>',
      ''
    ].join('\n')

    const changed = computeChangedLines(before, after)
    expect([...changed].sort((a, b) => a - b)).toEqual([1, 4])
    expect(firstChangedLine(changed)).toBe(1)
  })

  it('falls back cleanly for large files without performance degradation', () => {
    const base = Array.from({ length: 700 }, (_, i) => `line-${i}`)
    const mod = [...base]
    mod[350] = 'line-350-updated'
    mod.splice(600, 0, 'inserted-line')
    const changed = computeChangedLines(base.join('\n'), mod.join('\n'))
    expect(changed.has(350)).toBe(true)
    expect(changed.has(600)).toBe(true)
    expect(firstChangedLine(changed)).toBe(350)
  })
})
