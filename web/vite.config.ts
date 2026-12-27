import { defineConfig } from 'vitest/config'
import { loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'
import Components from 'unplugin-vue-components/vite'
import { ElementPlusResolver } from 'unplugin-vue-components/resolvers'
import { resolveApiMode } from './src/api/mode'

export default defineConfig(({ command, mode }) => {
  // 任何 mode 的构建（production/staging/…）都在构建期检查接口地址：没设 VITE_API_BASE 也没显式 VITE_USE_MOCK=1 时直接失败。
  // vite dev（command==='serve'）不检查，未设变量时仍走内置 mock。
  if (command === 'build') {
    const env = loadEnv(mode, '.', 'VITE_')
    resolveApiMode({ production: true, apiBase: env.VITE_API_BASE, useMock: env.VITE_USE_MOCK })
  }
  return {
    plugins: [
      vue(),
      // Element Plus 按需引入（组件 + 对应 CSS）；主题覆盖见 styles/theme.css 的选择器优先级说明
      Components({ resolvers: [ElementPlusResolver({ importStyle: 'css' })], dts: 'src/components.d.ts' })
    ],
    resolve: { alias: { '@': '/src' } },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules/highlight.js')) return 'hljs'
            if (id.includes('node_modules/element-plus') || id.includes('node_modules/@element-plus')) return 'element-plus'
          }
        }
      }
    },
    server: { port: 3093, strictPort: true },
    preview: { port: 3093, strictPort: true },
    optimizeDeps: { include: ['vue', 'vue-i18n', '@vueuse/core', '@element-plus/icons-vue', 'element-plus/es'] },
    test: { environment: 'node', include: ['src/**/*.test.ts'], css: true, server: { deps: { inline: ['element-plus'] } } }
  }
})
