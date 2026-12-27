# 更新日志

本文件遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 与语义化版本。

## [Unreleased]

### Added

- 从零重建 `mugsun-start` 仓库骨架，移除 Spring Initializr 与 Apache NOTICE 遗留。
- 新增 `catalog/catalog.json`（v1.0.0）声明式单一真源，覆盖四类工程、7 大方言、
  16 个 `mugsun-core:1.0.0` Starter、3 个可选模块裁剪规则与移动端初始化配置。
- 新增 `docs/api-contract.md` 统一接口契约，定义元数据、目录与单文件预览、
  ZIP 流式生成、健康检查、错误规范及 `create-mugsun` CLI 参数映射。
- 建立 MIT `LICENSE`、`.gitignore`、`AGENTS.md`、`CLAUDE.md` 软链及中英文 README。
