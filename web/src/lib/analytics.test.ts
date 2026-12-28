// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  __resetAnalyticsForTest,
  initAnalytics,
  joinEnumIds,
  sanitizeAnalyticsId,
  sanitizeTemplateFileKey,
  setAnalyticsTags,
  trackEvent
} from './analytics'

afterEach(() => {
  __resetAnalyticsForTest()
  vi.restoreAllMocks()
})

describe('opt-in privacy-safe analytics (51.LA V6 + Microsoft Clarity)', () => {
  it('injects zero scripts and creates zero globals when all IDs are unset or empty', () => {
    const res = initAnalytics({ la51Id: '', la51Ck: '', clarityId: '' })
    expect(res).toEqual({ la51: false, clarity: false })
    expect(document.head.querySelectorAll('script')).toHaveLength(0)
    expect((window as unknown as Record<string, unknown>).LA).toBeUndefined()
    expect((window as unknown as Record<string, unknown>).clarity).toBeUndefined()

    // Tracking & tagging remain silent no-ops
    expect(() => trackEvent('preset_select', { preset: 'quickstart-pg' })).not.toThrow()
    expect(() => setAnalyticsTags({ lang: 'zh', theme: 'dark' })).not.toThrow()
  })

  it('rejects invalid / injection-shaped IDs strictly via allowlist regex', () => {
    expect(sanitizeAnalyticsId('abc')).toBeNull() // < 4 chars
    expect(sanitizeAnalyticsId('a'.repeat(65))).toBeNull() // > 64 chars
    expect(sanitizeAnalyticsId('id"><script>alert(1)</script>')).toBeNull()
    expect(sanitizeAnalyticsId('https://evil.test/x.js')).toBeNull()
    expect(sanitizeAnalyticsId('id with space')).toBeNull()
    expect(sanitizeAnalyticsId('3L9xK_abc-1234')).toBe('3L9xK_abc-1234')

    const res = initAnalytics({
      la51Id: 'bad/id',
      clarityId: 'evil?x=1'
    })
    expect(res).toEqual({ la51: false, clarity: false })
    expect(document.head.querySelectorAll('script')).toHaveLength(0)

    // Invalid explicit ck also disables 51.LA safely
    const badCk = initAnalytics({ la51Id: 'ValidId1234', la51Ck: 'bad<ck>' })
    expect(badCk).toEqual({ la51: false, clarity: false })
    expect(document.getElementById('LA_COLLECT')).toBeNull()
  })

  it('injects 51.LA V6 and Microsoft Clarity scripts on valid IDs and forwards enum-only events without PII', () => {
    const res = initAnalytics({ la51Id: '3K9abcXYZ', clarityId: 'q7m8n9p0ab' })
    expect(res).toEqual({ la51: true, clarity: true })

    const laScript = document.getElementById('LA_COLLECT') as HTMLScriptElement | null
    const clScript = document.getElementById('MS_CLARITY') as HTMLScriptElement | null
    expect(laScript).not.toBeNull()
    expect(laScript?.src).toBe('https://sdk.51.la/js-sdk-pro.min.js')
    expect(laScript?.charset).toBe('UTF-8')
    expect(laScript?.async).toBe(true)

    expect(clScript).not.toBeNull()
    expect(clScript?.src).toBe('https://www.clarity.ms/tag/q7m8n9p0ab')
    expect(clScript?.async).toBe(true)

    // Queue an event before 51.LA onload finishes, plus verify Clarity stub queued site tag + event
    trackEvent('preset_select', { preset: 'quickstart-pg' })
    setAnalyticsTags({ lang: 'en', theme: 'dark', project_type: 'fullstack', database: 'postgresql' })

    const laInit = vi.fn()
    const laTrack = vi.fn()
    ;(window as unknown as { LA: { init: typeof laInit; track: typeof laTrack } }).LA = {
      init: laInit,
      track: laTrack
    }
    laScript?.onload?.(new Event('load'))

    expect(laInit).toHaveBeenCalledWith({
      id: '3K9abcXYZ',
      ck: '3K9abcXYZ',
      autoTrack: true,
      hashMode: false
    })
    // Queued event flushed right after LA.init
    expect(laTrack).toHaveBeenCalledWith('preset_select', { preset: 'quickstart-pg' })

    // Runtime prop sanitizer strips any rogue/PII fields if accidentally passed at runtime
    const roguePayload = {
      type: 'fullstack',
      database: 'mysql',
      modules: joinEnumIds(['gis', 'ai']),
      infra: joinEnumIds([]),
      includeApp: 'true',
      method: 'spliced-cached',
      projectName: 'SecretCorpERP',
      groupId: 'com.secretcorp',
      contactEmail: 'ceo@secretcorp.com',
      wxAppId: 'wx1234567890abcdef'
    }
    trackEvent('download_zip', roguePayload as Parameters<typeof trackEvent<'download_zip'>>[1])
    expect(laTrack).toHaveBeenLastCalledWith('download_zip', {
      type: 'fullstack',
      database: 'mysql',
      modules: 'gis,ai',
      infra: 'none',
      includeApp: 'true',
      method: 'spliced-cached'
    })

    const clarityQ = (window as unknown as { clarity: { q: unknown[][] } }).clarity.q
    expect(clarityQ).toContainEqual(['set', 'site', 'mugsun-start'])
    expect(clarityQ).toContainEqual(['set', 'lang', 'en'])
    expect(clarityQ).toContainEqual(['set', 'theme', 'dark'])
    expect(clarityQ).toContainEqual(['set', 'project_type', 'fullstack'])
    expect(clarityQ).toContainEqual(['set', 'database', 'postgresql'])
    expect(clarityQ).toContainEqual(['event', 'preset_select'])
    expect(clarityQ).toContainEqual(['event', 'download_zip'])
  })

  it('sanitizes template file keys so custom user Java/module paths never leak', () => {
    expect(sanitizeTemplateFileKey('docker-compose.yml')).toBe('docker-compose.yml')
    expect(sanitizeTemplateFileKey('backend/pom.xml')).toBe('backend/pom.xml')
    expect(sanitizeTemplateFileKey('backend/mugsun-boot-server/src/main/resources/mugsun-dialect.yml')).toBe(
      'mugsun-dialect.yml'
    )
    expect(
      sanitizeTemplateFileKey('backend/acme-secret-biz/src/main/java/com/acmesecret/AcmeSecretBizController.java')
    ).toBe('*.java')
    expect(sanitizeTemplateFileKey(null)).toBe('none')
    expect(joinEnumIds([])).toBe('none')
    expect(joinEnumIds(['minio', 'powerjob'])).toBe('minio,powerjob')
  })

  it('never throws when scripts fail (ad-block/offline) or SDK globals throw', () => {
    initAnalytics({ la51Id: '3K9abcXYZ', la51Ck: 'CustomCk99', clarityId: 'q7m8n9p0ab' })
    const laScript = document.getElementById('LA_COLLECT') as HTMLScriptElement
    const clScript = document.getElementById('MS_CLARITY') as HTMLScriptElement

    expect(() => laScript.onerror?.(new Event('error'))).not.toThrow()
    expect(() => clScript.onerror?.(new Event('error'))).not.toThrow()

    ;(window as unknown as { LA: { init: () => void; track: () => void } }).LA = {
      init: () => {
        throw new Error('blocked')
      },
      track: () => {
        throw new Error('blocked')
      }
    }
    ;(window as unknown as { clarity: () => void }).clarity = () => {
      throw new Error('blocked')
    }

    expect(() => laScript.onload?.(new Event('load'))).not.toThrow()
    expect(() => setAnalyticsTags({ lang: 'zh', theme: 'light' })).not.toThrow()
    expect(() => trackEvent('inspect_open', { type: 'backend', database: 'dameng' })).not.toThrow()
  })
})
