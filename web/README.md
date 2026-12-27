# mugsun-start-web

Mugsun 项目脚手架生成器前端 — **瑞士印刷「建筑规格单」（Swiss Editorial Specification Sheet）**（Vue 3 + TypeScript + Element Plus + highlight.js + Web Worker ZIP 秒拼 + Vite），与 `docs.mugsun.com` 统一三色品牌体系（纯白/暖石/曜石黑 + 日出琥珀）。

## 核心特性

- 居中 `1080px` 双栏建筑规格单：纯排版预设索引、`01`–`05` 编号规格区、底线输入框与无框发丝线复选行、暖石/曜石黑底部操作坞
- 全画布工程检视器（`01 源码与目录` / `02 启动步骤` / `03 CLI 与分享`）：暖色编辑语法高亮、左栏日出金线变更标示、目录树与 3 列本地服务控制台入口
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
