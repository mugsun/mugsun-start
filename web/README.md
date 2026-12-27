# mugsun-start-web

Mugsun 项目脚手架生成器前端 — **实时产物双屏工作室（Live-Artifact Split Studio）**（Vue 3 + TypeScript + Element Plus + highlight.js + Web Worker ZIP 秒拼 + Vite）。

## 核心特性

- 左侧检查器栏（工程形态、坐标、7 方言单基线、扩展模块 / 16 Starters / 跨端移动、可选本地容器服务）与右侧实时产物工作室联动
- 实时语法高亮源码预览、变更行 Diff 高亮、精选文件标签、目录树、启动步骤与 3 列本地服务控制台入口
- 浏览器 Web Worker 零重压缩基础包 + 增量覆写秒拼下载（自动降级预检直下 / 流式下载）
- 亮/暗双主题、中英文双语、完整键盘无障碍与移动端响应式布局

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
