# mugsun-start

[English](./README_EN.md) | [在线使用](https://start.mugsun.com) | [管理后台演示](https://demo.mugsun.com) | [文档](https://mugsun.com/start/) | [Gitee 镜像](https://gitee.com/mugsun/mugsun-start) | [接口契约](./docs/api-contract.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](./LICENSE)
[![JDK 25](https://img.shields.io/badge/JDK-25%2B-ED8B00.svg)](#本地运行)
[![Spring Boot 4.1.4](https://img.shields.io/badge/Spring%20Boot-4.1.4-6DB33F.svg)](#架构与目录)

Mugsun 开源生态的官方项目脚手架生成器（[start.mugsun.com](https://start.mugsun.com)）。选择工程形态、可选模块、数据库方言或 `mugsun-core` Starter，实时预览目录树与关键源码，一键下载确定性 ZIP 或通过 CLI 初始化可编译运行的工程。

## 支持的工程形态

| 形态 ID | 名称 | 说明 |
| --- | --- | --- |
| `fullstack` | 全栈平台（默认） | 基于 `mugsun-boot 2.0.0` + `mugsun-pc 2.0.0` 裁剪并配置，支持可选附带 `mugsun-app` 移动端与业务扩展包 |
| `backend` | 单体后端 | 基于 `mugsun-boot 2.0.0` 的模块化企业级后端，按需裁剪 GIS / 埋点 / AI，支持可选附带 `mugsun-app` |
| `starter-service` | 独立业务服务 | 基于 Maven Central `com.mugsun:mugsun-bom:2.0.0` 从零构建独立 Spring Boot 4 业务服务，按需勾选 17 个 Starter |
| `mobile-app` | 跨端移动应用 | 基于 `mugsun-app 2.0.0`（uni-app x 蒸汽模式）预初始化的五端工程，对齐 `init-app.mjs` 全量参数 |

> `cloud`（`mugsun-cloud` 自治领域微服务套件：6 核心必选 + 4 可选服务、默认 8 物理分库、Transactional Outbox、Cell 单元化与 K8s 极简 Profile，零 `src/boot/` 拷贝）已在 `catalog/catalog.json` 中预留为 `planned` 扩展位。

## 核心特性

- **零 Spring Initializr，自举 Spring Boot 4 + Jackson 3**：生成服务基于 JDK 25、Spring Boot `4.1.4`、Jackson `3.1.9`（`tools.jackson.*`）与 Maven Central `com.mugsun:mugsun-bom:2.0.0` 构建，无状态、零数据库依赖。
- **单一真源（Single Source of Truth）**：所有平台版本、工程形态、可选模块裁剪规则、7 大数据库方言、17 个 Starter 与 5 项可选本地容器服务统一声明在 [`catalog/catalog.json`](./catalog/catalog.json)（v2.0.0），由服务端、Web 规格单与 CLI 共享。
- **7 大数据库方言与可选本地容器编排**：支持 PostgreSQL 16、MySQL 8.4、达梦 DM8、openGauss 6、人大金仓 KingbaseES 9、Oracle 23 与 SQL Server 2022；按需勾选 RustFS（S3/MinIO 兼容）、PowerJob 5.1、可观测 5 件套、Mailpit 或 Nacos 3，生成 `!test & !prod` 隔离配置与幂等 `scripts/init-env.sh` 零弱口令初始化脚本。
- **官网同源瑞士规格单与全画幅工程检视器**：与 [`mugsun.com`](https://mugsun.com/) 共用官方朝阳标识与三色体系（纯白/暖石/墨黑与暗黑曜石/琥珀金，无蓝灰卡片墙），一屏双栏细线完成配置；通过全画幅检视器实时查看 `POST /api/v1/preview` 与缓存加速的 `POST /api/v1/preview/file` 语法高亮源码、左栏金线差异、启动步骤、本地服务入口及 CLI/分享链接。
- **浏览器端秒拼 + 三端一致**：支持 Web Worker 零重压分片拼接（`/api/v1/bundles/*` + `/api/v1/generate/overlay`）、原生下载预热（`/api/v1/generate/prepare`）、单 IP 频控保护，以及 Web、`curl /starter.zip`、`npx create-mugsun` 三端一致契约。

## 架构与目录

| 路径 | 内容 |
| --- | --- |
| [`catalog/catalog.json`](./catalog/catalog.json) | 声明式元数据单一真源（v2.0.0） |
| [`docs/api-contract.md`](./docs/api-contract.md) | HTTP API、请求校验、错误规范与 CLI 参数映射契约 |
| `server/` | Java 25 + Spring Boot 4.1.4 无状态生成服务（默认 `:8090`） |
| `web/` | Vue 3 + TypeScript 瑞士印刷工程规格单与全画幅检视器（官网同源三色朝阳体系，开发默认 `:3093`） |
| `cli/` | TypeScript 薄客户端 `create-mugsun`（动态消费 `/api/v1/metadata` 并解压 `/starter.zip`） |
| `deploy/` | 非 root 只读单容器 `Dockerfile`、`docker-compose.yml` 与上游归档打包脚本 |

## API 速览

| 接口 | 说明 |
| --- | --- |
| `GET /api/v1/metadata` | 返回 `catalog.json` 全量元数据与 `sourcesReady` 状态，支持 `ETag` / `304` |
| `POST /api/v1/preview` | 返回工程目录树、统计摘要、警告清单、下一步命令与 CLI / `curl` 命令（并预热关键文件缓存） |
| `POST /api/v1/preview/file` | 预览单个文本源码文件内容（上限 256 KiB，拒绝二进制与路径穿越，独立 240 次/分限流桶） |
| `POST /api/v1/generate/prepare` | 参数校验与 ZIP 预热，返回规范化 `GET /starter.zip?rev=...` 下载地址与精确字节数 |
| `POST /api/v1/generate/overlay` | 返回浏览器 Web Worker 本地秒拼所需的轻量增量补丁与保留条目白名单 |
| `GET /api/v1/bundles/{repo}/{rev}.zip` | 不可变上游静态基础分片（`Cache-Control: public, max-age=31536000, immutable`） |
| `GET /starter.zip`、`POST /starter.zip` | 流式生成并返回确定性 ZIP（支持 Query、JSON 与表单提交） |
| `GET /healthz` | 返回服务健康状态、目录版本与上游快照就绪情况 |

完整请求/响应格式、错误码与校验规则见 [`docs/api-contract.md`](./docs/api-contract.md)。

## 在线使用

直接访问 **[start.mugsun.com](https://start.mugsun.com)** 使用在线向导，支持四类工程形态、七大数据库方言、目录与源码实时预览及确定性 ZIP 下载。

也可以通过 `curl` 直接从线上服务下载工程包或检查健康状态：

```bash
# 下载独立业务服务
curl -fSL -o demo-service.zip \
  'https://start.mugsun.com/starter.zip?type=starter-service&artifactId=demo-service&starters=web,i18n,trace,doc'

# 下载全栈平台（PostgreSQL 16 + AI 模块 + RustFS 对象存储与 PowerJob 调度）
curl -fSL -o acme-erp.zip \
  'https://start.mugsun.com/starter.zip?type=fullstack&groupId=com.acme&artifactId=acme-erp&database=postgresql&modules=ai&infraServices=minio,powerjob'

# 解压后一键初始化随机口令并启动本地依赖容器
unzip acme-erp.zip && cd acme-erp && ./scripts/init-env.sh && docker compose up -d

# 检查线上服务状态
curl -fsS https://start.mugsun.com/healthz
```

## 本地运行

### 1. 启动生成服务（JDK 25）

```bash
cd server
./mvnw spring-boot:run
```

默认监听 `8090` 端口（可通过 `MUGSUN_START_PORT` 修改）。下载一个独立业务服务示例：

```bash
curl -fSL -o demo-service.zip \
  'http://localhost:8090/starter.zip?type=starter-service&artifactId=demo-service&starters=web,i18n,trace,doc'
```

### 2. 启动 Web 向导（Node.js 22+ & pnpm 11+）

```bash
cd web
pnpm install
pnpm dev
```

浏览器打开 <http://localhost:3093>。在 `web/.env.local` 中设置 `VITE_API_BASE=http://localhost:8090` 即可连接本机生成服务。

### 3. 使用 CLI（`create-mugsun`）

```bash
# 源码构建薄客户端（默认直连 https://start.mugsun.com）
cd cli && pnpm install && pnpm build
node dist/cli.js my-app --type fullstack --database postgresql --modules ai --infra minio,powerjob --yes

# 指向本地或自托管生成服务（--endpoint，兼容旧别名 --server）
node dist/cli.js my-app --type starter-service --starters web,i18n,trace,doc --endpoint http://localhost:8090 --yes
```

<details>
<summary>中国大陆网络加速（可选）</summary>

- **源码克隆**：可将仓库地址替换为 Gitee 镜像 `https://gitee.com/mugsun/mugsun-start.git`。
- **Maven Wrapper（`server/`）**：首次 `./mvnw` 下载 Maven 分发包较慢时，可指定阿里云公共仓库镜像：
  ```bash
  MVNW_REPOURL=https://maven.aliyun.com/repository/public ./mvnw spring-boot:run
  ```
- **前端与 CLI 依赖（`web/`、`cli/`）**：复制对应目录下的 `.npmrc.cn.example` 为 `.npmrc`（使用 `https://registry.npmmirror.com`，切勿提交 `.npmrc`）；运行 Playwright E2E 时可加 `PLAYWRIGHT_DOWNLOAD_HOST=https://npmmirror.com/mirrors/playwright`。

</details>

## 核对交付物

- 解压后在含后端的目录运行 `docker build .`，组合工程可直接在根目录运行
  `docker build backend` 和 `docker build frontend`。前端锁文件随模块同步裁剪。
- 进入移动应用目录，运行 `npm run check:all`。七套技能按
  [交付清单](server/src/main/resources/app-skills.txt)与 Uni-Agent 镜像核对。
  若模板仓库自带 `unpackage/res/icons/` 5 尺寸纯 RGB 图标则原样保留；仅旧归档缺失时
  降级由模板启动图缩放生成至 `nativeResources/icons/`，上架前可用
  `npm run gen:icons -- --src ./brand-1024.png` 替换为正式品牌图标。
  独立移动包缺少后端时可以跳过契约检查。组合包始终检查本包的 `../backend`，
  仅排除未选 Track 和 AI 的默认调用。主适配器必须存在且提供有效调用，
  其余字典、上传调用和主适配器调用都须匹配。所有模式缺失技能或镜像不一致时均未就绪。
- `deploy/prepare-archives.sh` 为每个归档写入同名 `.manifest` 和 `.sha256`。
  整批校验完成后原子切换 `current` 到 `.releases/<批次>/`，旧批次保留给在途请求。
  将输出根目录整体只读挂载，勿只挂载解析后的链接目标。没有 `current` 时兼容旧平铺目录。
  `--only` 定义整批内容，未选仓库不会从上一批补齐。并发发布会立即失败。
  如遇断电残留 `.prepare.lock`，核对其中的 PID 并确认无发布进程后再清理。
  旧批次请在所有读者完成后离线回收。
  发布模式用 Git 解析标签并按提交下载。工作树归档不声明发布标签，
  其中 HEAD 仅用于定位基线，非 Git 目录标为 `unknown`。将三份文件一起部署，
  服务端按仓名、目录版本、模板版本、来源和归档摘要校验。无来源清单且未配置
  下述可信发布映射时，须在部署环境显式配置对应的 `MUGSUN_START_SOURCE_BOOT_SHA256`、
  `MUGSUN_START_SOURCE_PC_SHA256` 或 `MUGSUN_START_SOURCE_APP_SHA256`。
- **认证发布来源**。打包机与服务端均须从独立审核的发布记录为每个交付仓配置
  `MUGSUN_START_SOURCE_BOOT_TRUSTED_RELEASE`、`MUGSUN_START_SOURCE_PC_TRUSTED_RELEASE`
  或 `MUGSUN_START_SOURCE_APP_TRUSTED_RELEASE`，格式为
  `<catalog 中该仓的版本>:<完整小写提交 ID>:<压缩包小写 SHA-256>`。请将映射保存在独立的部署配置中，
  不要从待验证的归档、同目录清单或校验和自动填入。更新模板时同步轮换映射。
  `--mode release` 先核对标签指向的提交，下载后再核对摘要，全部通过才发布。
  服务拒绝无独立映射的 release 声明，也拒绝将已固定的发布来源改为 local。
  无清单的直链可直接按完整映射验明来源。仅固定摘要的归档标为 `pinned`，
  工作树和工作树归档标为 `local`，二者均不表示已认证的发布来源。
  可运行 `bash deploy/test-prepare-archives.sh` 离线验证打包和异常清理。
- 含快照的 ZIP 根目录提供 `SOURCE-MANIFEST.properties`。用
  `shasum -a 256 <归档文件>` 核对 `archiveSha256`，再对照可信发布记录的提交和标签。
  生成、分片和下载缓存共用按请求固定的快照。直接读取本地目录时，
  `treeSha256` 按过滤后相对路径升序计算，对每项依次输入 UTF-8 路径、NUL、
  可执行标记（1 或 0）、NUL、十进制字节数、NUL 和原始文件字节。

### 生成工程验证

在 `server/` 运行 `./mvnw -B -ntp verify`，Failsafe 会用生成的 Maven Wrapper
实际构建九组独立服务。仅验证此矩阵可加 `-Dit.test=GeneratedProjectBuildIT#starter`。
同级上游仓库存在时会自动执行对应的后端、PC 和移动端检查，产物只写到临时目录。
可用 `-Dmugsun.start.upstreamRoot=<目录>` 指定三个上游仓库的共同父目录。

`-Prelease-gate` 默认同时启用 `mugsun.start.requireUpstream=true` 和
`mugsun.start.checkPnpm=true`。缺少所需上游仓库时验证会失败。PC 的 8 种裁剪组合
都会实际运行 `pnpm install --frozen-lockfile --ignore-scripts --prefer-offline`，
检查依赖已安装且锁文件未变，并在空模块组合中验证修改依赖清单后冻结安装会失败。
离线时可加 `-Dmugsun.start.checkPnpm=false` 跳过安装，仍会检查上游仓库。

每周和手动触发的 server-ci 按目录版本检出上游标签，默认使用当前 GitHub 仓库所有者，
可通过仓库变量 `MUGSUN_UPSTREAM_OWNER` 指定上游组织。`release-gate` 的 `pc` 任务
按 `catalog/catalog.json` 中的 `platform.pnpmVersion` 安装精确版本的 pnpm。

## 相关仓库

| 仓库 | 版本 | 说明 |
| --- | --- | --- |
| [mugsun-core](https://github.com/mugsun/mugsun-core) | `v2.0.0` | Maven Central 公共基座（JDK 25 BOM + 核心工具 + 17 个 Spring Boot 4 Starter，含 `mugsun-starter-datasource`） |
| [mugsun-boot](https://github.com/mugsun/mugsun-boot) | `v2.0.0` | Spring Boot 4 + JDK 25 模块化单体后端（6 套单基线方言 + 可插拔 GIS / 埋点 / AI） |
| [mugsun-pc](https://github.com/mugsun/mugsun-pc) | `v2.0.0` | Vue 3.5 + Vite 7 + Element Plus 管理后台 |
| `mugsun-app`（暂未公开） | `v2.0.0` | uni-app x 蒸汽模式跨端移动应用框架（[文档](https://mugsun.com/app/)） |
| [mugsun-docs](https://github.com/mugsun/mugsun-docs) | `v2.0.0` | 中英文文档站 [mugsun.com](https://mugsun.com/) |

## 许可

本项目采用 [MIT](./LICENSE) 协议开源。
