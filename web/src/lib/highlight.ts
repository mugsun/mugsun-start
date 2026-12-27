import hljs from 'highlight.js/lib/core'
import xml from 'highlight.js/lib/languages/xml'
import yaml from 'highlight.js/lib/languages/yaml'
import java from 'highlight.js/lib/languages/java'
import json from 'highlight.js/lib/languages/json'
import bash from 'highlight.js/lib/languages/bash'
import typescript from 'highlight.js/lib/languages/typescript'
import markdown from 'highlight.js/lib/languages/markdown'

hljs.registerLanguage('xml', xml)
hljs.registerLanguage('yaml', yaml)
hljs.registerLanguage('java', java)
hljs.registerLanguage('json', json)
hljs.registerLanguage('bash', bash)
hljs.registerLanguage('typescript', typescript)
hljs.registerLanguage('markdown', markdown)

const LANG_ALIAS: Readonly<Record<string, string>> = {
  xml: 'xml',
  html: 'xml',
  vue: 'xml',
  uvue: 'xml',
  svg: 'xml',
  yaml: 'yaml',
  yml: 'yaml',
  java: 'java',
  json: 'json',
  json5: 'json',
  bash: 'bash',
  sh: 'bash',
  shell: 'bash',
  dockerfile: 'bash',
  properties: 'yaml',
  typescript: 'typescript',
  ts: 'typescript',
  javascript: 'typescript',
  js: 'typescript',
  markdown: 'markdown',
  md: 'markdown'
}

export interface HighlightToken {
  cls: string
  text: string
}

export function resolveHighlightLanguage(language?: string | null, path?: string | null): string | null {
  if (language) {
    const mapped = LANG_ALIAS[language.toLowerCase()]
    if (mapped) return mapped
  }
  if (path) {
    const lower = path.toLowerCase()
    if (lower.endsWith('.xml') || lower.endsWith('.html') || lower.endsWith('.vue') || lower.endsWith('.uvue')) return 'xml'
    if (lower.endsWith('.yml') || lower.endsWith('.yaml')) return 'yaml'
    if (lower.endsWith('.java')) return 'java'
    if (lower.endsWith('.json') || lower.endsWith('.json5')) return 'json'
    if (lower.endsWith('.ts') || lower.endsWith('.mts') || lower.endsWith('.js') || lower.endsWith('.mjs')) return 'typescript'
    if (lower.endsWith('.md')) return 'markdown'
    if (lower.endsWith('.sh') || lower.endsWith('mvnw') || lower.endsWith('dockerfile') || lower.includes('.env')) return 'bash'
  }
  return null
}

function decodeHtmlEntities(raw: string): string {
  return raw
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&amp;/g, '&')
}

export function splitNormalizedLines(content: string): string[] {
  const normalized = content.replace(/\r\n/g, '\n')
  return normalized.endsWith('\n') ? normalized.slice(0, -1).split('\n') : normalized.split('\n')
}

/**
 * 将 highlight.js 输出解析为逐行安全 Token 列表，无需使用 v-html，
 * 既避免 XSS 风险与 eslint vue/no-v-html 警告，又确保跨行注释/字符串每行样式完整。
 */
export function parseHljsHtmlToTokenLines(html: string): HighlightToken[][] {
  const lines: HighlightToken[][] = [[]]
  const classStack: string[] = []
  const tagRe = /<span\s+class="([^"]*)">|<\/span>/g

  const pushText = (chunk: string) => {
    if (!chunk) return
    const decoded = decodeHtmlEntities(chunk)
    const cls = classStack.length ? classStack[classStack.length - 1] : ''
    const parts = decoded.split('\n')
    parts.forEach((part, idx) => {
      if (idx > 0) lines.push([])
      if (part.length > 0) {
        const curLine = lines[lines.length - 1]
        const prev = curLine[curLine.length - 1]
        if (prev && prev.cls === cls) {
          prev.text += part
        } else {
          curLine.push({ cls, text: part })
        }
      }
    })
  }

  let cursor = 0
  let match: RegExpExecArray | null
  while ((match = tagRe.exec(html)) !== null) {
    if (match.index > cursor) {
      pushText(html.slice(cursor, match.index))
    }
    if (match[0] === '</span>') {
      classStack.pop()
    } else {
      classStack.push(match[1] ?? '')
    }
    cursor = tagRe.lastIndex
  }
  if (cursor < html.length) {
    pushText(html.slice(cursor))
  }
  return lines
}

export function highlightCodeToTokenLines(
  content: string,
  language?: string | null,
  path?: string | null
): HighlightToken[][] {
  const normalized = content.replace(/\r\n/g, '\n')
  const trimmed = normalized.endsWith('\n') ? normalized.slice(0, -1) : normalized
  if (!trimmed) return []

  const lang = resolveHighlightLanguage(language, path)
  if (!lang) {
    return trimmed.split('\n').map((line) => (line ? [{ cls: '', text: line }] : []))
  }

  try {
    const highlighted = hljs.highlight(trimmed, { language: lang, ignoreIllegals: true }).value
    return parseHljsHtmlToTokenLines(highlighted)
  } catch {
    return trimmed.split('\n').map((line) => (line ? [{ cls: '', text: line }] : []))
  }
}
