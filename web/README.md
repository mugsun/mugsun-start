# mugsun-start-web

Mugsun 项目脚手架生成器向导前端（Vue 3 + TypeScript + Element Plus + Vite）。

## 开发与构建

```bash
# 本地开发（未设 VITE_API_BASE 时自动使用内置高保真 Mock，监听 :3093）
pnpm install
pnpm dev

# 联调本地生成服务（:8090）
VITE_API_BASE=http://localhost:8090 pnpm dev

# 生产构建（同源部署设为 /；未设 VITE_API_BASE 且未设 VITE_USE_MOCK=1 会拒绝构建）
VITE_API_BASE=/ pnpm build

# Mock 演示构建（用于 CI 布局与交互 E2E）
VITE_USE_MOCK=1 pnpm build
```

## 质量门禁

```bash
pnpm typecheck
pnpm lint
pnpm test
VITE_USE_MOCK=1 pnpm build && pnpm e2e:ci
```
