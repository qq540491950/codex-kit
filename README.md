# codex-kit · Codex 全局协作配置 v3.5.0

安装一次，当前用户的各个项目就能使用同一套协作规则、三个子代理角色和两条 Codex Hook。项目及子目录的业务、验证和 Git 指引继续适用。纯问答、方案讨论和代码解释由主代理直接处理。

[安装与更新](docs/guide.md#二安装与更新) · [五套独立提示词](prompts/setup-subagent.md) · [图文手册](docs/guide.md) · [变更记录](CHANGELOG.md)

## 这次更新了什么

当前模板允许主代理直接处理定位和验证路径清楚、影响面明确的 M 级任务。子代理优先复用证据，分阶段核对剩余工作。L 级保留独立调研、分波实现和独立回归。托管格式仍为 `version=3`，安装器与 Hook 不变。

从 v3.3.0、v3.3.1 或 v3.4.0 升级时，先确认配置包版本并预览，再执行一次 `install` 或 `sync`。只改默认模型或推理强度无需同步。

| 我想做什么 | 直接复制对应提示词 |
| --- | --- |
| 首次安装或升级全局配置 | [1. 全局安装或更新](prompts/setup-subagent.md#1-全局安装或更新) |
| 清理 v1/v2 留在项目里的配置 | [2. 按旧版项目清单清理](prompts/setup-subagent.md#2-按旧版项目清单清理) |
| 移除全局托管内容 | [3. 全局卸载](prompts/setup-subagent.md#3-全局卸载) |
| 只读排查安装完整性 | [4. 只读检查全局安装](prompts/setup-subagent.md#4-只读检查全局安装) |
| 确认新会话如何加载角色、派单 | [5. 新会话运行验证](prompts/setup-subagent.md#5-新会话运行验证) |

## 快速安装

准备 Node.js 18+。可从 [v3.5.0 发布页](https://github.com/qq540491950/codex-kit/releases/tag/v3.5.0) 下载源码包并解压。使用可信本地包执行全局安装时无需 Git、Python 或 `npm install`。从仓库克隆需要 Git。以下命令分步执行，遇到错误或来源不符时停止。

首次下载时选一个不存在的目录。已有本地包可直接进入其根目录。更新已有克隆请先按[手册的更新步骤](docs/guide.md#方式-b-手动命令)检查来源和本地文件。若旧版忽略了配置包根目录的个人 `AGENTS.md`，请在拉取前将它移到仓库外妥善保存。

```bash
git clone --branch main https://github.com/qq540491950/codex-kit.git ~/.codex/codex-kit-repo
cd ~/.codex/codex-kit-repo
```

先确认 `package.json` 中 `name` 为 `codex-subagent-kit`、`version` 为 `3.5.0`。帮助首行应以 `codex-kit v3.5.0 ·` 开头。

```bash
node --version
node scripts/codex-kit.mjs --help
node scripts/codex-kit.mjs install --dry-run
```

预览中只应出现当前用户全局目录下的托管文件。确认范围和警告后执行安装。

```bash
node scripts/codex-kit.mjs install
node scripts/codex-kit.mjs status
node scripts/codex-kit.mjs install --dry-run
```

### 分三步确认安装

1. **检查文件。** `status` 和最后一次预览均应返回 0，分别显示“全局状态：已安装（完整且最新）”和“无需修改文件”。“未安装”也会返回 0，须同时检查文本。版本号指正在运行的配置包，完整性以本地模板为准。
2. **审核 Hook。** 请本人在 Codex 桌面版“设置 → Hooks”或 CLI `/hooks` 审核 `PreToolUse` 和 `PreModelRequest`，确认来源与命令后再信任。更新后可能要重审。安装器不会代为信任，磁盘状态无法证明拦截生效。
3. **验证会话。** 新开 Codex 会话，按[运行验证提示词](prompts/setup-subagent.md#5-新会话运行验证)检查规则与角色。此步骤会发起子代理请求。使用 CC Switch 时，从实际请求与用量核对路由。

## 日常使用

三个角色从 `config.toml` 的 `[agents]` 继承 `default_subagent_model` 和 `default_subagent_reasoning_effort`。切换这两项后无需 `sync`。新开对话检查效果，已有线程可能沿用旧值。CC Switch 是可选项，详见[聚合配置](docs/guide.md#一cc-switch-聚合配置可选)。

可将以下提示词用于开发任务。

```text
任务目标和必要背景
<说明期望结果及已知事实>

范围和约束
<允许修改的文件、排除范围及已有改动>

验收条件和验证方法
<可观察的结果、命令与需保留的证据>

请遵守全局协作规则和项目指引，先按复杂度、风险和工作量分级，再完成实现、自检、审查与验证。按项目规则处理例外。主代理亲自审阅全部实际改动和新增文件，说明未验证项。未经明确授权不暂存、不提交、不推送。
```

## 常用命令与写入范围

在配置包根目录执行 `node scripts/codex-kit.mjs <命令>`。如希望在任意目录使用 `codex-kit` 短命令，可在包目录执行 `npm link`。移动或重新克隆后需重新建立链接。

| 命令 | 用途 |
| --- | --- |
| `install [--dry-run]` | 安装或更新全局规则、角色和 Hook |
| `sync [--dry-run]` | 用当前本地模板同步或补齐缺失文件，不下载新版 |
| `status` | 只读检查版本、完整性、配置提示和旧清单是否存在 |
| `uninstall [--dry-run]` | 移除全局托管内容，不解析 `config.toml` |
| `cleanup --all [--dry-run]` | 按旧清单处理 v1/v2 项目，跳过不存在的目录并保留记录 |
| `cleanup <目录> [--dry-run]` | 只处理指定旧项目，目录不存在时失败 |

全局目录由 `CODEX_HOME` 指定，默认 `~/.codex`。日常命令不修改项目、`config.toml`、自定义角色、供应商、CC Switch 或 `multi_agent_v2`。

| 全局文件 | 维护方式 |
| --- | --- |
| `AGENTS.md` | 只维护 `codex-subagent-kit:begin-global` 到 `end-global` 的规则块，保留个人指引 |
| `agents/researcher.toml`、`agents/implementer.toml`、`agents/tester.toml` | 保留受管头部及模板校验，角色不固定模型和推理强度 |
| `hooks.json`、`codex-kit-guard.cjs`、`codex-kit-guard.state.json` | 合并两条 Hook，保留其他条目。状态文件记录恢复所需元数据 |
| `codex-kit-alerts.jsonl` | 守卫按需创建，只追加时间与事件名，容量上限 64 KiB，卸载时保留 |

## 协作规则速览

规则全文在 [templates/AGENTS.md](templates/AGENTS.md)，角色定义在 `templates/.codex/agents/`。

先看用户需要什么。问答、解释和方案讨论由主代理直接处理。只读排查或仅验证按需派单，不自动开始修改。开发任务按风险、复杂度和工作量分级，文件数仅供参考。

| 级别 | 默认安排 |
| --- | --- |
| S | 范围明确的低风险小改动可跨多个文件，主代理直接实现、自检和验收 |
| M | 定位、影响面和验证路径明确，主代理可独立完成时直接处理，否则默认一名 `implementer`。有关键缺口才加 `researcher`，需独立补测、独立验证或结果存疑才加 `tester`。派单时通常同时活跃 1–2 名 |
| L | 含单文件底层内存或并发风险。`researcher` 先调研，主代理定方案，`implementer` 分波实现，`tester` 独立回归 |

- 实现者补齐常规配套测试并负责返工。明确要求单代理时按要求执行，必需的独立回归未完成时不得判定验收通过。必要角色意外不可用时报告阻塞，不擅自接管。
- 同一任务续派只补变化与证据，长上下文按交接成本决定是否续派。在途不重复派发，无独立工作时等通知或有界等待。正常等待不算停滞，必要结果未返回不得验收。
- 探索性读取和执行轮次采用软预算。达到参考值时核对剩余工作，仍须完成必要审查与验证。模板不会修改上下文窗口或强制停止请求。
- 主代理核对原始证据，亲审全部实际 diff 与新增文件（含未跟踪）。提交与推送分别需要用户授权。

详见[派单、续派与返工](docs/guide.md#派单续派与返工)和[验证及增量审查示例](docs/guide.md#按需读取与增量审查)。

## 升级与卸载

| 当前版本 | 操作 |
| --- | --- |
| v1/v2 项目安装 | 先安装全局版。需要清除旧项目残留时再用 `cleanup`，处理可访问目录需要 Git |
| v3.0、v3.1 | 更新配置包，执行一次 `install` 或 `sync` |
| v3.2.x | 同上。通过完整性校验后移除角色的旧固定值并更新守卫 |
| v3.3.0、v3.3.1、v3.4.0 | 同上。同步全局规则与三个角色，无需卸载或清理项目 |
| 当前版 | 先查 `status`，完整且最新时无需重复写入 |

[旧版项目清理](docs/guide.md#五旧版-v1v2-项目清理)会进入项目并核对旧 Git Hook 标记。只想移除全局配置时，按[卸载步骤](docs/guide.md#六卸载全局配置)先运行 `uninstall --dry-run`。配置包目录和可选的 npm 命令链接会保留。

## 常见问题

- **检查显示需要同步。** 先确认调用的是预期版本和全局目录。缺失或旧版文件可预览 `sync`。若遇到同名非托管角色、非空 `AGENTS.override.md` 或被修改的托管内容，先核实冲突，保留个人文件。
- **默认模型未配置或与主模型相同。** 前者由 Codex 决定回退设置，守卫仅拦截恢复。后者只是配置提示。两种情况均不阻止安装。观察 Hook 只记录可识别的模型偏差。
- **Hook 或角色没有生效。** 检查信任状态、`[features].hooks`、内联 Hook、全局目录和新会话。参阅[常见异常速查](docs/guide.md#常见异常速查)。

## 维护本仓库

开发前请阅读根目录的 [AGENTS.md](AGENTS.md)，了解源码、测试和文档的维护规范。

要修改安装给用户的全局规则，请编辑 [templates/AGENTS.md](templates/AGENTS.md)。角色和守卫脚本也从 `templates/` 生成。各文件的安装位置见[手册](docs/guide.md#二安装与更新)。

在仓库根目录执行 `npm test` 或 `node --test` 运行完整回归。文件写入测试使用临时目录，涉及 Git 的用例需要 Git。内置解析器的来源和校验见 [smol-toml 说明](scripts/vendor/smol-toml/README.md)。

## 官方参考

- [CC Switch 聚合模式](https://ccswitch.co/zh/docs/proxy-aggregation.html)
- [Codex 子代理与自定义角色](https://learn.chatgpt.com/docs/agent-configuration/subagents)
- [Codex Hooks](https://learn.chatgpt.com/docs/hooks)
- [Codex AGENTS.md 项目指令](https://learn.chatgpt.com/docs/agent-configuration/agents-md)
