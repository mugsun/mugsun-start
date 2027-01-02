# mugsun-start API & CLI 契约（v2.0.0）

本文档是 `server/`（Java 25 + Spring Boot 4.1.4 + Jackson 3.1.9）、`web/`（Vue 3 + TS）与 `cli/`（`create-mugsun`）并行开发与联调的唯一接口规范，配合 [`catalog/catalog.json`](../catalog/catalog.json) 单一真源使用。

---

## 1. 全局约定

- **默认监听地址**：`http://localhost:8090`（`MUGSUN_START_PORT` 覆盖）；Web 开发服务默认 `http://localhost:3093`。
- **JSON 编码**：所有 JSON 响应 `Content-Type: application/json;charset=UTF-8`，字段名严格使用 camelCase，由 Jackson 3（`tools.jackson.*`）序列化。
- **国际化**：服务端读取请求头 `Accept-Language`（`en` / `en-*` 返回英文，其余默认简体中文 `zh`），决定错误体 `message`、`details[].message` 的语言；双语结构字段（如 `name: { zh, en }`、`warnings[].message: { zh, en }`、`nextSteps: { zh, en }`）始终返回完整中英文对象。
- **请求追踪 `X-Request-Id`**：每个请求分配一个 26 位 ULID，并在**所有响应**（含 `200`、`304`、`4xx`、`429`、`5xx` 与 `/starter.zip`）响应头中返回 `X-Request-Id`。
- **CORS**：由 `MUGSUN_START_CORS_ORIGINS`（逗号分隔，默认 `http://localhost:3093`）控制，通过前置 `CorsFilter`（`HIGHEST_PRECEDENCE + 5`）包裹限流过滤器，暴露响应头 `Content-Disposition`、`ETag`、`X-Request-Id`、`Retry-After`、`Server-Timing`、`X-RateLimit-Limit`、`X-RateLimit-Remaining`。
- **安全与缓存头**：所有响应统一附带 `X-Content-Type-Options: nosniff`、`X-Frame-Options: DENY` 与 `Referrer-Policy: strict-origin-when-cross-origin`；单容器静态托管下 `index.html` 与 SPA 回退返回 `Cache-Control: no-cache`，`/assets/**` 返回 `Cache-Control: public, max-age=31536000, immutable`。
- **无状态**：服务端不依赖数据库、Redis 或 HTTP Session。

---

## 2. `GET /api/v1/metadata`

向导前端与 CLI 启动时拉取的完整元数据快照。数据直接映射自 `catalog/catalog.json`，并附加运行期源码源状态。

### 请求头

- 可选 `If-None-Match: "<etag>"`

### 响应头

- `Content-Type: application/json;charset=UTF-8`
- `ETag: "<32位十六进制SHA-256前缀>"`
- `Cache-Control: public, max-age=300`
- `X-Request-Id: <ULID>`

命中 `If-None-Match` 时返回 `304 Not Modified`（空响应体，保留 `ETag`、`Cache-Control`、`X-Request-Id`）。

### 响应体（`200 OK`）

顶层字段为 `catalog/catalog.json` 全部字段的直出加上运行期状态字段：

```json
{
  "schemaVersion": "1.0.0",
  "catalogVersion": "2.0.0",
  "sourceMode": "local",
  "sourcesReady": {
    "boot": true,
    "pc": true,
    "app": true
  },
  "platform": {
    "mugsunCoreVersion": "2.0.0",
    "springBootVersion": "4.1.4",
    "javaVersion": "25",
    "bootVersion": "2.0.0",
    "pcVersion": "2.0.0",
    "appVersion": "2.0.0",
    "jacksonVersion": "3.1.9",
    "nodeVersion": ">=22.13",
    "pnpmVersion": "11.28.2",
    "packaging": "jar",
    "language": "java",
    "configFormat": "yaml"
  },
  "projectTypes": [ "... 见 catalog/catalog.json ..." ],
  "futureExtensions": { "... 见 catalog/catalog.json ..." },
  "alwaysOnModules": [ "... 见 catalog/catalog.json ..." ],
  "modules": [ "... 见 catalog/catalog.json ..." ],
  "databases": [ "... 见 catalog/catalog.json ..." ],
  "starterCategories": [ "... 见 catalog/catalog.json ..." ],
  "starters": [ "... 见 catalog/catalog.json ..." ],
  "appOptions": { "... 见 catalog/catalog.json ..." },
  "deliveryOptions": [ "... 见 catalog/catalog.json ..." ],
  "infraServices": [ "... 见 catalog/catalog.json ..." ],
  "fields": { "... 见 catalog/catalog.json ..." },
  "defaults": { "... 见 catalog/catalog.json ..." },
  "docs": { "... 见 catalog/catalog.json ..." }
}
```

> 说明：`starter-service` 零外部源码依赖，无论 `sourcesReady` 各值真假均可生成；当请求 `fullstack` / `backend` / `mobile-app`（或 `includeApp=true`）且所需上游源未就绪时，服务端返回 `503 TEMPLATE_UNAVAILABLE`。

### 数据库能力矩阵

`databases[]` 保留所有旧字段及 `schemaVersion`。以下增量字段由目录提供。
旧客户端可忽略新字段，新客户端连接旧服务时应将缺失字段视为未知。

| id | xinchuang | localDocker | flywayMode | gis | aiVector | track | demoMode |
| --- | --- | --- | --- | --- | --- | --- | --- |
| postgresql | false | true | auto | native | native | native | native |
| mysql | false | true | auto | fallback | fallback | native | unsupported |
| dameng | true | false | plugin | fallback | fallback | external_required | unsupported |
| opengauss | true | false | manual | fallback | fallback | external_required | unsupported |
| kingbase | true | false | manual | fallback | fallback | external_required | unsupported |
| oracle | false | false | auto | fallback | fallback | external_required | unsupported |
| sqlserver | false | false | auto | fallback | fallback | external_required | unsupported |

- `xinchuang` 与 `localDocker` 为布尔值，分别表示信创方言与本地数据库容器支持。
- `flywayMode` 取 `auto`（自动迁移）、`plugin`（达梦插件）或 `manual`。
  手工模式关闭 Flyway，用 `scripts/init-db.sh` 调用 gsql 或 ksql，
  按归档中实际存在的版本顺序执行迁移，如 V1、V18、V19、V20、V21。
- 表末四列属于嵌套对象 `featureSupport`。GIS、AI 原生能力分别使用 PostGIS、
  pgvector。降级时使用 Java 空间计算（无 PostGIS MVT）或关键词、外置向量库。
  openGauss V1 跳过 gis_feature 且无 embedding 列。`external_required` 表示
  需单独的 PostgreSQL 或 MySQL 埋点库。演示模式仅 PostgreSQL 原生支持。
- CLI 对 metadata 与 healthz 的 `catalogVersion` 不一致或服务端低于 CLI 包版本
  输出双语环境对应的警告，版本提示本身不改变退出码。交付选项按目录 ID 回传布尔值。

---

## 3. 统一请求模型 `GenerateRequest`

`POST /api/v1/preview`、`POST /api/v1/preview/file`（`request` 子对象）、`POST /api/v1/generate/prepare`、`POST /api/v1/generate/overlay`、`GET /starter.zip` 与 `POST /starter.zip` 共用完全相同的请求语义与校验器。

### 3.1 JSON 结构

```json
{
  "projectType": "fullstack",
  "groupId": "com.acme",
  "artifactId": "acme-erp",
  "name": "acme-erp",
  "description": "Acme ERP Platform",
  "packageName": "com.acme.acme_erp",
  "bizPackage": "com.acme.erp",
  "version": "1.0.0-SNAPSHOT",
  "baseDir": "acme-erp",
  "database": "postgresql",
  "modules": ["gis", "ai"],
  "starters": [],
  "infraServices": ["minio", "powerjob"],
  "includeApp": false,
  "appOptions": {
    "appName": "Acme App",
    "appSlug": "acme-app",
    "adapter": "mugsun-boot",
    "apiBaseUrl": "https://api.acme.com",
    "wxAppId": "",
    "harmonyBundleName": "com.acme.app",
    "dcloudAppId": "",
    "companyName": "",
    "icpNumber": "",
    "contactEmail": "",
    "cleanDemo": false
  },
  "deliveryOptions": {
    "dockerCompose": true,
    "dockerfile": true,
    "githubCi": true
  }
}
```

### 3.2 字段说明与 Query / Form 映射表

所有字段均允许省略；未传时按 `catalog/catalog.json#defaults` 与下表推导规则补齐。

| JSON 路径 | 类型 | Query / Form 参数名（含别名） | 适用形态 | 默认值 / 推导规则 |
| --- | --- | --- | --- | --- |
| `projectType` | `string` | `projectType`（别名 `type`） | 全部 | `"fullstack"` |
| `groupId` | `string` | `groupId` | `fullstack`, `backend`, `starter-service` | `"com.example"`（`mobile-app` 忽略） |
| `artifactId` | `string` | `artifactId` | 全部 | `"mugsun-demo"`（`mobile-app` 未传时回落 `appOptions.appSlug`） |
| `name` | `string` | `name` | 全部 | 跟随 `artifactId`（`mobile-app` 跟随 `appOptions.appName`） |
| `description` | `string` | `description` | 全部 | 按 `Accept-Language` 取 `defaults.description` |
| `packageName` | `string` | `packageName` | `starter-service`, `fullstack`, `backend` | 未传或空白时推导为 `groupId + "." + artifactId.replace('-', '_').toLowerCase()` |
| `bizPackage` | `string` | `bizPackage` | `fullstack`, `backend` | 未传或空白时使用有效 `packageName`。显式值优先，用于 `<artifactId>-biz` 子模块与业务包扫描，框架核心包名保持不变。 |
| `version` | `string` | `version` | `fullstack`, `backend`, `starter-service` | 缺省、空串或纯空白均使用 `catalog.defaults.version` |
| `baseDir` | `string` | `baseDir` | 全部 | 省略、`null` 或 `""` 跟随 `artifactId`（`mobile-app` 未传 `artifactId` 时跟随 `appOptions.appSlug`） |
| `database` | `string` | `database`（别名 `db`） | `fullstack`, `backend`, `starter-service` | `"postgresql"` |
| `modules` | `string[]` | `modules`（逗号分隔或重复键） | `fullstack`, `backend` | `[]` |
| `starters` | `string[]` | `starters`（逗号分隔或重复键） | `starter-service` | 仅当 `projectType == "starter-service"` 且字段为 `null`/未传时默认 `["web","i18n","trace","observability","doc"]`；显式传 `[]` 允许仅带 `mugsun-core-tool` + `spring-boot-starter` |
| `infraServices` | `string[]` | `infraServices`（逗号分隔或重复键） | `fullstack`, `backend`, `starter-service` | `[]`（可选本地第三方容器：`minio` / `powerjob` / `observability` / `mailpit` 适用于 `fullstack`/`backend`，`nacos` 适用于选了 `cloud` Starter 的 `starter-service`；开启时要求 `deliveryOptions.dockerCompose == true`） |
| `includeApp` | `boolean` | `includeApp` | `fullstack`, `backend` | `false` |
| `appOptions.appName` | `string` | `appName` | `mobile-app` 或 `includeApp=true` | `"Mugsun App"` |
| `appOptions.appSlug` | `string` | `appSlug` | `mobile-app` 或 `includeApp=true` | `"mugsun-app"` |
| `appOptions.adapter` | `string` | `adapter` | `mobile-app` 或 `includeApp=true` | `"mugsun-boot"` |
| `appOptions.apiBaseUrl` | `string` | `apiBaseUrl`（兼容 `appOptions.apiBaseUrl`、`appApiBaseUrl`） | `mobile-app` 或 `includeApp=true` | 省略或 `null` 用 `"https://api.example.com"`，`""` 保留上游生产地址 |
| `appOptions.wxAppId` | `string` | `wxAppId` | `mobile-app` 或 `includeApp=true` | `""` |
| `appOptions.harmonyBundleName` | `string` | `harmonyBundleName` | `mobile-app` 或 `includeApp=true` | `""` |
| `appOptions.dcloudAppId` | `string` | `dcloudAppId` | `mobile-app` 或 `includeApp=true` | `""` |
| `appOptions.companyName` | `string` | `companyName` | `mobile-app` 或 `includeApp=true` | `""` |
| `appOptions.icpNumber` | `string` | `icpNumber` | `mobile-app` 或 `includeApp=true` | `""` |
| `appOptions.contactEmail` | `string` | `contactEmail` | `mobile-app` 或 `includeApp=true` | `""` |
| `appOptions.cleanDemo` | `boolean` | `cleanDemo` | `mobile-app` 或 `includeApp=true` | `false` |
| `deliveryOptions.dockerCompose` | `boolean` | `dockerCompose` | `fullstack`, `backend`, `starter-service` | `true` |
| `deliveryOptions.dockerfile` | `boolean` | `dockerfile` | `fullstack`, `backend`, `starter-service` | `true` |
| `deliveryOptions.githubCi` | `boolean` | `githubCi` | `fullstack`, `backend`, `starter-service` | `true` |

> **别名一致性规则**：若同一请求同时传了 `projectType` 与 `type` 且非空值不同（或同时传了 `database` 与 `db` 且非空值不同），拒绝并返回 `400 INVALID_PARAMETER`（`reason: "ambiguous"`）。

### 3.3 参数校验规则（服务端强制，前端/CLI 同源预检）

单行字段在去除首尾空白前拒绝所有 ASCII 控制字符（U+0000 至 U+001F 及 U+007F）。
跨端用例见 [validation-vectors.json](../catalog/validation-vectors.json)。每项 `request` 为完整 JSON 输入，
`valid` 标识应否通过，失败时检查 `field` 和 `reason`，成功时核对 `expected` 中列出的解析值与产物字段。

1. **`projectType`**：必须在 `catalog.projectTypes` 中存在；若命中 `status == "planned"`（如 `cloud`），返回 `400 UNSUPPORTED_OPTION`（`field: "projectType"`, `reason: "comingSoon"`）；若不存在，返回 `400 UNSUPPORTED_OPTION`（`reason: "unsupported"`）。
2. **坐标与标识字段**：
   - `groupId`（`mobile-app` 跳过）：必填，正则 `^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$`，长度 `<= 100`。
   - `artifactId`：非 `mobile-app` 必填，正则 `^[a-z][a-z0-9-]*$`，长度 `<= 50`。
   - `name`：必填，非纯空白，长度 `<= 50`，禁止控制字符。
   - `description`：长度 `<= 200`，禁止控制字符。
   - `version`：去除两端空白并补齐默认值后校验正则 `^[A-Za-z0-9][A-Za-z0-9._-]{0,49}$`。
   - `baseDir`：省略、`null` 或 `""` 时取最终 `artifactId`。其余值不裁剪空白，直接匹配正则 `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`，**强制拒绝**包含 `..`、`/`、`\`、`\0` 或以 `.` 开头的值（防目录穿越与 Zip-Slip）。
3. **Java 25 包名检查**（适用于 `packageName` 与非空 `bizPackage`）：
   - 先校验正则 `^[a-z_][a-z0-9_]*(\.[a-z_][a-z0-9_]*)*$` 与长度 `<= 120`；
   - 按 `.` 拆段，逐段校验 `SourceVersion.isKeyword(seg, SourceVersion.RELEASE_25)` 及字面量集合 `{"true", "false", "null"}`；命中返回 `400 INVALID_PARAMETER`（`reason: "keyword"`）。
   - 首段命中目录 `fields.packageName.prohibitedRootPackages` 或 `fields.bizPackage.prohibitedRootPackages` 时返回 `400 INVALID_PARAMETER`，`reason` 为 `prohibitedRootPackage`。当前拒绝 `java` 和 `java.*`，允许 `com.java.billing` 与 `javax.billing`。
   - 三种 Java 工程都校验显式或推导的 `packageName`，传入 `bizPackage` 也须通过此项检查。`in-t` 推导为合法的 `in_t`，`class` 会被拒绝。`mobile-app` 跳过 Java 包名校验。
   - 复现命令保留自定义的 `--package-name` / `packageName` 和非空的 `--biz-package` / `bizPackage`。例如 `shop-api` 指定 `packageName=com.acme.shop` 且业务包留空时，业务包为 `com.acme.shop`。
4. **`database`**：适用形态下必须属于 7 大方言枚举（`postgresql | mysql | dameng | opengauss | kingbase | oracle | sqlserver`），否则返回 `400 UNSUPPORTED_OPTION`。
5. **`modules`**：
   - 去重并 trim；若出现未在 `catalog.modules` 定义的 ID → `400 UNKNOWN_MODULE`（`field: "modules"`, `reason: "unknown"`）。
   - 若 `projectType` 的 `supportsModules == false` 且 `modules` 非空 → `400 OPTION_NOT_APPLICABLE`（`field: "modules"`, `reason: "notApplicable"`）。
6. **`starters`**：
   - 去重并 trim；若出现未在 `catalog.starters` 定义的 ID → `400 UNKNOWN_STARTER`（`field: "starters"`, `reason: "unknown"`）。
   - 若 `projectType` 的 `supportsStarters == false` 且 `starters` 非空 → `400 OPTION_NOT_APPLICABLE`（`field: "starters"`, `reason: "notApplicable"`）。
7. **`infraServices`**：
   - 去重并 trim；若出现未在 `catalog.infraServices` 定义的 ID → `400 UNKNOWN_INFRA_SERVICE`（`field: "infraServices"`, `reason: "unknown"`）。
   - 若 `projectType` 的 `supportsInfraServices == false`、某项 `projectTypes` 不包含当前 `projectType`、某项 `requiresStarters` 未全部包含于已选 `starters`、或 `deliveryOptions.dockerCompose == false` 且 `infraServices` 非空 → `400 OPTION_NOT_APPLICABLE`（`field: "infraServices"`, `reason: "notApplicable"`）。
8. **`includeApp` 与 `appOptions`**：
   - 若 `projectType` 的 `supportsAppAddon == false` 且 `includeApp == true` → `400 OPTION_NOT_APPLICABLE`（`field: "includeApp"`, `reason: "notApplicable"`）。
   - 当 `projectType == "mobile-app"` 或 `includeApp == true` 时校验 `appOptions`（与 `mugsun-app/scripts/init-app.mjs` 保持 100% 一致）：
     - `appName`：必填，长度 `<= 50`；
     - `appSlug`：必填，合并连续连字符并去掉末尾连字符前后均须符合正则 `^[a-z][a-z0-9-]{1,49}$`；
     - `adapter`：必填，枚举 `mugsun-boot | rest | mock`；
     - `apiBaseUrl` 省略或为 `null` 时采用目录默认值。显式 `""`（GET 的 `apiBaseUrl=`、CLI 的 `--app-api-url ''`）保留上游生产和分享地址。
       非空时长度不超过 200，限定 HTTP(S)、IPv4 或合法 DNS 名（含 localhost），端口可省略或为 1 至 65535。
       禁止空白、用户信息、查询及片段。按 URI 路径追加 `/api`，已有末段 `api` 时不重复追加。
     - `wxAppId`：非空时正则 `^wx[a-zA-Z0-9]{16}$`；
     - `harmonyBundleName`：非空时正则 `^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*){2,}$`，且**禁止以 `com.example.` 开头（不区分大小写）**，命中返回 `400 INVALID_PARAMETER`（`field: "appOptions.harmonyBundleName"`, `reason: "forbiddenPrefix"`）；
     - `dcloudAppId`：非空时正则 `^__UNI__[A-Za-z0-9]+$`；
     - `contactEmail`：非空时正则 `^[^\s@]+@[^\s@]+\.[^\s@]+$`。

### 3.4 冲突与非阻塞警告规则

下表规则**不阻断生成**，但在 `POST /api/v1/preview` 的 `warnings[]` 中结构化返回，并由生成器自动写入合理默认配置与生成的 `README.md` 提示中：

| 警告码 (`warnings[].code`) | 触发条件 | 级别 (`severity`) | 生成器自动处理 |
| --- | --- | --- | --- |
| `PC_LOCKFILE_MISSING` | `fullstack` 使用的本地 PC 快照缺少 `pnpm-lock.yaml` | `warning` | 在 README 提示补锁，CI 和镜像显式使用 `--no-frozen-lockfile`。发布模式缺锁或任何模式的锁文件校验失败均返回 `503 TEMPLATE_UNAVAILABLE` |
| `TRACK_UNSUPPORTED_DATABASE` | `modules` 含 `track` 且 `database` 不在 `{postgresql, mysql}` | `warning` | 保留 `mugsun-boot-track` 代码，在生成配置中默认写入 `MUGSUN_TRACK_ENABLED=false` 并注释说明如何通过 `TRACK_JDBC_URL` 指向独立 PG/MySQL 实例 |
| `FLYWAY_MANUAL_INIT_REQUIRED` | `projectType` 为 `fullstack`/`backend` 且 `database` 为 `opengauss` 或 `kingbase` | `warning` | 生成配置中写入 `spring.flyway.enabled=false`，并在 `nextSteps` 与 `README.md` 给出 `gsql`/`ksql` 基线导入命令 |
| `DIALECT_EXTENSION_FALLBACK` | 平台工程选中 `gis` 或 `ai` 且对应能力为 `fallback` | `info` | 只说明所选模块的降级。两者均降级时合并为一条双语提示 |
| `STARTER_DATABASE_TEST_H2` | `projectType == "starter-service"` 且 `starters` 含 `mybatis` 或 `test` | `info` | 自动补充测试期 `com.h2database:h2`（`scope=test`）与 `application-test.yml`，保证离线 `mvn test` 绿灯 |
| `STARTER_REDIS_DEV_FALLBACK` | `projectType == "starter-service"` 且 `starters` 含 `cache` | `info` | 测试类自动标注 `@ActiveProfiles("test")` 且 `application-test.yml` 置 `mugsun.cache.dev-fallback-mode=mock` |
| `STARTER_CLOUD_OFFLINE_TEST` | `projectType == "starter-service"` 且 `starters` 含 `cloud` | `info` | `application-test.yml` 自动关闭 Nacos 服务发现与 Sentinel，保证离线 `mvn test` 绿灯 |
| `POWERJOB_APP_INIT_REQUIRED` | `infraServices` 含 `powerjob` | `info` | 本地开发段（`!test & !prod`）开启 `powerjob.worker.enabled=true` 与 `allow-lazy-connect-server=true` 防止启动崩溃，并提示在 `http://127.0.0.1:7700` 或管理台「任务服务」登记同名应用 |
| `MINIO_ADMIN_ENABLE_REQUIRED` | `infraServices` 含 `minio` | `info` | Compose 自动拉起 RustFS（S3/MinIO 兼容）并建桶 `mugsun`，本地开发段（`!test & !prod`）预放行 `mugsun.oss.outbound.allow-hosts`，保持 `default-platform: local-plus-1` 不变并提示在管理台「存储配置」启用 |
| `OBSERVABILITY_MEMORY_NOTICE` | `infraServices` 含 `observability` | `info` | 提示 5 容器可观测套件约占 ~1.5 GB 内存、`MUGSUN_GRAFANA_PASSWORD` 由 `scripts/init-env.sh` 自动生成，且 Prometheus 抓取 `/actuator/prometheus` 需按 `prometheus.yml` 配置令牌 |

---

## 4. `POST /api/v1/preview`

根据 `GenerateRequest` 生成虚拟工程目录树、统计摘要、警告清单、后续步骤与一键复现命令（也支持 `GET /api/v1/preview?...` 走同一 Query 绑定以便调试）。受并发信号量保护与结果短缓存加速。

### 请求

- `Content-Type: application/json`
- Body：`GenerateRequest`

### 响应（`200 OK`）

```json
{
  "requestId": "01J8X9Z2K4M6N8P0Q2R4S6T8V0",
  "root": "acme-erp",
  "projectType": "fullstack",
  "truncated": false,
  "tree": [
    {
      "name": "backend",
      "path": "backend",
      "type": "dir",
      "children": [
        {
          "name": "pom.xml",
          "path": "backend/pom.xml",
          "type": "file",
          "size": 14320,
          "previewable": true,
          "keyFile": true,
          "language": "xml"
        }
      ]
    },
    {
      "name": "README.md",
      "path": "README.md",
      "type": "file",
      "size": 3120,
      "previewable": true,
      "keyFile": true,
      "language": "markdown"
    }
  ],
  "keyFiles": [
    "README.md",
    "docker-compose.yml",
    "backend/pom.xml",
    "backend/mugsun-boot-server/pom.xml",
    "frontend/package.json",
    "frontend/.env.development"
  ],
  "summary": {
    "fileCount": 1380,
    "dirCount": 195,
    "totalSizeBytes": 16842100,
    "estimatedZipBytes": 4520000,
    "projectType": "fullstack",
    "database": "postgresql",
    "modules": ["gis", "ai"],
    "starters": [],
    "infraServices": ["minio", "powerjob"],
    "includeApp": false
  },
  "warnings": [],
  "nextSteps": {
    "zh": [
      "unzip acme-erp.zip && cd acme-erp",
      "./scripts/init-env.sh && docker compose up -d",
      "set -a && source .env && set +a && cd backend && ./mvnw -pl mugsun-boot-server -am spring-boot:run",
      "cd frontend && pnpm install && pnpm dev"
    ],
    "en": [
      "unzip acme-erp.zip && cd acme-erp",
      "./scripts/init-env.sh && docker compose up -d",
      "set -a && source .env && set +a && cd backend && ./mvnw -pl mugsun-boot-server -am spring-boot:run",
      "cd frontend && pnpm install && pnpm dev"
    ]
  },
  "cliCommand": "npx create-mugsun acme-erp --type fullstack --group-id com.acme --artifact-id acme-erp --database postgresql --modules gis,ai",
  "curlCommand": "curl -fSL -o acme-erp.zip 'https://start.mugsun.com/starter.zip?type=fullstack&groupId=com.acme&artifactId=acme-erp&database=postgresql&modules=gis,ai'"
}
```

### 目录树节点约定

- **路径规范**：`path` 为相对工程根的 POSIX 路径（`/` 分隔，不含前导 `/`、不含顶层 `baseDir` 前缀）。
- **排序**：同级目录排在文件之前，同类按 `name` 的 UTF-8 字典序升序。
- **文件节点字段**：`name`, `path`, `type: "file"`, `size`（字节数）, `previewable`（文本文件且 `size <= 262144` 为 `true`，二进制文件为 `false`；超过 256 KiB 的文本文件可设为 `true` 并在读取时截断）, `keyFile`（是否关键预览入口）, `language`（语法高亮语言标识，如 `xml` / `java` / `yaml` / `json` / `typescript` / `vue` / `sql` / `markdown` / `dockerfile` / `bash` / `properties` / `plaintext`，二进制为 `null`）。
- **目录节点与 BFS 截断**：超过最大节点上限（默认 `5000`）时采用广度优先展开，未展开目录不返回 `children`，改为返回 `childCount: <直接子节点数>`，并置顶层 `truncated: true`。

---

## 5. `POST /api/v1/preview/file`

按 `GenerateRequest` 读取单个生成文件的文本内容，用于前端点击文件树或关键文件标签时实时查看代码。受并发信号量保护。

### 请求

- `Content-Type: application/json`

```json
{
  "request": {
    "projectType": "starter-service",
    "groupId": "com.acme",
    "artifactId": "order-service",
    "starters": ["web", "i18n", "mybatis", "doc"],
    "database": "postgresql"
  },
  "path": "pom.xml"
}
```

### 安全与上限校验

1. `request` 字段必须存在并通过第 3 节全量校验。
2. `path` 必填、非空、长度 `<= 512`；**拒绝**任何包含 `..`、`\`、`\0`、前导 `/`、控制字符或空段（`//`）的路径 → `400 INVALID_PARAMETER`（`field: "path"`, `reason: "invalidPath"`）。
3. 路径在生成的虚拟工程中不存在或指向目录 → `404 FILE_NOT_FOUND`。
4. **拒绝二进制文件**：按扩展名黑名单（`.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.ico`, `.pdf`, `.ttf`, `.otf`, `.woff`, `.woff2`, `.jar`, `.class`, `.zip`, `.gz`, `.tar`, `.exe`, `.dll`, `.so`, `.dylib`, `.wasm`, `.xdb`, `.p12`, `.jks` 等）及前 8 KiB 是否含 `0x00` 字节综合判定；命中返回 `400 BINARY_FILE_NOT_PREVIEWABLE`。
5. **单文件大小上限 256 KiB（`262,144` 字节）**：
   - 文本文件 `sizeBytes <= 262144`：返回完整 UTF-8 字符串，`truncated: false`；
   - 文本文件 `sizeBytes > 262144`：在不超过 `262,144` 字节的完整 UTF-8 字符边界处截断返回，`truncated: true`，`sizeBytes` 仍返回真实字节总大小。

### 响应（`200 OK`）

```json
{
  "requestId": "01J8X9Z2K4M6N8P0Q2R4S6T8V1",
  "path": "pom.xml",
  "language": "xml",
  "content": "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n...",
  "truncated": false,
  "sizeBytes": 4820
}
```

---

## 6. 静态分片、增量补丁与 ZIP 下载（`/api/v1/bundles/*`、`/api/v1/generate/*` & `/starter.zip`）

### 6.1 `POST /api/v1/generate/prepare`

下载前的轻量同步校验与预热端点：执行参数校验、内存建树与确定性 ZIP 预装配（动态条目压缩 + 静态预压缩条目直拷贝），将轻量 `PreparedZip` 缓存 30 秒，并返回带当前快照版本 `rev` 的规范化 `GET` 下载地址与精确字节大小，供浏览器直接触发原生下载条并提前弹出后续启动指引。

#### 请求

- `Content-Type: application/json`
- Body：`GenerateRequest`

#### 响应（`200 OK`）

- 响应头：`Content-Type: application/json;charset=UTF-8`、`Cache-Control: no-store`、`Server-Timing: build;dur=<ms>`、`X-Request-Id: <ULID>`

```json
{
  "requestId": "01J8X9Z2K4M6N8P0Q2R4S6T8V3",
  "downloadUrl": "/starter.zip?rev=88c9219d89e6&artifactId=acme-erp&groupId=com.acme",
  "filename": "acme-erp.zip",
  "sizeBytes": 5038041,
  "fileCount": 1719,
  "rev": "88c9219d89e6",
  "warnings": [],
  "nextSteps": {
    "zh": ["unzip acme-erp.zip && cd acme-erp"],
    "en": ["unzip acme-erp.zip && cd acme-erp"]
  },
  "cliCommand": "npx create-mugsun acme-erp --type fullstack --group-id com.acme --artifact-id acme-erp",
  "curlCommand": "curl -fSL -o acme-erp.zip 'https://start.mugsun.com/starter.zip?type=fullstack&groupId=com.acme&artifactId=acme-erp'"
}
```

> `downloadUrl` 以 `rev` 居首、其余非默认参数按 ASCII 升序稳定拼接，保证与 `POST /starter.zip` 产出 ZIP 100% 字节一致且利于边缘缓存命中。
> 修订号仅覆盖请求所需仓库。独立服务使用空集合，准备、补丁、下载及 ETag 缓存共用同一计算规则。

### 6.2 `GET /starter.zip` & `POST /starter.zip`

流式生成并下载确定性工程 ZIP 压缩包。构建信号量仅包裹内存建树与动态条目压缩阶段（热态 `<15 ms`），网络流写出移至独立下载流并发保护内执行。

#### 请求方式

| 方法 | `Content-Type` | 参数位置 |
| --- | --- | --- |
| `GET /starter.zip` | 无 | URL Query 参数（见 3.2 映射表；可选 `rev=<当前快照版本>` 启用不可变强缓存） |
| `POST /starter.zip` | `application/json` | JSON 请求体（`GenerateRequest`） |
| `POST /starter.zip` | `application/x-www-form-urlencoded` | 表单字段（同 Query 映射表） |

> `POST /starter.zip` 收到其它 `Content-Type`（如 `text/plain`、`multipart/form-data`）返回 `415 UNSUPPORTED_MEDIA_TYPE`。

#### 响应（`200 OK` / `304 Not Modified`）

- `Content-Type: application/zip`
- `Content-Length: <精确字节数>`（开写前已确定，浏览器可即时展示原生下载进度条）
- `Content-Disposition: attachment; filename="<baseDir>.zip"; filename*=UTF-8''<baseDir>.zip`
- `Server-Timing: build;dur=<ms>`
- `X-Request-Id: <ULID>`
- `X-Content-Type-Options: nosniff`
- **缓存与条件请求**：
  - `GET /starter.zip?rev=<currentRev>&...`（`rev` 匹配服务端当前快照版本）：返回 `Cache-Control: public, max-age=86400, immutable` 与 `ETag: "<ZIP SHA-256 hex>"`；当请求携带匹配的 `If-None-Match`（兼容强/弱 ETag 与 `*`）时返回 `304 Not Modified`（空响应体，保留 `ETag`、`Cache-Control`、`Server-Timing`、`X-Request-Id`）。
  - 无 `rev`、过期/不匹配 `rev` 或 `POST /starter.zip`：返回 `Cache-Control: no-store`（不带 `ETag`）。

#### 确定性与打包纪律

1. 所有条目统一位于 `<baseDir>/` 根目录下，使用 `/` 分隔符且严禁出现 `..` 或绝对路径。
2. 条目按 POSIX 路径升序写入 `ZipOutputStream`，使用固定时间戳 `2026-01-01T00:00:00Z`（epoch ms `1767225600000`），保证相同输入产出完全一致的字节流与 SHA-256。
3. 保留 POSIX 可执行权限位（`0755`）：`mvnw`、`*.sh`、`scripts/*.mjs` 等脚本解压后可直接执行。
4. 强制过滤上游脏目录/文件：`.git/`、`target/`、`node_modules/`、`dist/`、`.idea/`、`.DS_Store`、`config/application-local.yml`。
5. 不可变归档模式下预压缩静态条目并零解压直拷贝，结合确定性流式写出，不依赖持久临时目录；写流前出错返回标准 JSON 错误体（见第 8 节）。

### 6.3 `GET /api/v1/bundles/{repo}/{rev}.zip`

按仓库快照提供不可变静态基础分片 ZIP，供前端持久化缓存后在浏览器端与增量补丁原始字节拼接。

#### 路径参数

- `repo`：仅允许 `boot`、`pc`、`app`；其余值返回 `400 INVALID_PARAMETER`（`field: "repo"`, `reason: "unsupported"`）。
- `rev`：12 位小写十六进制快照修订号，且必须与包含该仓库的某个有效工程组合的当前 `rev` 一致；格式非法或已过期不匹配时返回 `404 FILE_NOT_FOUND`。

#### 响应（`200 OK` / `304 Not Modified`）

- `Content-Type: application/zip`
- `Content-Length: <精确字节数>`
- `Cache-Control: public, max-age=31536000, immutable`
- `ETag: "<分片 ZIP 64 位小写 SHA-256 hex>"`
- `Server-Timing: build;dur=<ms>`
- `X-Content-Type-Options: nosniff`
- `X-Request-Id: <ULID>`
- 携带匹配 `If-None-Match`（兼容强/弱 ETag 与 `*`）时返回 `304 Not Modified`（空响应体，保留 `ETag`、`Cache-Control`、`Server-Timing`、`X-Content-Type-Options` 与 `X-Request-Id`）。

> 分片仅剔除敏感文件与通用研发死文件，保留全部可选模块与方言文件；不可变归档模式下直接复用 `StaticZipEntryCache` 零重压直拷贝写出，仅占用独立下载流信号量（`max-concurrent-downloads=64`），不占用构建信号量。

### 6.4 `POST /api/v1/generate/overlay`

返回浏览器端本地秒拼所需的轻量增量补丁清单：仅包含按参数动态渲染或改写的文件（`overlayFiles`），以及应从静态基础分片原样保留的相对路径白名单（`keepEntries`）与分片引用元数据（`bundles`）。响应开启 HTTP gzip 压缩（`>= 1KB`）。

#### 请求

- `Content-Type: application/json`
- Body：`GenerateRequest`

#### 响应（`200 OK`）

- 响应头：`Content-Type: application/json;charset=UTF-8`、`Cache-Control: no-store`、`Server-Timing: build;dur=<ms>`、`X-Request-Id: <ULID>`（请求含 `Accept-Encoding: gzip` 时自动返回 `Content-Encoding: gzip`）。

```json
{
  "requestId": "01J8X9Z2K4M6N8P0Q2R4S6T8V4",
  "filename": "acme-erp.zip",
  "rootDir": "acme-erp",
  "rev": "c11551c5640c",
  "fallbackDownloadUrl": "/starter.zip?rev=c11551c5640c&artifactId=acme-erp&groupId=com.acme",
  "sizeBytes": 4792078,
  "fileCount": 1719,
  "warnings": [],
  "nextSteps": {
    "zh": ["unzip acme-erp.zip && cd acme-erp"],
    "en": ["unzip acme-erp.zip && cd acme-erp"]
  },
  "cliCommand": "npx create-mugsun acme-erp --type fullstack --group-id com.acme --artifact-id acme-erp",
  "curlCommand": "curl -fSL -o acme-erp.zip 'https://start.mugsun.com/starter.zip?type=fullstack&groupId=com.acme&artifactId=acme-erp'",
  "bundles": [
    {
      "id": "boot",
      "url": "/api/v1/bundles/boot/c11551c5640c.zip",
      "sha256": "<64位小写hex>",
      "sizeBytes": 4367446,
      "prefix": "backend"
    },
    {
      "id": "pc",
      "url": "/api/v1/bundles/pc/c11551c5640c.zip",
      "sha256": "<64位小写hex>",
      "sizeBytes": 2078692,
      "prefix": "frontend"
    }
  ],
  "keepEntries": {
    "boot": ["mvnw", "mugsun-boot-core/pom.xml"],
    "pc": ["src/main.ts"]
  },
  "overlayFiles": [
    {
      "path": "README.md",
      "contentBase64": "IyBhY21lLWVycAo=",
      "executable": false
    }
  ]
}
```

- `bundles[]`：本次形态所需分片列表（`starter-service` 返回空数组 `[]`、`keepEntries: {}`，无需拉取任何分片即可本地打包）；`prefix` 为分片在 `rootDir` 下的目录前缀（单仓工程为空串 `""`）。
- `keepEntries`：按仓库 ID 分组的相对路径白名单，前端 Web Worker 按此从缓存分片中直接拷贝原始压缩字节流并重定位至 `<rootDir>/<prefix>/<rel>`。
- `overlayFiles[]`：动态生成或改写文件列表（`path` 相对 `rootDir`，内容经 Base64 编码，`executable` 标明是否保留 POSIX `0755`）。
- `fallbackDownloadUrl`：规范化 `GET /starter.zip?rev=...` 地址；浏览器不支持 Cache API/Worker、分片校验失败或拉取异常时静默回退至该地址完成下载。

---

## 7. `GET /healthz`

轻量健康检查与运行期源状态探针（公开访问，不占用生成并发信号量）。

### 响应（`200 OK`；仅当 `status == "DOWN"` 时返回 `503 Service Unavailable`）

```json
{
  "status": "UP",
  "catalogVersion": "2.0.0",
  "mugsunCoreVersion": "2.0.0",
  "sourceMode": "local",
  "sources": {
    "boot": {
      "ready": true,
      "version": "2.0.0",
      "mode": "local",
      "provenance": { "origin": "local", "commit": "unknown", "tag": "", "sha256": "" }
    },
    "pc": {
      "ready": true,
      "version": "2.0.0",
      "mode": "local",
      "provenance": { "origin": "local", "commit": "unknown", "tag": "", "sha256": "" }
    },
    "app": {
      "ready": true,
      "version": "2.0.0",
      "mode": "local",
      "provenance": { "origin": "local", "commit": "unknown", "tag": "", "sha256": "" }
    }
  }
}
```

- `status` 取值：
  - `"UP"`：`catalog.json` 加载成功且 `boot` / `pc` / `app` 全部就绪；
  - `"DEGRADED"`（HTTP `200`）：`catalog.json` 加载成功（`starter-service` 可正常生成），但至少一个上游源码快照未就绪；
  - `"DOWN"`（HTTP `503`）：目录加载失败或核心服务不可用。
- `sourceMode` 取值：`"local"` | `"release"` | `"hybrid"`。
- 已就绪的 `sources.<repo>` 附带 `provenance`，含 `origin`、`commit`、`tag`、`sha256`。
  未就绪时省略 `provenance`。`version` 是 catalog 声明的模板版本。`mode` 仅说明加载方式。
  只有 `origin=release` 表示服务已按仓库独立配置核对模板版本、提交和实际归档摘要，
  标签为 `v<version>`。`local` 表示工作树或其归档声明，`pinned` 表示仅固定了内容摘要。
  后两者均不认证发布身份。缺失提交时返回
  `unknown`，无发布标签或归档时对应字段为空。快照 ZIP 的
  `SOURCE-MANIFEST.properties` 仅记录参与生成的仓库，核验方法见 README。

---

## 8. 统一错误响应与限流保护

### 8.1 错误响应体

所有 `4xx` / `5xx` 错误（含 Tomcat 容器层 400/404 与未捕获异常）均返回 `application/json;charset=UTF-8` 并附带 `X-Request-Id`：

```json
{
  "code": "INVALID_PARAMETER",
  "message": "部分参数格式不正确，请修正后重试",
  "requestId": "01J8X9Z2K4M6N8P0Q2R4S6T8V2",
  "timestamp": "2026-12-27T01:40:00Z",
  "details": [
    {
      "field": "packageName",
      "reason": "keyword",
      "message": "包名中不能包含 Java 关键字：class"
    }
  ]
}
```

- `details`：无字段级明细时返回空数组 `[]`（绝不省略或返回 `null`）。
- **防泄漏红线**：`message` 与 `details[].message` 必须来自受控中英文资源束，严禁拼接 Java 异常类名、堆栈信息、本机文件路径或上游仓库地址。

### 8.2 错误码枚举（`ErrorCode`）

| `code` | HTTP 状态 | 说明 |
| --- | ---: | --- |
| `INVALID_PARAMETER` | `400` | 参数格式、长度、Java 25 关键字、禁止前缀、路径非法或别名冲突 |
| `UNSUPPORTED_OPTION` | `400` | 不支持的 `projectType`（含 `planned`/`comingSoon`）、`database` 或 `adapter` |
| `UNKNOWN_MODULE` | `400` | `modules[]` 含未定义模块 ID |
| `UNKNOWN_STARTER` | `400` | `starters[]` 含未定义 Starter ID |
| `UNKNOWN_INFRA_SERVICE` | `400` | `infraServices[]` 含未定义本地容器服务 ID |
| `OPTION_NOT_APPLICABLE` | `400` | 选项不适用于当前 `projectType`（如给 `starter-service` 传 `modules`、`includeApp=true` 或未配 `cloud` 传 `nacos`） |
| `BINARY_FILE_NOT_PREVIEWABLE` | `400` | `POST /api/v1/preview/file` 请求了二进制文件 |
| `NOT_FOUND` | `404` | 接口路径不存在 |
| `FILE_NOT_FOUND` | `404` | `POST /api/v1/preview/file` 指定的 `path` 不存在/为目录，或分片 `rev` 非法/已过期 |
| `METHOD_NOT_ALLOWED` | `405` | HTTP 方法不支持 |
| `NOT_ACCEPTABLE` | `406` | `Accept` 无法满足 |
| `UNSUPPORTED_MEDIA_TYPE` | `415` | `Content-Type` 不支持 |
| `RATE_LIMITED` | `429` | 并发信号量排队超时或触发频控（必带 `Retry-After` 响应头） |
| `GENERATION_FAILED` | `500` | 生成过程内部失败（文案已脱敏） |
| `INTERNAL_ERROR` | `500` | 未预期服务端异常（文案已脱敏） |
| `TEMPLATE_UNAVAILABLE` | `503` | 所需上游源码快照（`boot`/`pc`/`app`）未就绪、拉取失败或未通过模板完整性校验 |

### 8.3 `details[].reason` 机器码枚举

`required` | `pattern` | `maxLength` | `keyword` | `prohibitedRootPackage` | `unsupported` | `comingSoon` | `unknown` | `notApplicable` | `forbiddenPrefix` | `invalidPath` | `ambiguous` | `invalid`

### 8.4 429 并发与单 IP 频控约定

- **单 IP 频次限流（`IpRateLimitFilter`，`HIGHEST_PRECEDENCE + 10`）**：
  - 仅保护动态回源接口，跳过 `/`、`/healthz`、`/api/v1/metadata` 与 `/api/v1/bundles/**`；路由匹配前剥离矩阵参数（`;...`）与尾部 `/` 防绕过。
  - 默认 60 秒固定窗口分三桶独立计次：`gen`（`/starter.zip`、`/api/v1/generate/*`，默认 `20`/分）、`preview`（`/api/v1/preview`，默认 `60`/分）、`preview-file`（`/api/v1/preview/file`，默认 `240`/分），并在受限端点响应中返回 `X-RateLimit-Limit` 与 `X-RateLimit-Remaining`。
  - 仅当 `remoteAddr` 命中受信任代理 CIDR（默认回环与 RFC1918 私网段，通过 `mugsun.start.rate-limit.trusted-proxies` 配置）时采信 `X-Mugsun-Client-IP`；IPv6 按 `/64` 归并防同网段轮换；Caffeine 桶表有界（默认 20,000 条）。
  - `CorsFilter` 注册在 `HIGHEST_PRECEDENCE + 5`，确保跨域 `429` 短路响应仍携带 `Access-Control-Allow-Origin` 与 `Access-Control-Expose-Headers: Retry-After, ...`，且直接按 `Accept-Language` 返回中英文文案。
- **并发信号量保护（`GenerationGuard`）**：
  - `/api/v1/preview`、`/api/v1/preview/file`（缓存未命中时）、`/api/v1/generate/prepare`、`/api/v1/generate/overlay` 与 `/starter.zip` 的内存构建阶段共享公平构建信号量（默认并发数 `4`，最大等待 `2s`，可配置）；`/starter.zip` 与 `/api/v1/bundles/{repo}/{rev}.zip` 的网络流写出独立受宽松下载流信号量保护（默认并发数 `64`），避免慢速客户端阻塞全站构建与预览。
- 触发频控或并发保护时均返回 `429 Too Many Requests`，必带：
  - `Retry-After: <正整数秒>`（频控为当前窗口剩余秒数，并发保护默认 `5`）
  - `X-Request-Id: <ULID>`
  - JSON 体 `code: "RATE_LIMITED"`。
- 前端与 CLI 读取 `Retry-After` 展示冷却倒计时或按退避重试。

---

## 9. CLI（`create-mugsun`）命令与参数映射表

CLI 为无模板副本的薄 TypeScript 客户端：启动时请求 `GET <server>/api/v1/metadata` 动态加载可用选项；交互模式下按 `projectType` 动态引导提问，确认后调用 `POST <server>/starter.zip`（`Content-Type: application/json`）下载并带 Zip-Slip 防护解压到目标目录。

### 基本用法

```bash
# 交互式向导（默认）
npx create-mugsun [target-dir]

# 非交互脚本模式
npx create-mugsun acme-erp \
  --type fullstack \
  --group-id com.acme \
  --artifact-id acme-erp \
  --database postgresql \
  --modules gis,ai \
  --yes
```

### 完整参数映射表

| CLI 参数 | 简写 | 类型 | 映射到 `GenerateRequest` / 行为 | 说明 |
| --- | --- | --- | --- | --- |
| `[target-dir]` | 位置参数 | `string` | 本地解压目录；未传 `--artifact-id` / `--base-dir` 时自动推导出 `artifactId` 与 `baseDir` | 默认取最终 `baseDir` |
| `--type <id>` | `-t` | `string` | `projectType` | `fullstack \| backend \| starter-service \| mobile-app` |
| `--group-id <g>` | `-g` | `string` | `groupId` | Maven `groupId` |
| `--artifact-id <a>` | `-a` | `string` | `artifactId` | Maven `artifactId` |
| `--name <n>` | `-n` | `string` | `name` | 项目展示名 |
| `--description <d>` | — | `string` | `description` | 项目简介 |
| `--package-name <p>` | `-p` | `string` | `packageName` | Java 基础包名（三种 Java 工程均生效，业务包缺省时沿用此值） |
| `--biz-package <p>` | — | `string` | `bizPackage` | 业务扩展包名（`fullstack`/`backend` 可选） |
| `--version-str <v>` | — | `string` | `version` | 初始版本号（避免与 CLI 自身的 `--version` / `-V` 冲突） |
| `--base-dir <dir>` | — | `string` | `baseDir` | ZIP 顶层目录名 |
| `--database <db>` | `-d` | `string` | `database` | 7 大数据库方言 ID |
| `--modules <list>` | `-m` | `string` | `modules[]` | 逗号分隔（如 `gis,ai`），支持多次传入 |
| `--starters <list>` | `-s` | `string` | `starters[]` | 逗号分隔（如 `web,i18n,mybatis`），支持多次传入 |
| `--infra <list>` | — | `string` | `infraServices[]` | 逗号分隔可选本地容器（如 `minio,powerjob`），支持多次传入；别名 `--infra-services` |
| `--include-app` | — | `boolean` | `includeApp` | 仅 `fullstack` / `backend` 可用，附带 `mugsun-app` |
| `--app-name <n>` | — | `string` | `appOptions.appName` | 移动端应用展示名 |
| `--app-slug <slug>` | — | `string` | `appOptions.appSlug` | 移动端工程 slug |
| `--app-adapter <a>` | — | `string` | `appOptions.adapter` | `mugsun-boot \| rest \| mock` |
| `--app-api-url <u>` | — | `string` | `appOptions.apiBaseUrl` | 移动端生产接口地址，显式空字符串保留上游值 |
| `--wx-appid <id>` | — | `string` | `appOptions.wxAppId` | 微信小程序 AppID |
| `--harmony-bundle <b>` | — | `string` | `appOptions.harmonyBundleName` | 鸿蒙 `bundleName`（禁 `com.example.*`） |
| `--dcloud-appid <id>` | — | `string` | `appOptions.dcloudAppId` | DCloud AppID |
| `--company <name>` | — | `string` | `appOptions.companyName` | 合规运营主体名称 |
| `--icp <no>` | — | `string` | `appOptions.icpNumber` | ICP 备案号 |
| `--email <mail>` | — | `string` | `appOptions.contactEmail` | 合规联系邮箱 |
| `--clean-demo` | — | `boolean` | `appOptions.cleanDemo` | 清理移动端示例白名单域名 |
| `--backend-port <p>` | — | `number` | `backendPort` | 定制后端默认端口（1–65535） |
| `--frontend-port <p>` | — | `number` | `frontendPort` | 定制前端默认端口（1–65535） |
| `--no-docker-compose` | — | `boolean` | `deliveryOptions.dockerCompose = false` | 禁用 Docker Compose 文件生成（别名 `--no-compose`） |
| `--no-dockerfile` | — | `boolean` | `deliveryOptions.dockerfile = false` | 禁用 Dockerfile 生成 |
| `--no-github-ci` | — | `boolean` | `deliveryOptions.githubCi = false` | 禁用 GitHub Actions CI 生成（别名 `--no-ci`） |
| `--endpoint <url>` | — | `string` | CLI 运行参数（不发服务端） | 生成服务地址（别名 `--server`），默认 `MUGSUN_START_ENDPOINT` / `MUGSUN_START_URL` 或 `https://start.mugsun.com` |
| `--lang <zh\|en>` | — | `string` | `Accept-Language` 请求头 | CLI 界面与服务端响应语言，默认按系统 `LANG` 推断 |
| `--dry-run` | — | `boolean` | 仅调用 `POST /api/v1/preview` 打印树、摘要与警告，不下载解压 | 预览模式 |
| `--yes` | `-y` | `boolean` | 跳过交互提问，未传项使用元数据默认值 | 非交互模式 |
| `--force` | `-f` | `boolean` | 允许解压到非空目标目录 | 默认目标目录非空时报错退出 |
| `--help` | `-h` | `boolean` | 打印帮助信息 | — |
| `--version` | `-V` | `boolean` | 打印 CLI 版本号 | — |

### CLI 安全与退出码约定

- **Zip-Slip 防护**：解压每个 ZIP 条目时必须将目标路径 `path.resolve(outDir, entryPath)` 后校验其严格位于 `outDir + path.sep` 之内，拒绝绝对路径、符号链接与 `..` 逃逸。
- **权限恢复**：从 ZIP external attributes 恢复 POSIX `0755` 可执行位（使 `./mvnw` 开箱可执行）。
- **退出码**：`0` 成功；`1` 运行时/网络/服务端错误；`2` 参数校验失败或目标目录冲突；`130` 用户 Ctrl+C 中断。
