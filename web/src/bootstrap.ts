/**
 * 应用启动：用动态 import 加载应用，模块求值期的错误（如 src/api/index.ts 缺 VITE_API_BASE 时抛出的
 * API_BASE_MISSING_MESSAGE）也能被捕获，并以纯文本显示到挂载点，避免白屏。
 */
export async function bootstrap(root: HTMLElement | null, mount: () => Promise<void>): Promise<void> {
  try {
    await mount()
  } catch (err) {
    console.error(err)
    if (root) showBootError(root, err)
  }
}

const STYLE_ID = 'boot-error-style'
const DARK_WRAP = 'background:#0b0d12'
const DARK_BOX = 'background:#141720;color:#fca5a5;border-color:rgba(255,255,255,0.12);border-top:3px solid #3864df'

export const BOOT_ERROR_CSS =
  `.boot-error-wrap{background:#f4f6f9}` +
  `.boot-error{background:#ffffff;color:#b91c1c;border:1px solid #e5e9f0;border-top:3px solid #2b5ae0;box-shadow:0 2px 10px rgba(17,24,39,0.06)}` +
  `html.dark .boot-error-wrap{${DARK_WRAP}}` +
  `html.dark .boot-error{${DARK_BOX}}` +
  `@media (prefers-color-scheme: dark){` +
  `html:not(.light) .boot-error-wrap{${DARK_WRAP}}` +
  `html:not(.light) .boot-error{${DARK_BOX}}}`

function ensureStyle(): void {
  if (document.getElementById(STYLE_ID)) return
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = BOOT_ERROR_CSS
  document.head.append(style)
}

export function showBootError(root: HTMLElement, err: unknown): void {
  const wrap = document.createElement('div')
  wrap.className = 'boot-error-wrap'
  wrap.style.cssText = 'position:fixed;inset:0;overflow:auto;display:flex;justify-content:center;align-items:flex-start'
  ensureStyle()
  const box = document.createElement('div')
  box.className = 'boot-error'
  box.setAttribute('role', 'alert')
  box.style.cssText =
    'box-sizing:border-box;flex:0 1 640px;max-width:640px;min-width:0;margin:48px 16px;padding:16px 20px;border-radius:8px;' +
    'font:14px/1.6 system-ui,-apple-system,sans-serif;' +
    'white-space:pre-line;word-break:break-word'
  // 只用 textContent，不用 innerHTML
  box.textContent = err instanceof Error ? err.message : String(err)
  wrap.append(box)
  root.replaceChildren(wrap)
}
