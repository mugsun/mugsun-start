# create-mugsun

Mugsun 官方项目脚手架薄客户端（`start.mugsun.com`）。无本地模板副本：启动时动态拉取服务端 `/api/v1/metadata`，按元数据交互引导或非交互构建请求，调用 `POST /starter.zip` 下载并带严格 Zip-Slip 防护解压到目标目录。

## 用法

```bash
# 交互式向导（默认连接 https://start.mugsun.com）
npx create-mugsun

# 指定本地或内网生成服务地址
npx create-mugsun acme-erp \
  --endpoint http://localhost:8090 \
  --type fullstack \
  --group-id com.acme \
  --database postgresql \
  --modules gis,ai \
  --infra minio,powerjob \
  --yes

# 预览目录树与冲突警告（不落盘）
npx create-mugsun order-svc \
  --type starter-service \
  --starters web,i18n,mybatis,doc \
  --dry-run --yes
```

## 环境变量

- `MUGSUN_START_ENDPOINT` / `MUGSUN_START_URL`：覆盖默认服务端地址（默认 `https://start.mugsun.com`）。

## 开发与测试

```bash
pnpm install
pnpm typecheck
pnpm lint
pnpm test
pnpm build
```
