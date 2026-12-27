import { afterEach, describe, expect, it } from 'vitest'
import { buildMockMetadata } from '@/api/mock'
import { availablePresets, applyPresetToForm, matchesPreset } from './presets'
import { __resetForTest, form, loadMetadata, metadata, onProjectNameInput } from './store'

afterEach(() => {
  __resetForTest()
})

describe('quick start presets', () => {
  it('filters presets dynamically against metadata with zero hardcoded whitelist', () => {
    const full = buildMockMetadata()
    expect(availablePresets(full).map((p) => p.id)).toEqual([
      'quickstart-pg',
      'enterprise-mysql',
      'xinchuang-dm',
      'lightweight-api'
    ])

    const noDameng = {
      ...full,
      databases: full.databases.filter((d) => d.id !== 'dameng')
    }
    expect(availablePresets(noDameng).map((p) => p.id)).not.toContain('xinchuang-dm')
  })

  it('applies preset stack while preserving user-entered project name and coordinates', async () => {
    await loadMetadata()
    const list = availablePresets(metadata.value)
    const quick = list.find((p) => p.id === 'quickstart-pg')!
    const dameng = list.find((p) => p.id === 'xinchuang-dm')!
    const starter = list.find((p) => p.id === 'lightweight-api')!

    expect(matchesPreset(quick, form, metadata.value)).toBe(true)

    // User customizes name and groupId
    onProjectNameInput('acme-shop')
    form.groupId = 'com.acme'
    expect(matchesPreset(quick, form, metadata.value)).toBe(true)

    // Switch to Dameng preset -> preserves name/artifactId/groupId
    applyPresetToForm(dameng, form, metadata.value)
    expect(form.database).toBe('dameng')
    expect(form.name).toBe('acme-shop')
    expect(form.artifactId).toBe('acme-shop')
    expect(form.groupId).toBe('com.acme')
    expect(matchesPreset(dameng, form, metadata.value)).toBe(true)

    // Tweaking a module unhighlights the preset without locking the form
    form.modules = ['gis']
    expect(matchesPreset(dameng, form, metadata.value)).toBe(false)

    // Switch to lightweight API preset -> switches to starter-service with default starters
    applyPresetToForm(starter, form, metadata.value)
    expect(form.projectType).toBe('starter-service')
    expect(form.database).toBe('postgresql')
    expect(form.starters).toEqual(metadata.value?.defaults.starters)
    expect(form.artifactId).toBe('acme-shop')
    expect(matchesPreset(starter, form, metadata.value)).toBe(true)
  })
})
