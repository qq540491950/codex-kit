# smol-toml 1.9.1（随包内置）

`dist/index.cjs` 与 `LICENSE` 取自 npm 官方发布包，字节未改动，供 `scripts/model.mjs` 直接解析 `config.toml`。`scripts/guard.mjs` 还会将解析器及其许可证注释嵌入独立的守卫脚本，供 Hook 在运行时读取配置。无需 `npm install` 或 Python。

## 来源与许可证

- 包与版本：`smol-toml@1.9.1`，上游 `package.json` 声明 `license` 为 `BSD-3-Clause`、`engines.node` 为 `>= 18`，无运行时 `dependencies`
- 官方压缩包：https://registry.npmjs.org/smol-toml/-/smol-toml-1.9.1.tgz
- 版本元数据：https://registry.npmjs.org/smol-toml/1.9.1
- 版权与完整许可证：`LICENSE`（Copyright (c) Squirrel Chat et al., All rights reserved.）
- `dist/index.cjs` 为自包含单文件，无外部 `require` / `import`，仅使用 Node.js 18 可用语法与 API；`scripts/model.mjs` 通过 `createRequire` 加载 `parse` 与 `TomlDate`

## 校验（2026-12-28 核对）

- 压缩包 integrity：`sha512-j7WyPdf0CJoutMzMoPLF/bVXHtKZIT9Rb4eGeEbWw8X2t5oirjPgpL+OpaENZrILYaXqYwnVH+qgUwVbl+pUJQ==`
- `dist/index.cjs` SHA-256：`f9029370259e9a43a2f3e64fa1d39e72f3598188380ace83a0abb8261fa33555`
- `LICENSE` SHA-256：`fa5659948374d4f555594f47f6da073b40dc503e921aeeece30df4362b3051a5`
- `.gitattributes` 固定 `dist/index.cjs` 与 `LICENSE` 使用 LF，避免 Windows 检出时改动上游文件校验值

## 升级步骤

1. 下载官方压缩包到临时目录，解压前先计算其 SHA-512（Base64），与 `https://registry.npmjs.org/smol-toml/<版本>` 的 `dist.integrity` 比对，不一致立即停止。
2. 解压后核对包内 `package.json` 的 `version`、`license`、`engines.node` 与运行时依赖，确认 `dist/index.cjs` 仍为单文件自包含且兼容 Node.js 18；在 Node.js 18 运行 `node --check` 与解析自检。
3. 原样复制 `dist/index.cjs` 和完整 `LICENSE`，不要手工编辑；如上游选项或返回类型有变化，同步调整 `scripts/model.mjs`。
4. 更新本说明的版本、链接、integrity 与两个文件的 SHA-256，并运行项目测试。
