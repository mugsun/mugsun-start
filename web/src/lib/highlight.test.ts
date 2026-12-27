import { describe, expect, it } from 'vitest'
import { highlightCodeToTokenLines, resolveHighlightLanguage } from './highlight'

describe('highlight.js core syntax highlighter', () => {
  it('resolves supported Studio languages by hint or file path', () => {
    expect(resolveHighlightLanguage('xml', 'backend/pom.xml')).toBe('xml')
    expect(resolveHighlightLanguage('yaml', 'application.yml')).toBe('yaml')
    expect(resolveHighlightLanguage('java', 'DemoApplication.java')).toBe('java')
    expect(resolveHighlightLanguage('json', 'package.json')).toBe('json')
    expect(resolveHighlightLanguage('typescript', 'config/env.ts')).toBe('typescript')
    expect(resolveHighlightLanguage('markdown', 'README.md')).toBe('markdown')
    expect(resolveHighlightLanguage(null, 'scripts/init-db.sh')).toBe('bash')
    expect(resolveHighlightLanguage('plaintext', 'NOTES.txt')).toBeNull()
  })

  it('highlights XML with tag tokens and preserves exact line count across multiline comments', () => {
    const xml = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<!-- multi',
      '     line comment -->',
      '<project>',
      '  <artifactId>mugsun-demo</artifactId>',
      '</project>',
      ''
    ].join('\n')

    const lines = highlightCodeToTokenLines(xml, 'xml', 'pom.xml')
    expect(lines).toHaveLength(6)
    // Multiline comment keeps hljs-comment class on both lines
    expect(lines[1].some((t) => t.cls.includes('hljs-comment'))).toBe(true)
    expect(lines[2].some((t) => t.cls.includes('hljs-comment'))).toBe(true)
    // XML tag tokens decode entities back to raw < and > for safe Vue text rendering
    const line5Text = lines[4].map((t) => t.text).join('')
    expect(line5Text).toBe('  <artifactId>mugsun-demo</artifactId>')
    expect(lines[4].some((t) => t.cls.includes('hljs-name'))).toBe(true)
  })

  it('decodes Java generics and falls back safely for unknown languages', () => {
    const java = 'public R<Map<String, String>> ping() { return null; }\n'
    const lines = highlightCodeToTokenLines(java, 'java', 'PingController.java')
    expect(lines).toHaveLength(1)
    expect(lines[0].map((t) => t.text).join('')).toBe('public R<Map<String, String>> ping() { return null; }')
    expect(lines[0].some((t) => t.cls.includes('hljs-keyword'))).toBe(true)

    const plain = highlightCodeToTokenLines('a < b && c > d\n', 'plaintext', 'raw.txt')
    expect(plain).toEqual([[{ cls: '', text: 'a < b && c > d' }]])
  })
})
