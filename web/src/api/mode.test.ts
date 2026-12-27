import { describe, it, expect } from 'vitest'
import { API_BASE_MISSING_MESSAGE, resolveApiMode } from './mode'

describe('resolveApiMode', () => {
  it('uses mock in dev when VITE_API_BASE is unset', () => {
    expect(resolveApiMode({ production: false })).toEqual({ mock: true })
  })

  it('uses real API in dev when VITE_API_BASE is set', () => {
    expect(resolveApiMode({ production: false, apiBase: 'http://localhost:8090' })).toEqual({
      mock: false,
      base: 'http://localhost:8090'
    })
  })

  it('supports same-origin VITE_API_BASE=/ in production', () => {
    expect(resolveApiMode({ production: true, apiBase: '/' })).toEqual({ mock: false, base: '/' })
  })

  it('allows explicit mock build when VITE_USE_MOCK=1', () => {
    expect(resolveApiMode({ production: true, useMock: '1' })).toEqual({ mock: true })
    expect(resolveApiMode({ production: true, apiBase: 'https://start.mugsun.com', useMock: '1' })).toEqual({ mock: true })
  })

  it('refuses production build when both VITE_API_BASE and VITE_USE_MOCK are unset', () => {
    expect(() => resolveApiMode({ production: true })).toThrow(API_BASE_MISSING_MESSAGE)
    expect(() => resolveApiMode({ production: true, apiBase: '   ', useMock: '0' })).toThrow(API_BASE_MISSING_MESSAGE)
  })
})
