# Codex 主代理与子代理协作配置包

本目录是**配置包**，不是目标仓库，请勿直接在此目录启动 Codex。使用 `scripts/codex-kit.mjs`（Node.js 18+，零依赖）可将协作规则与 `implementer` 角色无侵入地带入目标仓库，不修改全局 Codex 配置。

```text
当前配置包/
├── README.md                          # 使用说明
├── package.json                       # 注册全局命令 codex-kit（npm link）
├── prompts/
│   └── setup-subagent.md              # 团队通用提示词（让 Agent 自动拉取/更新仓库并完成配置与验证）
├── scripts/codex-kit.mjs              # 管理脚本（install / sync / status / list / uninstall）
└── templates/
    ├── AGENTS.md                      # 主/子代理协作规则模板
    └── .codex/agents/implementer.toml # 执行子代理角色模板
```

## 工作原理

Codex 在同一目录按 `AGENTS.override.md` → `AGENTS.md` 顺序**只加载第一个非空文件**。脚本采用**本地合成 + Git 本地隐藏**方案，兼顾 Codex Desktop / IDE / CLI：

- **不改原文件**：原 `AGENTS.md` 与 `.gitignore` 保持零改动。
- **自动共存**：若目标仓库已有 `AGENTS.md`，脚本将「原 `AGENTS.md` + 本套协作规则」合成为 `AGENTS.override.md`；若没有，则直接由协作规则生成。
- **Git 零污染**：将 `AGENTS.override.md`、`.codex/agents/implementer.toml`（及可选 `AGENTS.local.md`）写入目标仓库的 `.git/info/exclude`（兼容普通仓库、Worktree 与 Monorepo 子目录）。
- **可选自动同步**：加 `--with-hooks` 会在本机 `.git/hooks/` 挂载只读事后钩子（`post-merge` / `post-checkout` / `post-rewrite`），`git pull`、切分支或 `rebase` 后静默自动 `sync`，不影响提交历史与线性提交。

## 操作顺序

1. 在 CC Switch 的 Codex 聚合页选定主代理供应商并设为默认；将子代理模型加入聚合，设置模型与推理强度（或默认），开启**“聚合模式下子 agent 用经典工具”**并按提示重启 Codex。
2. （首次在本机注册全局命令）在本配置包根目录执行一次 `npm link`（如不再需要可用 `npm unlink -g codex-subagent-kit` 解除；不 link 也可直接运行 `node scripts/codex-kit.mjs ...`）：

```bash
npm link
```

3. 在任意目录（或直接进入目标仓库根目录用 `.`）将配置带入目标仓库（推荐先加 `--dry-run` 预览）：

```bash
# 推荐：无侵入带入并挂载本地自动同步 Hook
codex-kit install . --with-hooks
# 或指定任意目录路径
codex-kit install "<目标仓库路径>" --with-hooks

# 可选：额外保留可单项目微调的 AGENTS.local.md
codex-kit install . --with-local --with-hooks
```

   > 如需提交给团队共享，可手动将 `templates/AGENTS.md` 合并进目标仓库的 `AGENTS.md`，并复制 `templates/.codex/agents/implementer.toml`。

4. 在 Codex Desktop / IDE 中打开目标仓库（或新开会话），确认主/子代理模型与 `implementer` 角色生效。
5. 先发下方**验证提示词**确认上下文隔离，再使用**任务提示词**执行开发闭环。

## 让 Agent 自动拉取并配置（免手动敲命令，团队通用）

团队成员只要能访问 GitHub 仓库（`https://github.com/qq540491950/codex-kit.git`，公开仓库免密拉取，无需配置 SSH 密钥），就不需要手动克隆、无需安装 Skill、也无需 `npm link`。直接复制 [`prompts/setup-subagent.md`](prompts/setup-subagent.md) 中的提示词，按需填写目标项目路径发给任意能执行终端命令的 Agent（Codex、Claude Code、Cursor 等），Agent 会自动完成全流程。

1. 自动检查本机固定目录 `~/.codex/codex-kit-repo`（可用 `CODEX_SUBAGENT_KIT_DIR` 覆盖），不存在则克隆本仓库，已存在且工作区干净则执行 `git pull --ff-only` 保持最新。
2. 通过 `node "<kitDir>/scripts/codex-kit.mjs"` 先做 `--dry-run` 预览，无冲突则直接执行安装或同步，不自动传 `--force`，不触碰原 `AGENTS.md` 与全局配置。
3. 自动运行 `status`、32 KiB 体积检查、`AGENTS.override.md` 与 `implementer.toml` 内容校验，以及 `git status --porcelain` 洁净度检查并汇报结果。

常用 `执行动作` 示例（填在提示词第二行）。

- `install --with-hooks` — 默认推荐，无侵入安装并挂载本地自动同步 Hook（Hook 指向固定的 `~/.codex/codex-kit-repo`，无需 `npm link`）
- `install --with-local --with-hooks` — 额外生成可单项目微调的 `AGENTS.local.md`
- `sync` / `sync --all` — 同步当前项目或本机清单中的全部已安装项目
- `status` / `status --all` / `list` — 只读检查配置状态与本机清单
- `uninstall` — 预览并无痕卸载后核对清理结果

> 目标目录不是 Git 仓库时同样可以正常安装（会自动跳过 `.git/info/exclude` 与 Hook，本机仍需安装 Git 用于拉取配置包）。首次在目标项目安装或更新规则后，需在该项目重新打开或新开 Codex 会话，运行时才会加载最新的 `AGENTS.override.md` 与 `implementer` 角色。

## 脚本用法

| 命令 | 作用 |
| :--- | :--- |
| `install <目录>` | 合成 `AGENTS.override.md`、写入 `implementer.toml`、配置 `.git/info/exclude` 并记录到本机清单 |
| `sync <目录 \| --all>` | 同步单个项目，或加 `--all` 一键批量同步本机清单中所有已安装项目（加 `--with-hooks` 可补装/刷新 Hook） |
| `status <目录 \| --all>` | 检查单个项目或全部已记录项目的同步状态、文件体积（32 KiB 上限）、Git 忽略、Hook 与 tracked 状态 |
| `list [--prune]` | 列出本机清单中的所有已安装项目及状态；加 `--prune` 自动清理已删除或已卸载的失效条目 |
| `uninstall <目录>` | 无痕删除受托管文件、空 `.codex` 目录、本地 Hook 标记块、`.git/info/exclude` 块并移出清单 |

常用选项（完整列表见 `codex-kit --help`）：

- `--all` / `--prune`：本机项目清单默认保存在 `~/.codex/codex-kit-projects.json`（可通过环境变量 `CODEX_KIT_REGISTRY` 覆盖），`install`/`sync` 自动登记、`uninstall` 自动移除；改完模板后运行 `codex-kit sync --all` 即可一键更新全部项目。
- `--with-hooks`：挂载/刷新本地自动同步 Hook（检测到自定义 `core.hooksPath` 如 Husky/lefthook 时自动跳过；已有 `sh`/`bash` Hook 仅追加标记块，卸载时保留原逻辑；非 shell Hook 跳过）。
- `--with-local` / `--update-local` / `--keep-local`：在目标项目保留可独立微调的 `AGENTS.local.md`，普通 `sync` 不覆盖定制，`uninstall` 默认保护已修改文件。
- `--dry-run`：仅预览不落盘；`--no-exclude`：跳过写入 `.git/info/exclude`。
- `--force`：覆盖非托管冲突文件（自动先生成 `.bak.<时间戳>` 备份），或强制写入/删除已被 Git 跟踪的文件。

> **安全保护**：若目标文件已被该仓库 Git 跟踪（tracked），默认拒绝写入/删除以防污染 `git diff`；合并后超过 Codex 默认 32 KiB 上限会发出告警。个人也可在全局忽略文件（`git config --global core.excludesFile`）中加入 `AGENTS.override.md` 与 `AGENTS.local.md` 作为兜底。

> **非 Git 目录支持** — 目标目录不是 Git 仓库时，`install`、`sync`、`status`、`uninstall` 均可正常执行。脚本会自动跳过 `.git/info/exclude`、本地 Hook 挂载与已跟踪文件检查，照常生成 `AGENTS.override.md` 与 `.codex/agents/implementer.toml`。后续若在该目录执行了 `git init`，请补跑一次 `sync --with-hooks`（或用提示词将 `执行动作` 设为 `sync --with-hooks`），以自动补齐本地忽略块和 Hook，避免托管文件出现在 `git status` 未跟踪列表中。

## 协作原则速览

规则不绑定具体模型（详见 `templates/AGENTS.md` 与 `templates/.codex/agents/implementer.toml`）：

- **主代理**：负责分析、拆解、派单、协调、审阅 diff、只读验收与汇报；**不得直接增删改项目文件**。
- **子代理（`implementer`）**：按范围实现、修复并自检，报告实际 diff、命令结果与遗留问题；**不自行宣布最终验收或可提交**。
- **独立上下文与并行拆单**：派单默认不继承主会话历史（二选一传 `fork_context: false` 或 `fork_turns: "none"`）；复杂任务若可拆分为文件/模块互不重叠的独立子任务，优先同轮并行派发多个子代理（一般 2–4 个，受 `max_threads` 限制）；返工优先复用原子代理，未收敛、跑偏或上下文膨胀时止损换新，完成后及时关闭以释放并发额度。
- **Git 边界**：默认不自动暂存、提交或推送，不改动原有暂存区；仅当用户明确要求提交/推送且验收通过、范围清楚时，由**主代理直接执行**（不再为此拉起子代理），子代理不执行 Git 写操作。

## 提示词模板

### 1. 验证提示词（新会话首次检查隔离与角色）

```text
请按项目的上下文规则新建一个独立的 implementer 子代理，让它只读根目录生效的代理指引（优先 AGENTS.override.md，否则 AGENTS.md），说明谁负责最终验收。请主代理报告实际使用的派单参数和子代理的结论。全程不修改文件，不执行 Git 写操作。
```

### 2. 每次任务提示词

```text
任务：<目标与期望结果>

你是主代理，按当前项目生效的代理指引（AGENTS.override.md / AGENTS.md）负责需求分析、读取项目指引、计划拆分、派单、进度协调、审核和验收，不直接创建、修改或删除项目文件，也不自行接管实现和修复。代码、文档、配置、测试、集成、冲突修复等任何项目文件改动，以及可能改动项目文件的验证，均交给 implementer 子代理。请完成派单、审核、返工和验证闭环，不要只给计划。

允许修改：<路径/范围>
排除范围：<路径/行为>
验收标准：<可观察条件>
验证方法：<拟运行检查与所需证据>
必要背景：<脱离主会话也能理解的上下文>

先检查项目指引、相关代码、当前分支和 git status，保护已有未提交改动，不因无关改动停止安全范围内的独立工作。检查后说明简短计划、允许修改范围、排除范围、验收标准及验证方法。

向 implementer 派单时按当前项目代理指引的“子代理上下文管理”和并行规则执行：默认独立上下文，按当前接口实际可用字段二选一显式设置 fork_context: false 或 fork_turns: "none"，不同时传入，也不传接口不支持的字段。对于可拆分为多个互不依赖且修改范围不重叠的复杂任务，优先同轮并行派发多个 implementer 子代理（存在先后依赖或共享文件时先串行完成公共部分再并行），严禁并行修改重叠文件。派单要能独立执行，返工优先复用原子代理；若连续返工仍未收敛、思路跑偏、上下文明显膨胀或原子代理不可用，关闭原子代理并新开独立子代理，提供精炼进展摘要、已排除方向与具体证据。任务完成后及时关闭不再复用的子代理以释放并发额度。

子代理完成后审阅实际 diff 与新增文件，执行必要的非修改性验证。会改动项目文件的测试、构建、格式化、生成或其他验证交由子代理执行，并审核命令结果与证据。验证失败时给出具体证据、调整计划并重新派单，再审核和验证。仅在范围冲突无法安全处理、缺失必要用户决策或遇到真实技术阻塞时报告具体阻塞。

日常实现、修复和验收不得自动暂存、提交或推送，也不得修改用户原有暂存状态，未获提交指令时保留工作区修改。验收结论、“可以提交”的判断或“具备人工提交条件”的说明均不构成 Git 操作授权。仅当用户明确要求提交或推送，且必要验证审核通过、范围清楚时，由主代理直接执行限定暂存、本地提交或推送（不再为此拉起子代理）；子代理不执行 git add、git commit 或 git push。部署及其他外部写操作仍需用户另行明确授权。

最终报告验收通过、未通过或受阻的结论，列出实际验证结果、审核与返工情况、遗留风险与最终工作区状态。尚未提交时，明确回答“是否具备人工提交条件”及依据，建议提交路径只包含本次任务相关改动；必要验证未通过、未运行或受阻时不得宣称可以提交，应说明尚不能确认及缺失证据。已按用户明确要求提交时，核对实际提交范围、分支、提交哈希和工作区状态后汇报。只报告实际观察到的结果。
```

## 常见问题排查

- **子代理模型不对 / 跨供应商读取失败**：检查 CC Switch 聚合配置中的主/子模型及“经典子代理工具”开关，重启 Codex 并新开会话。
- **`implementer` 不可用**：确认目标仓库存在 `.codex/agents/implementer.toml`，重启或新开会话。
- **原 `AGENTS.md` 更新后未生效**：未装 Hook（或仓库配置了 `core.hooksPath`）时执行 `sync`；已装 Hook 则直接新开 Codex 会话加载。
- **脚本提示文件已被 Git 跟踪而中止**：说明历史提交中包含了 `AGENTS.override.md` 等文件，建议移出跟踪并加入 `.gitignore`，或确认接受 diff 后加 `--force`。
- **尾部规则被截断**：`AGENTS.override.md` 超 32 KiB 时，在 `~/.codex/config.toml` 调大 `project_doc_max_bytes = 65536` 并重启 Codex。
- **无法并行（只能开 1 个子代理）**：检查 `~/.codex/config.toml` 中 `[agents]` 的 `max_threads` 是否为 `1`（建议改为 `3` 或 `4`，并确认 CC Switch 未覆盖该值）；同时注意已完成但未关闭的子代理也会占用并发额度，修改配置后重启 Codex。
- **上下文隔离与缓存**：核对派单实际参数是否隔离父会话；主/子代理各自维护提示词缓存，互不共享。

## 官方参考

- [CC Switch 聚合模式](https://ccswitch.co/zh/docs/proxy-aggregation.html)
- [Codex 子代理与自定义角色](https://learn.chatgpt.com/docs/agent-configuration/subagents)
- [Codex AGENTS.md 项目指令](https://learn.chatgpt.com/docs/agent-configuration/agents-md)
