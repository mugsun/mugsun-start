import { describe, expect, it } from 'vitest'
import { buildMockMetadata } from '@/api/mock'
import {
  checkAppOptionField,
  checkField,
  derivePackage,
  hasClientValidationErrors,
  isReservedSegment,
  isValidSafeHttpUrl
} from './validate'

const meta = buildMockMetadata()

describe('validate', () => {
  it('rejects Java 21 keywords & literals while allowing contextual keywords', () => {
    expect(isReservedSegment('class')).toBe(true)
    expect(isReservedSegment('enum')).toBe(true)
    expect(isReservedSegment('_')).toBe(true)
    expect(isReservedSegment('true')).toBe(true)
    expect(isReservedSegment('null')).toBe(true)
    expect(isReservedSegment('record')).toBe(false)
    expect(isReservedSegment('var')).toBe(false)
    expect(isReservedSegment('module')).toBe(false)

    expect(checkField('com.acme.class', meta.fields.packageName, { javaPackage: true })).toBe('keyword')
    expect(checkField('com.acme.record', meta.fields.packageName, { javaPackage: true })).toBeNull()
    expect(checkField('com.acme.default', meta.fields.bizPackage, { javaPackage: true })).toBe('keyword')
    expect(checkField('com.acme.erp', meta.fields.bizPackage, { javaPackage: true })).toBeNull()
  })

  it('derives packageName consistently with server rules', () => {
    expect(derivePackage('com.acme', 'shop-admin')).toBe('com.acme.shop_admin')
    expect(derivePackage('com.acme', 'in-t')).toBe('com.acme.in_t')
  })

  it('blocks path traversal and control characters in baseDir / name', () => {
    expect(checkField('../evil', meta.fields.baseDir, { forbidDotDot: true })).toBe('pattern')
    expect(checkField('a..b', meta.fields.baseDir, { forbidDotDot: true })).toBe('pattern')
    expect(checkField('.hidden', meta.fields.baseDir, { forbidDotDot: true })).toBe('pattern')
    expect(checkField('acme-erp', meta.fields.baseDir, { forbidDotDot: true })).toBeNull()
    expect(checkField('hello\nworld', meta.fields.name, { forbidControlChars: true })).toBe('invalid')
  })

  it('validates all mobile appOptions rules including forbidden com.example.* prefix and safe URLs', () => {
    const field = (id: string) => meta.appOptions.fields.find((f) => f.id === id)
    expect(checkAppOptionField('', field('appName'))).toBe('required')
    expect(checkAppOptionField('A', field('appSlug'))).toBe('pattern')
    expect(checkAppOptionField('acme-app', field('appSlug'))).toBeNull()
    expect(checkAppOptionField('wx1234567890abcdef', field('wxAppId'))).toBeNull()
    expect(checkAppOptionField('wx123', field('wxAppId'))).toBe('pattern')
    expect(checkAppOptionField('com.example.shop', field('harmonyBundleName'))).toBe('forbiddenPrefix')
    expect(checkAppOptionField('COM.EXAMPLE.shop', field('harmonyBundleName'))).toBe('forbiddenPrefix')
    expect(checkAppOptionField('com.acme', field('harmonyBundleName'))).toBe('pattern')
    expect(checkAppOptionField('com.acme.shop', field('harmonyBundleName'))).toBeNull()
    expect(checkAppOptionField('__UNI__ABC123', field('dcloudAppId'))).toBeNull()
    expect(checkAppOptionField('UNI_BAD', field('dcloudAppId'))).toBe('pattern')
    expect(checkAppOptionField('https://user:pass@api.acme.com', field('apiBaseUrl'))).toBe('pattern')
    expect(checkAppOptionField('https://api.acme.com', field('apiBaseUrl'))).toBeNull()
    expect(isValidSafeHttpUrl('ftp://api.acme.com')).toBe(false)
    expect(checkAppOptionField('dev@acme.com', field('contactEmail'))).toBeNull()
    expect(checkAppOptionField('not-an-email', field('contactEmail'))).toBe('pattern')
  })

  it.each(['backend', 'fullstack', 'starter-service'])('checks derived Java packages and blank versions for %s', (projectType) => {
    const req = { projectType, groupId: 'com.acme', artifactId: 'class', name: 'shop', baseDir: 'shop', version: '   ' }
    expect(hasClientValidationErrors({ ...req, artifactId: 'int' }, meta)).toBe(true)
    expect(hasClientValidationErrors({ ...req, artifactId: 'in-t' }, meta)).toBe(false)
    expect(hasClientValidationErrors({ ...req, groupId: 'com.class', artifactId: 'shop-api' }, meta)).toBe(true)
    expect(hasClientValidationErrors(req, meta)).toBe(true)
    expect(hasClientValidationErrors({ ...req, packageName: '  ', bizPackage: 'com.acme.biz' }, meta)).toBe(true)
    expect(hasClientValidationErrors({ ...req, packageName: 'com.acme.shop' }, meta)).toBe(false)
    expect(hasClientValidationErrors({ ...req, artifactId: 'shop-api', packageName: 'com.class' }, meta)).toBe(true)
    expect(hasClientValidationErrors({ ...req, artifactId: 'shop-api' }, meta)).toBe(false)
  })

  it('detects client-side validation errors before firing debounced auto-preview requests', () => {
    const baseReq = {
      projectType: 'fullstack',
      groupId: 'com.example',
      artifactId: 'mugsun-demo',
      name: 'mugsun-demo',
      baseDir: 'mugsun-demo',
      version: '1.0.0-SNAPSHOT',
      database: 'postgresql'
    }
    expect(hasClientValidationErrors(baseReq, meta)).toBe(false)
    expect(hasClientValidationErrors({ ...baseReq, groupId: '123.invalid..group' }, meta)).toBe(true)
    expect(hasClientValidationErrors({ ...baseReq, bizPackage: 'com.class.app' }, meta)).toBe(true)
    expect(hasClientValidationErrors({ ...baseReq, baseDir: '../escape' }, meta)).toBe(true)
    expect(
      hasClientValidationErrors(
        {
          ...baseReq,
          includeApp: true,
          appOptions: { ...meta.defaults.appOptions, harmonyBundleName: 'com.example.bad' }
        },
        meta
      )
    ).toBe(true)
    expect(
      hasClientValidationErrors(
        {
          projectType: 'mobile-app',
          baseDir: 'acme-app',
          appOptions: { ...meta.defaults.appOptions, appSlug: 'acme-app' }
        },
        meta
      )
    ).toBe(false)
  })
})
