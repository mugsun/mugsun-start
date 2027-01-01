# AGENTS.md — mugsun-start

本文件写给在本仓工作的开发者和 AI 助手。内容以本仓代码为准；与代码不一致时以代码为准，并同步更新本文件。

## 仓库定位与架构

`mugsun-start` 是 Mugsun 开源生态的官方项目脚手架生成器（`start.mugsun.com`），面向四类工程形态：

| 形态 ID | 说明 | 产物来源 |
| --- | --- | --- |
| `fullstack` | 完整企业级前后端（`mugsun-boot` + `mugsun-pc`，可选附带 `mugsun-app`） | 发布快照裁剪与参数化改写 |
| `backend` | 完整模块化单体后端（`mugsun-boot`，可选附带 `mugsun-app`） | 发布快照裁剪与参数化改写 |
| `starter-service` | 基于 Maven Central `com.mugsun:mugsun-bom:2.0.0` 从零构建独立 Spring Boot 4 业务服务 | 内存确定性模板渲染（零外部源码依赖） |
| `mobile-app` | 独立初始化的跨端移动应用（`mugsun-app`，uni-app x 蒸汽模式） | `mugsun-app` 快照 + 对齐 `init-app.mjs` 改写 |

> `cloud`（`mugsun-cloud` 自治领域微服务套件：6 核心必选 + 4 可选服务、默认 8 物理分库、Transactional Outbox、Cell 单元化与 K8s 极简 Profile，零 `src/boot/` 拷贝）在 `catalog/catalog.json` 中预留为 `status: "planned"` 扩展位，v1 不生成。

## 目录结构

| 路径 | 职责 |
| --- | --- |
| `catalog/catalog.json` | 声明式单一真源（v1.1.0：平台版本、工程形态、可选模块裁剪清单、7 大数据库方言、17 个 `mugsun-core:1.1.0` Starters（含 `mugsun-starter-datasource`）、5 项可选本地容器服务 `infraServices`、移动端配置与默认值） |
| `docs/api-contract.md` | 前后端与 CLI 共享的 HTTP API / `GenerateRequest` / 错误码 / CLI 参数精确契约 |
| `server/` | 无状态生成服务：JDK 25 + Spring Boot 4.1.4 + Jackson 3.1.9（`tools.jackson.*`），自举 `com.mugsun:mugsun-bom:2.0.0`，**不使用 Spring Initializr**，监听 `:8090` |
| `web/` | 官网同源瑞士印刷规格单与全画幅工程检视器（`docs.mugsun.com` 三色朝阳体系、零蓝灰卡片墙）：Vue 3 + TypeScript + Vite + `highlight.js` + Web Worker 零重压 ZIP 拼接，开发端口 `:3093` |
| `cli/` | 薄 TypeScript CLI（`create-mugsun`）：动态拉取 `/api/v1/metadata`，提交 `/starter.zip` 并安全解压 |
| `deploy/` | 非 root 只读单容器 `Dockerfile`、`docker-compose.yml` 与 `prepare-archives.sh` |

## 架构硬约束

1. **单一真源（SSOT）**：版本号、模块/方言/Starter/`infraServices` 清单与字段正则一律以 `catalog/catalog.json` 为准，严禁在 `server/`、`web/`、`cli/` 各处硬编码分叉。修改 API 字段或错误码须同步更新 `docs/api-contract.md` 并同步 `web/src/api/mockCatalog.json`。
2. **彻底无 Spring Initializr / 彻底 Jackson 3**：`server/` 不引入任何 `io.spring.initializr:*` 或 `spring-boot-jackson2*` 依赖，所有 JSON 序列化走 `tools.jackson.*`。
3. **无状态零外部依赖**：生成服务不连接数据库、不使用 Redis、不维护会话状态；`starter-service` 在无任何外部源码目录时也能独立生成并通过 `mvn test`。
4. **不在本仓囤积上游源码**：禁止把 `mugsun-boot` / `mugsun-pc` / `mugsun-app` 源码复制入库；运行期通过 `mugsun.start.sources.mode`（`local-dir` / `archive-dir` / `remote-url`）加载只读快照，静态分片版本号须混入 `BUNDLE_RULES_VERSION`。
5. **确定性 ZIP、缓存与安全边界**：
   - ZIP 必须流式输出、条目按 POSIX 路径升序、统一固定时间戳、保留 `mvnw` / `*.sh` 可执行权限，绝不打包 `.git/`、`target/`、`node_modules/`、`config/application-local.yml`；本地基础设施口令一律由幂等 `scripts/init-env.sh` 在用户本机生成（0600 `.env`，严禁硬编码弱口令）。
   - `POST /api/v1/preview` 同轮预热 `previewFileCache`，`POST /api/v1/preview/file` 校验路径后命中缓存零信号量放行；严格校验 Java 25 关键字、`baseDir` 与 `preview/file` 路径（严禁 `..`、反斜杠、NUL、绝对路径），预览单文件上限 256 KiB 且拒绝二进制文件。
   - 过滤器链顺序固定为 `RequestIdFilter`（`HIGHEST_PRECEDENCE`）→ `SecurityHeadersFilter`（`+2`）→ `CorsFilter`（`+5`）→ `IpRateLimitFilter`（`+10`，单 IP 60s 窗口：生成 20 / 目录预览 60 / 单文件预览 240，IPv6 `/64` 归并，仅对受信任代理 CIDR 采信 `X-Mugsun-Client-IP`，矩阵参数归一化防绕过），确保 `429` 按 `Accept-Language` 返回文案并保留 CORS / `Retry-After` 头。
   - 面向用户的错误文案遵循 `{code, message, requestId, timestamp, details[]}`，严禁泄漏 Java 异常类名、堆栈、文件路径或上游地址；并发保护与频控超限统一返回 `429` 与 `Retry-After`。
6. **上游方言与裁剪实证**：
   - 达梦 `DmJdbcDriver18:8.1.3.62`、`db-migration-dameng-flyway:4.1.2` 与金仓 `kingbase8:9.0.1.jre7` 均已在 Maven Central 可直接拉取。
   - `openGauss` 与社区版 `kingbase` 须设 `spring.flyway.enabled=false` 并生成 `scripts/init-db.sh` 按版本号顺序执行目标目录下 `V1__baseline.sql`、`V18__dba_perf_indexes.sql`、`V19__tenant_audit_chain.sql` 等迁移脚本（兼容 1.0.0 单基线归档与最新 `main`）；`track` 仅原生支持 `postgresql` 与 `mysql`，选其它方言时发出非阻塞警告。
   - 裁剪 `mugsun-boot` 可选模块时，须同步按 `catalog/catalog.json` 的 `serverTestGlobs` 与 `serverSurefireExecutionsRemove` 清理 `mugsun-boot-server` 强耦合测试。

7. **快照交付**：发布归档须有独立的版本、提交与摘要映射（见 README）。
   本地打包使用来源声明，无清单旧包可显式固定 SHA-256。只允许认证通过的发布来源标为 release。
   各加载模式均须核对 App 技能对，版本号、来源清单、拼包与缓存必须共用请求快照。
   App 的 `.agents/skills` 与 Uni-Agent 镜像只允许
   `server/src/main/resources/app-skills.txt` 中的 `SKILL.md`。
   调整静态裁剪基线时同步递增 `BUNDLE_RULES_VERSION`，核对默认与自选模块的拼包一致性。

## 构建与测试

```bash
# 后端生成服务（JDK 25）
cd server && ./mvnw -B verify

# 前端瑞士规格单与工程检视器（Node 22+ / pnpm 11+）
cd web && pnpm typecheck && pnpm lint && pnpm test && VITE_USE_MOCK=1 pnpm build && pnpm e2e:ci

# CLI（Node 22+ / pnpm 11+）
cd cli && pnpm typecheck && pnpm test && pnpm build
```

## 分支、提交与安全规范

- **分支策略**：本地直接在 `main` 上开发并提交，不新开分支（除非用户明确要求）。
- **提交信息**：Conventional Commits（中文主题 ≤ 50 字、无 emoji），作者与提交者使用仓库约定配置；**默认仅本地提交，未经确认不 push**。
- **变更日志**：改动须同步记录在 `CHANGELOG.md` 的 `## [Unreleased]` 下，且**整份文件每行不得超过 80 个 Unicode 字符**。
- **软链守卫**：`CLAUDE.md` 必须是指向 `AGENTS.md` 的相对软链。
- **敏感改动**：涉及路径穿越校验、ZIP 解压（Zip-Slip）、限流/并发保护、外部源码下载校验、错误脱敏与 `.github/workflows/` 变更须经安全审查。
