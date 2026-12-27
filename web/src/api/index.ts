import { createHttpApi } from './http'
import { mockFetch, MOCK_BASE } from './mock'
import { resolveApiMode } from './mode'

export * from './types'
export { isAbort } from './http'

/**
 * 全站唯一的接口入口。设置 VITE_API_BASE 即切到真接口（同源部署设 '/'）；
 * 开发时未设置则同一套 HTTP 层打到内置 mock，行为一致。
 * 生产构建未设 VITE_API_BASE 且未显式 VITE_USE_MOCK=1 时，构建期（vite.config）就会失败；
 * 这里在运行期再兜一次，由 main.ts 的 bootstrap 捕获并纯文本显示，避免白屏。
 */
const mode = resolveApiMode({
  production: import.meta.env.PROD,
  apiBase: import.meta.env.VITE_API_BASE,
  useMock: import.meta.env.VITE_USE_MOCK
})
export const usingMock = mode.mock
export const apiBase = mode.mock ? '' : mode.base
export const api = mode.mock ? createHttpApi(MOCK_BASE, mockFetch) : createHttpApi(mode.base, (u, i) => fetch(u, i))
