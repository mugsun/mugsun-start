import { describe, expect, it } from 'vitest'
import type { PreviewNode } from '@/api'
import { sortPreviewTree, treeContainsFile } from './treeSort'

describe('preview tree sorting', () => {
  it('places primary project dirs and files strictly above dotfiles and dot-directories', () => {
    const raw: PreviewNode[] = [
      { name: '.github', path: '.github', type: 'dir', children: [{ name: 'ci.yml', path: '.github/ci.yml', type: 'file' }] },
      { name: '.mvn', path: '.mvn', type: 'dir', children: [] },
      { name: '.env.example', path: '.env.example', type: 'file' },
      { name: 'README.md', path: 'README.md', type: 'file', keyFile: true },
      { name: 'docker-compose.yml', path: 'docker-compose.yml', type: 'file', keyFile: true },
      { name: 'frontend', path: 'frontend', type: 'dir', children: [] },
      {
        name: 'backend',
        path: 'backend',
        type: 'dir',
        children: [
          { name: '.semgrep', path: 'backend/.semgrep', type: 'dir', children: [] },
          { name: 'pom.xml', path: 'backend/pom.xml', type: 'file', keyFile: true },
          { name: 'src', path: 'backend/src', type: 'dir', children: [] }
        ]
      }
    ]

    const sorted = sortPreviewTree(raw)
    expect(sorted.map((n) => n.name)).toEqual([
      'backend',
      'frontend',
      'docker-compose.yml',
      'README.md',
      '.github',
      '.mvn',
      '.env.example'
    ])
    expect(sorted[0].children?.map((n) => n.name)).toEqual(['src', 'pom.xml', '.semgrep'])
    expect(treeContainsFile(sorted, 'backend/pom.xml')).toBe(true)
    expect(treeContainsFile(sorted, '.github/ci.yml')).toBe(true)
    expect(treeContainsFile(sorted, 'nonexistent.txt')).toBe(false)
  })
})
