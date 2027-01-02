# mugsun-start

[Open generator](https://start.mugsun.com) · [中文](./README.md) · [Docs](https://mugsun.com/en/start/) · [API contract](./docs/api-contract.md) · [Release and rollback](./docs/release-runbook.md)

Choose a project type, modules and database. Preview the source and download a ZIP or create the project with the CLI.
Version 2.0.0 uses JDK 25, Spring Boot 4.1.4 and Mugsun Core 2.0.0.

```bash
npx create-mugsun demo-service --type starter-service --starters web --yes
```

## Supported Project Types

| Type | Use case |
| --- | --- |
| `fullstack` (default) | Backend and admin frontend with an optional mobile app |
| `backend` | Modular backend with optional GIS, analytics, AI and mobile app |
| `starter-service` | Standalone service with a choice of 17 starters, no upstream source required |
| `mobile-app` | Independent cross-platform uni-app x project |

The [capability matrix](./docs/api-contract.md#数据库能力矩阵) lists migrations and feature support for seven databases.
`cloud` is planned. [Admin demo](https://demo.mugsun.com) · [Gitee mirror](https://gitee.com/mugsun/mugsun-start)

## Layout

| Path | Contents |
| --- | --- |
| [`catalog/catalog.json`](./catalog/catalog.json) | Declarative metadata single source of truth (`v2.0.0`) |
| [`docs/api-contract.md`](./docs/api-contract.md) | Exact HTTP API, validation, error envelope, and CLI mapping contract |
| `server/` | Java 25 + Spring Boot 4.1.4 stateless generator service (default `:8090`) |
| `web/` | Vue 3 + TypeScript Swiss Editorial Specification Sheet & Full-Canvas Inspector (default dev `:3093`) |
| `cli/` | Thin TypeScript CLI `create-mugsun` consuming `/api/v1/metadata` and `/starter.zip` |
| `deploy/` | Non-root read-only single-container `Dockerfile`, `docker-compose.yml`, and upstream archive packager |

## API Overview

| Endpoint | Description |
| --- | --- |
| `GET /api/v1/metadata` | Returns full `catalog.json` metadata plus `sourcesReady` status with `ETag` / `304` support |
| `POST /api/v1/preview` | Returns generated directory tree, summary, warnings, next steps, and CLI / `curl` commands (pre-warming key files) |
| `POST /api/v1/preview/file` | Previews a single text file (up to 256 KiB; rejects binaries and path traversal; dedicated 240/min bucket) |
| `POST /api/v1/generate/prepare` | Validates and prepares a deterministic ZIP, returning a canonical `GET /starter.zip?rev=...` URL and exact byte size |
| `POST /api/v1/generate/overlay` | Returns dynamic overlay files and keep-entry whitelists for browser Web Worker ZIP splicing |
| `GET /api/v1/bundles/{repo}/{rev}.zip` | Immutable upstream static base bundle (`Cache-Control: public, max-age=31536000, immutable`) |
| `GET /starter.zip`, `POST /starter.zip` | Streams a deterministic project ZIP archive (Query, JSON, and form-urlencoded) |
| `GET /healthz` | Returns service health, catalog version, and upstream snapshot readiness |

See [`docs/api-contract.md`](./docs/api-contract.md) for complete schemas, error codes, and validation rules.

## Use Online

Open **[start.mugsun.com](https://start.mugsun.com)** directly to generate projects across all four active project types and seven database dialects with live source preview and deterministic ZIP downloads.

You can also download archives or check service status via `curl`:

```bash
# Download a standalone service
curl -fSL -o demo-service.zip \
  'https://start.mugsun.com/starter.zip?type=starter-service&artifactId=demo-service&starters=web,i18n,trace,doc'

# Download a full-stack workspace (PostgreSQL 16 + AI module + RustFS S3 & PowerJob)
curl -fSL -o acme-erp.zip \
  'https://start.mugsun.com/starter.zip?type=fullstack&groupId=com.acme&artifactId=acme-erp&database=postgresql&modules=ai&infraServices=minio,powerjob'

# Extract, bootstrap random local secrets, and launch containers
unzip acme-erp.zip && cd acme-erp && ./scripts/init-env.sh && docker compose up -d

# Check live service status
curl -fsS https://start.mugsun.com/healthz
```

## Run Locally

### 1. Start the generator service (JDK 25)

```bash
cd server
./mvnw spring-boot:run
```

Listens on port `8090` (`MUGSUN_START_PORT` to override). Example `curl` download:

```bash
curl -fSL -o demo-service.zip \
  'http://localhost:8090/starter.zip?type=starter-service&artifactId=demo-service&starters=web,i18n,trace,doc'
```

### 2. Start the web wizard (Node.js 22+ & pnpm 11+)

```bash
cd web
pnpm install
pnpm dev
```

Open <http://localhost:3093>. Set `VITE_API_BASE=http://localhost:8090` in `web/.env.local` to connect to the local backend.

### 3. Run the CLI (`create-mugsun`)

```bash
# Build the thin client from source (defaults to https://start.mugsun.com)
cd cli && pnpm install && pnpm build
node dist/cli.js my-app --type fullstack --database postgresql --modules ai --infra minio,powerjob --yes

# Point at a local or self-hosted generator server (--endpoint; legacy alias --server)
node dist/cli.js my-app --type starter-service --starters web,i18n,trace,doc --endpoint http://localhost:8090 --yes
```

## Related Repositories

| Repository | Version | Description |
| --- | --- | --- |
| [mugsun-core](https://github.com/mugsun/mugsun-core) | `v2.0.0` | Maven Central shared kernel (JDK 25 BOM + tool + 17 Spring Boot 4 starters, including `mugsun-starter-datasource`) |
| [mugsun-boot](https://github.com/mugsun/mugsun-boot) | `v2.0.0` | Modular Spring Boot 4 + JDK 25 enterprise backend (6-dialect single baseline + GIS / Track / AI) |
| [mugsun-pc](https://github.com/mugsun/mugsun-pc) | `v2.0.0` | Vue 3.5 + Vite 7 + Element Plus admin console |
| `mugsun-app` (private) | `v2.0.0` | Cross-platform uni-app x Vapor mobile starter framework ([docs](https://mugsun.com/en/app/)) |
| [mugsun-docs](https://github.com/mugsun/mugsun-docs) | `v2.0.0` | Bilingual documentation site [mugsun.com](https://mugsun.com/en/) |

## License

MIT, see [LICENSE](./LICENSE).
