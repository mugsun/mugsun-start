# mugsun-start 生产补发与回滚

目标是让线上目录、来源快照和下载工程同时切到 v2.0.0 与 JDK 25。
Git 标签、GHCR 镜像和生产流量是三个独立的状态。签收以生产验收通过为准。

## 发布前

1. 独立审查工作流和候选提交，确认四个 CI 工作流来自同一提交。
   生产仓库须允许发布作业写入 GHCR，保护 `main` 和 `v*` 标签。
   给 GitHub Environment `production` 配置必审人员和分支、标签规则。
   审批用于确认运维已完成切换，未配置必审人时验收会立即开始。
2. 保存当前线上镜像的完整摘要、部署配置版本、归档根目录及其 `current` 指向、
   三份可信发布映射和切换前探针结果。记录每个副本，保留旧实例供回滚。
   如仍在 v1.1.0 或 JDK 21，先保存一份可用 ZIP 的版本证据。
3. 从独立审核记录取得 Boot、PC、App 各自的版本、提交和归档 SHA-256。
   按 [README](../README.md) 中的可信发布映射配置打包机和目标环境。
   三份映射分别对应 `MUGSUN_START_SOURCE_{BOOT,PC,APP}_TRUSTED_RELEASE`。
   使用独立于旧线上挂载的新归档根目录，避免在旧进程运行时提前切换快照。

```bash
bash deploy/prepare-archives.sh --mode release --out-dir "${NEW_ARCHIVES:?}"
```

## 补发或常规发布

- **补发已有的 v2.0.0**。待审核后的改动合入 `main`，在 Actions 的
  `release` 选择 Run workflow，选择 `main`，输入 `2.0.0`。
  等价命令为 `gh workflow run release.yml --ref main -f version=2.0.0`。
  核对运行页的提交与批准的 SHA。旧标签不包含新流程，禁止移动或重建该标签。
  补发镜像使用 `v2.0.0-reissue-<run_id>-<attempt>`。
- **新版本**。发布负责人从经过审查的提交发布与目录一致的 `vX.Y.Z` 标签，
  触发同一流程。版本、CLI 包和触发来源不匹配时先修正候选提交。
- 等待 repo-checks、Server（含真实上游矩阵）、Web（含 Playwright）、
  CLI 全部通过。仅 `publish` 有包写权限。它用 `deploy/Dockerfile` 构建
  生产镜像，将 GHCR 摘要写到作业摘要。若缺少上游标签或 Web 目录同步，
  先补齐对应版本再重跑，保持门禁开启。

## 切换与验收

仓库没有生产主机控制通道。值班人从作业摘要复制完整
`ghcr.io/mugsun/mugsun-start@sha256:…` 到部署系统，按摘要拉取并滚动替换。
使用 Compose 时，在部署机维护的覆盖文件里将 `mugsun-start.image` 设为该引用，
将新归档根目录整体只读挂载到 `/app/archives`，加载本批三份可信映射。
下列变量指向部署机实际的两个 Compose 文件，项目名须沿用已有部署。

```bash
docker compose -f "${BASE_COMPOSE:?}" -f "${RELEASE_COMPOSE:?}" pull mugsun-start
docker compose -f "$BASE_COMPOSE" -f "$RELEASE_COMPOSE" up -d --no-build --no-deps mugsun-start
docker compose -f "$BASE_COMPOSE" -f "$RELEASE_COMPOSE" ps mugsun-start
```

逐副本核对镜像摘要和就绪状态，再切换流量，刷新反向代理的元数据与静态资源缓存。
确认域名指向新副本后批准 `production`。可在同一候选提交的仓库根目录复验。

```bash
python3 .github/scripts/verify-release.py
```

- `/api/v1/metadata` 的版本、平台（含 Java 25）和七个方言与目录一致。
- `/healthz` 为 `UP`，目录与 Core 版本正确，三仓就绪且来源均已认证。
- `POST /starter.zip` 的独立服务根 POM 使用对应的 Java、Boot 和 BOM 版本。
  全栈含 App 的 `SOURCE-MANIFEST.properties` 逐仓匹配健康探针中的
  版本、提交、标签与归档摘要。验收脚本只读取 ZIP 中的指定文件。
- 在发布记录中保存运行链接、提交、镜像摘要、归档批次和验收时间。
  同版本补发必须核对运行中镜像的摘要，HTTP 版本号无法区分同版的两个构建。

## 停止发布与回滚

1. 出现 5xx、下载失败、错误快照、版本漂移或验收重试耗尽时停止扩容，
   将流量切回留存的旧副本。若新旧结果交替出现，逐一排查旧副本和边缘缓存。
2. 在部署系统恢复原镜像摘要、旧归档根目录及可信映射和原配置版本。
   Compose 部署用原覆盖文件重跑上述拉取和替换命令。不要混用两批快照。
3. 刷新缓存，对照切换前记录复查探针及两类 ZIP。回到 v1.1.0 时按旧版本基线验收，
   v2.0.0 的门禁应继续报错。记录回滚原因，修复后从新的审核提交重新补发。
