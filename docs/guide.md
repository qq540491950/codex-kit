# Codex 主子代理协作图文使用手册（配置 · 安装 · 检查 · 清理）

本手册面向团队成员，完整覆盖 **CC Switch 聚合配置（强主代理 + 低费用子代理）**、**目标项目接入**、**生效检查与故障排查**、**日常开发分级流程** 以及 **无痕清理与卸载**。

> 截图中的企业/供应商名称、接口地址、内网 IP 与账户金额均已做模糊脱敏处理；实际操作时按你本机已添加的供应商选择即可。

---

## 一、CC Switch 聚合配置（强主代理 + 低费用子代理）

### 第 1 步：切换到「聚合」模式并配置主/子供应商

![CC Switch 聚合主界面](./images/cc-switch-aggregation.png)

按上图从上到下核对 4 个位置：

1. **切换模式**：顶部选中 **「聚合」**（不要选「直连」或「路由」）。
2. **默认供应商（主代理）**：将强模型供应商（如 GPT）设为 **「当前默认」**，由主代理负责需求拆解、接口契约与 Code Review 终审。
3. **已添加（子代理候选）**：把供子代理使用的低费用/高速供应商（如公司内部模型或其他兼容接口）从下方「可添加」加入到 **「已添加」** 列表。
4. **打开聚合设置**：点击「聚合」标签栏同一行最右侧的 **设置图标（滑块按钮）**，进入第 2 步。

---

### 第 2 步：配置子代理模型并开启「经典工具」开关（最关键）

![CC Switch 聚合设置面板](./images/cc-switch-aggregation-settings.png)

在右侧滑出的 **「聚合设置」** 抽屉中逐项确认：

| 设置项 | 推荐配置 | 说明与避坑要点 |
| :--- | :--- | :--- |
| **暂停使用官方登录** | 默认关闭 | 仅在官方额度用完、Codex 锁住发送键时打开；**打开/关闭后必须彻底退出并重开 Codex** |
| **子代理模型** | 选聚合内的低费用模型（例如 `deepseek-v4.1-flash-1214`） | 主代理派出的 `researcher` / `implementer` / `tester` 默认自动走该模型；**改完后新开对话即生效** |
| **子代理推理强度** | `medium` 或 `high`（按需） | 复杂代码库（C/C++、Unity）建议 `high`，轻量日常任务可用默认或 `medium` |
| **聚合模式下子 agent 用经典工具** | **必须开启（橙色状态）** | **跨模型/跨供应商必开！** 否则 Codex `MultiAgentV2` 会用服务端密文传递任务，非同源 GPT 模型无法解密，导致子代理收不到指令 |
| **自动审批模型** | `主模型自己审批（默认）` | 保持默认即可；若改动需重启 Codex |

### 第 3 步：重启 Codex 使聚合生效

- 首次从直连/路由切到「聚合」或修改「经典工具」开关后，点击界面黄色提示条中的 **「重启 Codex 桌面版」**（macOS 需按 `⌘Q` 彻底退出再重开；IDE 插件需重开编辑器窗口）。

---

## 二、将三角色协作包接入目标项目

本配置包默认采用 **最低侵入方案**：

- **全局三角色**：`researcher.toml`、`implementer.toml`、`tester.toml` 默认安装到用户全局 `~/.codex/agents/`（目标仓库不生成 `.codex/` 目录，对 Unity、C/C++ 等目录敏感工程友好，且**不会影响未配置项目或非编码任务**）；
- **项目级隐藏规则**：目标项目根目录仅生成 `AGENTS.override.md`（自动保留原 `AGENTS.md` 全文），并写入 `.git/info/exclude` 实现 **Git 零污染**。

### 方式 A：发提示词给 Agent 自动安装（推荐，免手动敲命令）

直接复制 [`prompts/setup-subagent.md`](../prompts/setup-subagent.md) 第 1 节提示词，或使用下方精简版发给 Codex / Claude Code / Cursor：

```text
目标项目：<留空则默认当前工作目录，或填目标项目绝对路径>
执行动作：install --with-hooks

请按以下步骤自动拉取或更新 codex-kit 配置包，并为目标项目完成配置与验证（始终调用脚本执行，不要手工拼接托管文件）。
1. 优先使用环境变量 CODEX_SUBAGENT_KIT_DIR，否则使用 ~/.codex/codex-kit-repo（Windows 为 %USERPROFILE%\.codex\codex-kit-repo）；不存在则 git clone https://github.com/qq540491950/codex-kit.git，已存在且工作区干净则 git pull --ff-only。
2. 禁止将配置包仓库自身当作目标项目；先用 node "<kitDir>/scripts/codex-kit.mjs" <执行动作> "<目标目录>" --dry-run 预览，无冲突再执行正式命令，严禁自动加 --force。
3. 完成后运行 status、检查 AGENTS.override.md 是否超出 32768 bytes、核对全局 ~/.codex/agents/ 下三个角色（researcher/implementer/tester）存在且未硬编码 model，并运行 git status --porcelain 确认零污染。
```

常用 `执行动作` 替换：
- 项目级角色隔离：`install --agents-scope project --with-hooks`
- 允许单项目微调规则：`install --with-local --with-hooks`
- 老项目（v1）升级迁移到新版全局三角色：`sync` 或 `sync --all`

### 方式 B：终端手动命令（已在本机执行过 `npm link`）

```bash
# 预览并安装到当前项目（默认全局三角色 + 本地自动同步 Hook）
codex-kit install . --with-hooks --dry-run
codex-kit install . --with-hooks

# 以后配置包更新时，一键同步本机所有已安装项目
codex-kit sync --all
```

> **生效提醒**：首次安装或更新完成后，在目标项目中 **重新打开或新开一个 Codex 会话**。

---

## 三、使用前检查（配置体检 + 新会话实测）

### 1. 终端 / 脚本体检

```bash
# 查看全局三角色 + 本机全部已安装项目总览
codex-kit status --all

# 或单独检查当前目标项目
codex-kit status .

# 检查目标仓库 Git 洁净度（不应出现 AGENTS.override.md 或 .codex）
git status --porcelain
```

**合格标准**：
- 全局角色状态：`已安装（完整且最新）`，包含 `researcher.toml`、`implementer.toml`、`tester.toml`；
- 目标项目状态：`已安装（完整）`，`同步结论: 已是最新，无需同步`；
- `AGENTS.override.md` 体积 `< 32768 bytes`（若超出，在 `~/.codex/config.toml` 设置 `project_doc_max_bytes = 65536` 并重启 Codex）；
- 若需要并行派单，确认 `~/.codex/config.toml` 中 `[agents]` 的 `max_threads` 设为 `3` 或 `4`（为 `1` 时只能串行）；
- 目标仓库 `git status --porcelain` 无托管文件泄漏，原 `AGENTS.md` 与 `.gitignore` 保持零改动。

### 2. 新会话首次验证提示词（实测上下文隔离与跨模型通信）

在目标仓库**新开一个 Codex 会话**，发送下面这段验证提示词：

```text
请按项目的上下文规则，新建一个独立上下文的 researcher 子代理，让它只读根目录生效的代理指引（优先 AGENTS.override.md，否则 AGENTS.md），用不超过 5 行摘要说明：1）谁负责最终验收与 Code Review；2）S 级任务需要拉起哪些子代理；3）纯问答非编码任务是否拉起子代理。同时请主代理确认当前可用角色包含 researcher、implementer、tester，并报告实际派单参数。全程不修改文件，不执行 Git 写操作。
```

**验证通过标志**：
- 主代理成功拉起 `researcher`（派单参数显式包含 `fork_context: false` 或 `fork_turns: "none"`），且子代理正常返回精炼结论；
- `researcher` 准确回答：主代理负责终审验收、S 级只派 1 个 `implementer`、纯问答不拉子代理；
- 在 CC Switch「用量统计」或会话记录中，主会话走默认强模型，子代理走聚合设置里指定的低费用模型。

### 3. 常见异常速查

| 现象 | 原因 | 解决方法 |
| :--- | :--- | :--- |
| 子代理报错、无响应或读不到派单内容 | 未开启「聚合模式下子 agent 用经典工具」 | 打开「聚合设置」中的橙色开关并彻底重启 Codex |
| 子代理依然消耗昂贵的主模型 | 修改模型后未新开对话，或顶部未切到「聚合」模式 | 确认顶部处于「聚合」模式并新开会话 |
| 找不到 `researcher` / `implementer` / `tester` | 未安装全局角色，或安装后未新开会话 | 运行 `codex-kit agents status` 确认后新开会话 |
| 无法同时并行派发多个子代理 | `max_threads = 1` 或已完成子代理未及时关闭 | 在 `~/.codex/config.toml` 调大 `max_threads = 4` 并重启 Codex |
| 旧版 v1 项目残留 `.codex/agents/implementer.toml` | 尚未执行新版 `sync` 迁移 | 运行 `codex-kit sync "<目标目录>"` 自动迁至全局并清理空 `.codex/` |

---

## 四、日常开发分级流转速览

| 场景 | 触发流程 | 成本与安全要点 |
| :--- | :--- | :--- |
| **纯问答 / 方案讨论 / 代码解释** | 主代理直接回答（**0 子代理**） | 触发「非编码免触发」条款，不拉子代理、不输出验收/提交模板 |
| **S 级轻量改动（1–2 文件、低风险）** | 主代理 → 1 个 `implementer` → 主代理审 diff 验收 | 直接跳过 `researcher` 与 `tester`，日常最省 Token |
| **M 级常规 / 跨前后端开发** | 定契约 → 互斥模块并行 `implementer` → 按需 `tester` → 主代理终审 | 先定公共接口再并行，修改路径严格互斥 |
| **L 级高风险任务（C/C++、Unity、大重构）** | `researcher` 摸底 → 分波次 `implementer` → `tester` 回归 → 主代理终审 | **Unity 资产/编辑器构建**、共享 CMake build 目录强制串行写入 |
| **Git 提交与推送** | 日常保留工作区改动；**仅在用户明确要求时由主代理直接执行** | 所有子代理严禁 `git add / commit / push` |

---

## 五、无痕清理与卸载

### 1. 仅清理某个目标项目（保留全局三角色给其他项目用）

```bash
# 先预览，再正式卸载
codex-kit uninstall "<目标项目路径>" --dry-run
codex-kit uninstall "<目标项目路径>"

# 复核（状态应为“未安装”，git status 零残留）
codex-kit status "<目标项目路径>"
git -C "<目标项目路径>" status --porcelain
```

### 2. 连同本机全局托管角色一起清理

```bash
# 仅删除本脚本托管的 researcher/implementer/tester.toml，绝不触碰用户自定义角色
codex-kit agents uninstall --dry-run
codex-kit agents uninstall

# 可选：清理本机项目清单中已卸载或已删除的失效记录
codex-kit list --prune
```

### 3. 发提示词让 Agent 自动无痕清理（团队通用）

完整版见 [`prompts/setup-subagent.md`](../prompts/setup-subagent.md) 第 2 节，也可直接复制下方提示词：

```text
目标项目：<留空则默认当前工作目录，或填已安装目标项目的绝对路径>
清理全局角色：<默认 否（仅清理目标项目，保留 ~/.codex/agents/ 给其他项目复用）；如需同时删除本机全局托管角色改为 是>

请按以下步骤安全、无痕地清理目标目录中由 codex-kit 安装的托管配置（严禁直接手工 rm 整个 .codex 目录或改动业务文件）：
1. 定位脚本 ~/.codex/codex-kit-repo/scripts/codex-kit.mjs（或 CODEX_SUBAGENT_KIT_DIR / 全局命令 codex-kit）；禁止将配置包仓库自身当作清理目标。
2. 先运行 status 和 uninstall --dry-run 预览，严禁自动加 --force；若触发 Git 已跟踪或已修改 AGENTS.local.md 保护则停止并汇报。
3. 预览无异常后执行正式 uninstall；仅当“清理全局角色”为“是”时，再预览并执行 agents uninstall。
4. 清理后运行 status 与 git status --porcelain，确认目标目录不再残留受托管的 AGENTS.override.md、项目级 .codex/agents/*.toml、本地 Hook 块与 .git/info/exclude 块，原 AGENTS.md 与 .gitignore 零改动，然后汇报结果。
```
