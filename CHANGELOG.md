# 更新日志

本文件遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 与语义化版本。

## [Unreleased]

### Changed

- 升级上游模板基线 `bootVersion`、`pcVersion` 与 `appVersion` 至 `1.1.0`，
  同步达梦驱动 `DmJdbcDriver18` 至 `8.1.3.140` 与生态版本总表。

### Added

- 为 `web/` 与 `deploy/Dockerfile` 接入默认关闭、环境变量驱动的 51.LA V6 与
  Microsoft Clarity 隐私安全埋点（仅上报枚举配置 ID，表单自定义输入全量
  `data-clarity-mask="true"` 脱敏，零硬编码 ID，广告拦截零报错）。

### Fixed

- 适配导出后端守卫与镜像构建：保留 `SingleBaselineMigrationGuardTest` 原生自适配
  （不再对新版 `hasTrackModule` 做正则改写），保留分区 SQL，按实际反应堆生成
  `Dockerfile` 与 `.dockerignore`，并统一 README 与 CI 快速测试命令。
- 修复前端裁剪与 Docker 构建一致性：按裁剪模块同步更新 `pnpm-lock.yaml` v9
  根依赖与 `.env.production`，放行 `.dockerignore` 的 `!.env` 与前置声明脚本
  `scripts/prepare-dts.mjs`，杜绝最小前端构建缺脚本或容器误开可选模块。
- 修复独立业务服务（`starter-service`）仅选 `scope=test` Starter 时缺少编译期
  `spring-boot-starter` 的问题，并跳过零上游仓快照扫描。
- 修复移动应用导出与契约校验：全模式核验七套技能与镜像，白名单保留仓内真实
  `unpackage/res/icons/` 五尺寸纯 RGB 图标（仅缺失时降级缩放），组合包强制校验
  相邻 `../backend` 主适配器接口。
- 加固模板归档来源认证、快照一致性与热路径性能：新增 `.manifest`、`TRUSTED_RELEASE`
  独立固定与 `SOURCE-MANIFEST.properties`；预览/304 查缓存前改用轻量元数据版本避免
  本地模式整仓拷堆；恢复解包残留目录自愈并兼容 Git worktree 与 `packed-refs`。
- 修复 Web 生成 CLI 命令自定义 `baseDir` 丢失 `--base-dir` 及健康 Mock 缺失
  `provenance` 字段。

- 清理 `UpstreamSnapshotParityTests` 与 `messageGuard.test.ts` 中的本机绝对
  路径，改为工作区相对路径解析与通用示例路径，确保零个人路径残留。
- 升级 `BootPlatformSlicer` 为 openGauss 与人大金仓生成的 `scripts/init-db.sh`
  按版本号顺序执行 `V1__baseline.sql`、`V18__dba_perf_indexes.sql`、
  `V19__tenant_audit_chain.sql` 及后续迁移脚本（自动跳过不存在项，同时兼容
  1.0.0 单基线归档与最新 `main`）。
- 加固 `IpRateLimitFilter`：按段剥离矩阵参数与 RFC 3986 百分号解码并消解点段
  防绕过，新增零 DNS CIDR 受信任代理校验阻止伪造 `X-Mugsun-Client-IP`，
  且 `429` 直接按 `Accept-Language` 返回中英文文案。
- 增强 `scripts/init-env.sh` 跨平台健壮性（剥离 Windows CRLF `\r` 并以零
  SIGPIPE 的 POSIX `od` 兜底随机数），修复无 `Dockerfile` 时的无效
  `build: .`、复合工程子 shell `init-db.sh` 工作目录与外部方言 README 说明。
- 新增 `SecurityHeadersFilter` 与单容器 SPA 缓存策略（`index.html` `no-cache`、
  `/assets/**` 1 年 `immutable`），并修正 `prepare-archives.sh` `SHA256SUMS`
  为 `0644` 以适配非 root 容器只读挂载。
- 修复 `RunStepsPanel` 在 `starter-service` 未选数据库 Starter 时误显建表命令，
  消除英文界面全角冒号与 `1280×800` 折行截断，并补齐浮层 `Escape`/外部点击关闭。
- 修复生成工程首启崩溃：`scripts/init-env.sh` 提前以当前用户创建 `logs` 目录防
  Docker 挂卷 `root` 属主冲突，并将 `MUGSUN_REDIS_PASSWORD` 镜像至
  `REDIS_PASSWORD` 与 `REDIS_DB=3` 以兼容 JetCache 早期启动鉴权。
- 加固 RustFS `minio-init` 凭证传递：改为 `curl -K -` 标准输入传入以移除
  `--user` 命令行暴露，并在 `.gitleaksignore` 登记历史模板误报指纹。
- 注册 `CorsFilter`（`HIGHEST_PRECEDENCE + 5`）前置包裹 `IpRateLimitFilter`，
  确保跨域 429 短路响应携带 CORS 与 `Retry-After` 头，并为
  `/api/v1/preview/file` 拆分 240 次/分独立限流桶。
- 修复 `StartDrawer` 与 `<640px` 移动端服务入口表挤压换行（改为两行堆叠布局），
  并调整 `DatabaseSelector` 英文列宽消除 `1280×800` 卡片截断。
- 修复生成的 PG/MySQL 初始化脚本挂载缺失与埋点库授权问题、清理多仓模式残留的
  `backend/docker-compose.yml` 与 `docker/full/`，并补齐 `starter-service`
  在 `lock`/`mq` 下的 Redis 编排及 `DB_NAME:-`/`DB_ROOT_PASSWORD` 配置。
- 修复 `AppClientSlicer` 生成的移动端单测与自检：同步改写
  `tests/v3-features.test.mjs` 协议头与 `cleanDemo` 白名单样例、
  兼容 ZIP 无软链场景的 `doctor.mjs` 与全栈 `../backend/` 契约校验路径。
- 修正 `deploy/prepare-archives.sh` 排除规则，保留
  `config/env.local.example.ts` 模板且继续阻断真实本机环境密钥。

### Changed

- 升级自举依赖与 `catalog/catalog.json` 至 Maven Central 正式版 `mugsun-core`
  `1.1.0`，将 `mugsun-starter-datasource` 纳入独立业务服务 17 个 Starter 列表，
  并同步 `mockCatalog.json`、契约文档、中英文 README 与三端测试。
- 升级 `server/` 父 POM 与 `catalog/catalog.json`（及 `mockCatalog.json`）至
  Spring Boot `4.1.4` 与 Jackson `3.1.9`（保持 `mugsun-bom:1.0.0` 发布版），
  同步 `mugsun-cloud` 最新自治领域架构规划与中英文文档说明。
- 对齐主站 `mugsun.com` 64px 统一导航栏与规范链接，在 `*.mugsun.com` 启用
  跨子域 `.mugsun.com` 主题与语言 Cookie 预绘制同步（默认暗色零白闪），并
  为独立自托管保留精简回退，检视器补全 CLI 与自托管文档入口。
- 重塑 `web/` 为与 `docs.mugsun.com` 同源的瑞士印刷「建筑规格单」与全画幅
  工程检视器：启用官方朝阳标识与亮暗三色体系（纯白/暖石/墨黑、曜石/琥珀金，
  禁绝蓝灰卡片与滑块），提供底部操作坞、三页签检视器（源码与目录/启动步骤/
  CLI 与分享）及 `theme.test.ts` 反模板色值与 WCAG AA 守卫。
- 新增根 `.dockerignore` 压缩构建上下文并保护 `--ignore-scripts` 缓存，更新
  `deploy/docker-compose.yml` 与中英文 README、`AGENTS.md`、`docs/api-contract.md`
  至 v1.1.0，并打磨暗色浮层质感、柔和关闭态开关与移动端坐标间距。
- 为 `server/` 新增按字节权重与 TTL 受限的 `previewFileCache` 单文件预览缓存，
  `POST /api/v1/preview` 同轮预热关键文件，命中缓存零信号量占用且不重跑生成。
- 重构 `web/` 为实时产物双屏工作室（Live-Artifact Split Studio）：左侧紧凑
  检视器、右侧实时语法高亮与行级差异预览、可折叠排序目录树与响应式移动端切换，
  并修复首屏重复请求 `/api/v1/preview`。
- 重构 `server/` 打包与下载链路：静态条目启动预热 Level 9 预压缩直拷贝、
  构建锁与下载流并发解耦（64 并发）、新增 `POST /api/v1/generate/prepare`
  与 `GET /starter.zip?rev=...` 精确 `Content-Length`/`ETag`/不可变缓存，
  并瘦身剔除未选模块单测与冗余地图资产。
- 升级 `web/` 为企业蓝（`#2B5AE0`）亮暗双主题与自适配蓝标，点击下载改为
  预检后秒弹浏览器原生下载条与指引抽屉，400 校验错误自动展开高级配置。
- 重塑 `web/` 新手友好工作台并去除 AI 模板感：新增 4 组快捷预设、精简
  配置表、冲突一键化解、下载后可复制运行步骤与浅层展开 Explore 预览。
- 更新中英文 README，补充正式公网入口 `https://start.mugsun.com`、在线
  `curl` 下载及默认直连线上的 CLI 用法示例。

### Added

- 升级 `catalog/catalog.json` 至 v1.1.0，在 `server/`、`web/` 与 `cli/`
  全链路新增可选本地容器编排（`infraServices`：RustFS S3/MinIO 兼容、
  PowerJob 5.1、可观测 5 件套、Mailpit、Nacos 3），支持 Studio 实时
  Compose 差异预览、控制台入口表、CLI `--infra` 与 `!test & !prod` 隔离。
- 新增幂等 `scripts/init-env.sh`（0755 / `.env` 0600）自动生成本地随机口令
  与 32 字节 Base64 `NACOS_AUTH_TOKEN`，并在静态分片版本号混入
  `BUNDLE_RULES_VERSION` 防止不可变缓存命中旧分片。
- 新增 `IpRateLimitFilter` 单 IP 频次限流过滤器（Caffeine 有界缓存、IPv6
  `/64` 归并、动态生成 20 次/分与预览 60 次/分），保护动态回源接口并跳过
  静态分片与元数据端点。
- 新增 `GET /api/v1/bundles/{repo}/{rev}.zip` 不可变静态基础分片与
  `POST /api/v1/generate/overlay` 轻量增量补丁端点（gzip 压缩与 1 年强缓存），
  补齐 `docs/api-contract.md` 接口契约。
- `web/` 实现 Web Worker 原始字节无重压秒拼与 Cache API 分片持久化缓存，
  二次改配零重拉分片秒出 ZIP，并在异常时静默回退原生 `GET /starter.zip`。
- 从零重建 `mugsun-start` 仓库骨架，移除 Spring Initializr 与 Apache NOTICE 遗留。
- 新增 `catalog/catalog.json`（v1.0.0）声明式单一真源，覆盖四类工程、7 大方言、
  16 个 `mugsun-core:1.0.0` Starter、3 个可选模块裁剪规则与移动端初始化配置。
- 新增 `docs/api-contract.md` 统一接口契约，定义元数据、目录与单文件预览、
  ZIP 流式生成、健康检查、错误规范及 `create-mugsun` CLI 参数映射。
- 建立 MIT `LICENSE`、`.gitignore`、`AGENTS.md`、`CLAUDE.md` 软链及中英文 README。
- 新增 `server/` 无状态生成引擎（Spring Boot 4.1.3 + Jackson 3，自举
  `mugsun-core:1.0.0`），支持四类工程生成、模块物理裁剪、7 方言适配、
  独立业务模块、`mugsun-app` 联动、Explore 单文件预览与确定性流式 ZIP。
- 新增 `web/` Vue 3 向导界面，支持亮暗双主题、中英文切换、4 形态动态表单、
  7 方言防呆提示、Explore 代码预览、URL 分享与 CLI/cURL 一键复制。
- 新增 `cli/`（`create-mugsun`）动态元数据交互/非交互 CLI，内置 Zip-Slip
  双阶段安全解压与定制启动指引。
- 新增 `deploy/` 单容器只读部署编排、`prepare-archives.sh` 与 4 套钉死
  40 位 SHA 的 GitHub Actions 门禁工作流。

### Fixed

- 修正 `fullstack` 与 `backend` 生成的 `nextSteps` 及根 `README.md` 启动
  指引，由 `test-compile` 改为直接可运行的 `spring-boot:run` 命令。
- 将测试用 `mugsun.crypto.api-key` 占位符改为低熵全零 32 位 hex，避免触发
  gitleaks 误报，并修正 `repo-checks` 扫描脚本错误报告输出。
