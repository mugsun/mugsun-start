# mugsun-start

[中文](./README.md) | [Live Site](https://start.mugsun.com) | [Docs](https://docs.mugsun.com/en/start/) | [API Contract](./docs/api-contract.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](./LICENSE)
[![JDK 21](https://img.shields.io/badge/JDK-21%2B-ED8B00.svg)](#run-locally)
[![Spring Boot 4.1.3](https://img.shields.io/badge/Spring%20Boot-4.1.3-6DB33F.svg)](#layout)

The official project scaffold generator for the Mugsun open-source ecosystem ([start.mugsun.com](https://start.mugsun.com)). Choose a project type, optional modules, database dialect, or `mugsun-core` starters, preview the directory tree and key files in real time, and download a deterministic ZIP or scaffold directly via CLI.

## Supported Project Types

| Type ID | Name | Description |
| --- | --- | --- |
| `fullstack` | Full-Stack Platform (default) | Tailored `mugsun-boot 1.0.0` + `mugsun-pc 1.0.0` enterprise workspace with optional `mugsun-app` mobile client and custom business package |
| `backend` | Backend Platform | Modular `mugsun-boot 1.0.0` backend with optional GIS / Track / AI modules, 7 database dialects, and optional `mugsun-app` |
| `starter-service` | Standalone Service | Greenfield Spring Boot 4 service on Maven Central `com.mugsun:mugsun-bom:1.0.0` with cherry-picked starters |
| `mobile-app` | Cross-Platform Mobile App | Pre-initialized `mugsun-app 1.0.0` (uni-app x Vapor) project aligned with all `init-app.mjs` options |

> `cloud` (`mugsun-cloud` microservices suite) is reserved in `catalog/catalog.json` as a `planned` extension slot.

## Key Capabilities

- **Zero Spring Initializr, Boot 4 + Jackson 3 Dogfooding**: Stateless Java 21 + Spring Boot `4.1.3` + Jackson 3 (`tools.jackson.*`) generator built directly on `com.mugsun:mugsun-bom:1.0.0` with zero database or session state.
- **Single Source of Truth**: Platform versions, project types, module pruning globs, 7 database dialects, and all 16 `mugsun-core` starters live in [`catalog/catalog.json`](./catalog/catalog.json) and drive `server/`, `web/`, and `cli/`.
- **7 Database Dialects**: PostgreSQL 16, MySQL 8.4, Dameng DM8, openGauss 6, KingbaseES 9, Oracle 23, and SQL Server 2022 with exact driver coordinates, Flyway locations, and initialization notes.
- **Live Tree & File Preview**: Inspect generated directories, key configuration files, and compatibility warnings via `POST /api/v1/preview` and `POST /api/v1/preview/file` before downloading.
- **Unified Web + REST + CLI**: Identical generation contract across the web wizard, `curl /starter.zip`, and `npx create-mugsun`.

## Layout

| Path | Contents |
| --- | --- |
| [`catalog/catalog.json`](./catalog/catalog.json) | Declarative metadata single source of truth (v1.0.0) |
| [`docs/api-contract.md`](./docs/api-contract.md) | Exact HTTP API, validation, error envelope, and CLI mapping contract |
| `server/` | Java 21 + Spring Boot 4.1.3 stateless generator service (default `:8090`) |
| `web/` | Vue 3 + TypeScript + Element Plus web wizard (default dev `:3093`) |
| `cli/` | Thin TypeScript CLI `create-mugsun` consuming `/api/v1/metadata` and `/starter.zip` |

## API Overview

| Endpoint | Description |
| --- | --- |
| `GET /api/v1/metadata` | Returns full `catalog.json` metadata plus `sourcesReady` status with `ETag` / `304` support |
| `POST /api/v1/preview` | Returns generated directory tree, summary, warnings, next steps, and CLI / `curl` commands |
| `POST /api/v1/preview/file` | Previews a single text file (up to 256 KiB; rejects binaries and path traversal) |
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

# Download a full-stack workspace (PostgreSQL 16 + AI module)
curl -fSL -o acme-erp.zip \
  'https://start.mugsun.com/starter.zip?type=fullstack&groupId=com.acme&artifactId=acme-erp&database=postgresql&modules=ai'

# Check live service status
curl -fsS https://start.mugsun.com/healthz
```

## Run Locally

### 1. Start the generator service (JDK 21)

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
node dist/cli.js my-app --type starter-service --starters web,i18n,trace,doc --yes

# Point at a local or self-hosted generator server
node dist/cli.js my-app --type starter-service --server http://localhost:8090
```

## Related Repositories

| Repository | Version | Description |
| --- | --- | --- |
| [mugsun-core](https://github.com/mugsun/mugsun-core) | `v1.0.0` | Maven Central shared kernel (BOM + tool + 16 Spring Boot 4 starters) |
| [mugsun-boot](https://github.com/mugsun/mugsun-boot) | `v1.0.0` | Modular Spring Boot 4 enterprise backend (6-dialect single baseline + GIS / Track / AI) |
| [mugsun-pc](https://github.com/mugsun/mugsun-pc) | `v1.0.0` | Vue 3.5 + Vite 7 + Element Plus admin console |
| [mugsun-app](https://github.com/mugsun/mugsun-app) | `v1.0.0` | Cross-platform uni-app x Vapor mobile starter framework |
| [mugsun-docs](https://github.com/mugsun/mugsun-docs) | `v1.0.0` | Bilingual documentation site [docs.mugsun.com](https://docs.mugsun.com/en/) |

## License

MIT, see [LICENSE](./LICENSE).
