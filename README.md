# Codex 主代理与子代理协作配置包

本目录是**配置包**，不是目标仓库，请勿直接在此目录启动 Codex。使用 `scripts/codex-kit.mjs`（Node.js 18+，零依赖）可将协作规则与 3 个职责型子代理角色（`researcher` / `implementer` / `tester`）无侵入地带入目标仓库，不修改原 `AGENTS.md`、`.gitignore` 或全局模型配置。

```text
当前配置包/
├── README.md                              # 使用说明
├── docs/
│   ├── guide.md                           # 图文使用手册（CC Switch 聚合配置、检查与无痕清理）
│   └── images/                            # 脱敏后的 CC Switch 界面截图
├── package.json                           # 注册全局命令 codex-kit（npm link）
├── prompts/
│   └── setup-subagent.md                  # 团队通用提示词（自动拉取安装/同步 + 已安装目录无痕清理）
├── scripts/codex-kit.mjs                  # 管理脚本（install / sync / status / list / uninstall / agents）
└── templates/
    ├── AGENTS.md                          # 主/子代理协作规则模板（含非编码免触发、S/M/L分级、串并行规则）
    └── .codex/agents/
        ├── researcher.toml                # 只读调研与排查子代理（sandbox_mode = "read-only"）
        ├── implementer.toml               # 开发实现与修复子代理
        └── tester.toml                    # 独立测试与回归验证子代理（不改业务源码）
```

## 工作原理

Codex 在同一目录按 `AGENTS.override.md` → `AGENTS.md` 顺序**只加载第一个非空文件**，并同时加载用户全局 `~/.codex/agents/*.toml` 与项目级 `.codex/agents/*.toml`。本配置包默认采用 **「全局角色 + 项目级隐藏规则」** 的最低侵入方案，兼顾 Codex Desktop / IDE / CLI（对 Unity、C/C++ 等目录敏感仓库友好）：

- **角色默认装全局（目标仓库零 `.codex/` 污染）**：默认将 `researcher.toml`、`implementer.toml`、`tester.toml` 写入 `~/.codex/agents/`（可通过 `CODEX_HOME` 覆盖）。全局角色只是“待命工具箱”，**不会强迫未配置项目或非编码会话走子代理流程**；如需单项目隔离也可传入 `--agents-scope project` 写入目标仓库 `.codex/agents/`。
- **不改原文件，自动共存**：原 `AGENTS.md` 与 `.gitignore` 保持零改动；若目标仓库已有 `AGENTS.md`，脚本将「原 `AGENTS.md` + 本套协作规则」合成为 `AGENTS.override.md`，否则直接由协作规则生成。
- **Git 零污染**：将 `AGENTS.override.md`（及可选 `AGENTS.local.md`、`--agents-scope project` 时的 `.codex/agents/*.toml`）写入目标仓库的 `.git/info/exclude`（兼容普通仓库、Worktree 与 Monorepo 子目录）。
- **旧版自动迁移**：此前用 v1 安装过项目内 `.codex/agents/implementer.toml` 的老项目，执行 `sync`（默认 `global` 作用域）时会自动把旧托管角色从目标项目迁到全局并清理空 `.codex/` 目录。
- **可选自动同步**：加 `--with-hooks` 会在本机 `.git/hooks/` 挂载只读事后钩子（`post-merge` / `post-checkout` / `post-rewrite`），`git pull`、切分支或 `rebase` 后静默自动 `sync`，不影响提交历史与线性提交。

## 操作顺序

1. 在 CC Switch 的 Codex 聚合页选定主代理供应商（强模型，负责方案、契约与亲自 Code Review）并设为默认（完整界面截图与开关核对见 [图文使用手册](docs/guide.md)）；将子代理模型（低费用/高速模型）加入聚合，设置模型与推理强度（或默认），开启**“聚合模式下子 agent 用经典工具”**并按提示重启 Codex。
2. （首次在本机注册全局命令）在本配置包根目录执行一次 `npm link`（如不再需要可用 `npm unlink -g codex-subagent-kit` 解除；不 link 也可直接运行 `node scripts/codex-kit.mjs ...`）：

```bash
npm link
```

3. 在任意目录（或直接进入目标仓库根目录用 `.`）将配置带入目标仓库（推荐先加 `--dry-run` 预览）：

```bash
# 默认推荐：角色装全局 ~/.codex/agents/，项目仅生成隐藏的 AGENTS.override.md 并挂载自动同步 Hook
codex-kit install . --with-hooks
# 或指定任意目录路径
codex-kit install "<目标仓库路径>" --with-hooks

# 可选：若希望角色只放在当前目标项目的 .codex/agents/ 下
codex-kit install . --agents-scope project --with-hooks

# 可选：额外保留可单项目微调的 AGENTS.local.md
codex-kit install . --with-local --with-hooks

# 可选：单独管理全局角色目录（~/.codex/agents/）
codex-kit agents status
codex-kit agents install
codex-kit agents uninstall
```

   > 如需提交给团队共享，可手动将 `templates/AGENTS.md` 合并进目标仓库的 `AGENTS.md`，并复制 `templates/.codex/agents/*.toml`。

4. 在 Codex Desktop / IDE 中打开目标仓库（或新开会话），确认主/子代理模型与 `researcher` / `implementer` / `tester` 角色生效。
5. 先发下方**验证提示词**确认上下文隔离与角色可见，再按日常需求或**任务提示词**执行开发闭环。

## 让 Agent 自动拉取并配置 / 清理（免手动敲命令，团队通用）

团队成员只要能访问 GitHub 仓库（`https://github.com/qq540491950/codex-kit.git`，公开仓库免密拉取，无需配置 SSH 密钥），就不需要手动克隆、无需安装 Skill、也无需 `npm link`。直接复制 [`prompts/setup-subagent.md`](prompts/setup-subagent.md) 中的提示词，按需填写目标项目路径发给任意能执行终端命令的 Agent（Codex、Claude Code、Cursor 等），Agent 会自动完成全流程：

- **安装 / 同步 / 状态检查提示词**：自动克隆或 `git pull --ff-only` 更新本机 `~/.codex/codex-kit-repo`，先 `--dry-run` 预览再执行，随后自动校验 3 个角色 `.toml`、32 KiB 体积上限与 `git status --porcelain` 洁净度。
- **已安装目标目录无痕清理提示词**：位于 [`prompts/setup-subagent.md`](prompts/setup-subagent.md) 第 2 节，安全清理目标仓库内旧版或当前版本的托管文件、空 `.codex/` 目录、本地 Hook 块和 `.git/info/exclude` 块，默认保留全局角色与用户原有文件。

常用 `执行动作` 示例（填在安装提示词第二行）：

- `install --with-hooks` — 默认推荐，全局安装 3 角色 + 项目无侵入规则 + 本地自动同步 Hook
- `install --agents-scope project --with-hooks` — 将 3 角色改为安装在目标项目 `.codex/agents/`
- `install --with-local --with-hooks` — 额外生成可单项目微调的 `AGENTS.local.md`
- `sync` / `sync --all` — 同步当前项目（含旧版 v1 自动迁移）或批量同步本机清单全部项目
- `status` / `status --all` / `list` — 只读检查全局角色、项目状态与本机清单
- `agents install` / `agents status` / `agents uninstall` — 单独管理全局 `~/.codex/agents/` 托管角色
- `uninstall` — 预览并无痕卸载当前目标项目托管配置（不删除全局角色）

> 目标目录不是 Git 仓库时同样可以正常安装（会自动跳过 `.git/info/exclude` 与 Hook，本机仍需安装 Git 用于拉取配置包）。首次在目标项目安装或更新规则/角色后，需在该项目重新打开或新开 Codex 会话使其生效。

## 脚本用法

| 命令 | 作用 |
| :--- | :--- |
| `install <目录>` | 合成 `AGENTS.override.md`、安装 3 个角色（默认全局 `~/.codex/agents/`）、配置 `.git/info/exclude` 并登记清单 |
| `sync <目录 \| --all>` | 同步单个项目（含 v1 项目级角色自动迁移至全局），或加 `--all` 批量同步全部已记录项目 |
| `status <目录 \| --all>` | 检查单个项目或全部已记录项目的规则同步、角色状态、文件体积（32 KiB 上限）、Git 忽略、Hook 与 tracked 状态 |
| `list [--prune]` | 列出全局角色摘要与本机清单中所有已安装项目；加 `--prune` 清理已删除或已卸载的失效条目 |
| `uninstall <目录>` | 无痕删除目标项目受托管规则、项目级托管角色、空 `.codex` 目录、本地 Hook 块、`.git/info/exclude` 块并移出清单（保留全局角色） |
| `agents <install\|sync\|status\|uninstall>` | 单独管理用户全局目录（`~/.codex/agents/`）中的托管角色，不触碰用户自定义角色 |

常用选项（完整列表见 `codex-kit --help`）：

- `--agents-scope <global|project>`：角色安装作用域，默认 `global`（`~/.codex/agents/`）；传 `project` 时写入目标仓库 `.codex/agents/` 并加入 `.git/info/exclude`。
- `--roles <list>`：按需指定角色子集（逗号分隔，默认 `researcher,implementer,tester`）。
- `--all` / `--prune`：本机项目清单默认保存在 `~/.codex/codex-kit-projects.json`（支持 `CODEX_HOME` 与 `CODEX_KIT_REGISTRY` 覆盖）。
- `--with-hooks`：挂载/刷新本地自动同步 Hook（检测到自定义 `core.hooksPath` 如 Husky/lefthook 时自动跳过；已有 `sh`/`bash` Hook 仅追加标记块，卸载时保留原逻辑；非 shell Hook 跳过）。
- `--with-local` / `--update-local` / `--keep-local`：在目标项目保留可独立微调的 `AGENTS.local.md`，普通 `sync` 不覆盖定制，`uninstall` 默认保护已修改文件。
- `--dry-run`：仅预览不落盘；`--no-exclude`：跳过写入 `.git/info/exclude`。
- `--force`：覆盖非托管冲突文件（自动先生成 `.bak.<时间戳>` 备份），或强制写入/删除已被 Git 跟踪的文件。

> **安全保护**：若目标文件已被该仓库 Git 跟踪（tracked），默认拒绝写入/删除以防污染 `git diff`；合并后超过 Codex 默认 32 KiB 上限会发出告警。个人也可在全局忽略文件（`git config --global core.excludesFile`）中加入 `AGENTS.override.md` 与 `AGENTS.local.md` 作为兜底。

> **非 Git 目录支持** — 目标目录不是 Git 仓库时，`install`、`sync`、`status`、`uninstall` 均可正常执行。脚本会自动跳过 `.git/info/exclude`、本地 Hook 挂载与已跟踪文件检查。后续若在该目录执行了 `git init`，请补跑一次 `sync --with-hooks` 自动补齐本地忽略块和 Hook。

## 协作原则速览

规则面向“**强主代理 + 低费用子代理**”的多技术栈团队（详见 `templates/AGENTS.md` 与 `templates/.codex/agents/*.toml`），不绑定具体模型：

- **非编码免触发**：纯概念问答、代码解释、方案讨论、文档构思等非改动类对话由主代理直接回答，不拉起子代理，不输出验收/提交模板。
- **职责分工（1 主 + 3 子）**：
  - **主代理**：需求与方案拆解、定义跨端/跨模块接口契约、派单协调、**亲自审阅 diff（承担 Code Review 终审）**、判定验收与用户明确授权后的 Git 提交；研发改动中不直接修改项目文件。
  - **`researcher`（只读调研，`sandbox_mode = "read-only"`）**：大仓库摸底、调用链追踪、跨栈影响分析与日志排错，只返回精炼摘要与 `文件:行号` 证据，保护主代理上下文。
  - **`implementer`（开发实现）**：按派单范围实现、修复并基础自检，支持互斥模块并行。
  - **`tester`（独立测试）**：仅在允许的测试路径内补充边界/异常/回归用例并实跑验证，**不修改业务源码**，发现业务缺陷直接回报证据。
- **S / M / L 分级控 Token**：
  - **S 级（1–2 文件、低风险）**：仅派 1 个 `implementer` → 主代理审 diff 收口（跳过 `researcher` 与 `tester`）；
  - **M 级（常规/跨前后端）**：定契约 → 互斥模块并行 `implementer` → 按需 `tester` 独立验测 → 主代理终审；
  - **L 级（C/C++ 底层、Unity 核心、大重构、复杂 Bug）**：`researcher` 摸底 → 分波次 `implementer` → `tester` 回归验证 → 主代理终审。
- **串行与并行**：存在契约依赖、文件重叠或共享构建/资产锁（如 Unity 资产与编辑器构建、共享 CMake build 目录）时强制串行；只读调研、互斥模块实现优先同轮并行（建议 `max_threads = 3~4`），完成后及时关闭释放并发额度。
- **Git 边界**：默认不自动暂存、提交或推送，不改动原有暂存区；仅当用户明确要求提交/推送且验收通过、范围清楚时，由**主代理直接执行**，所有子代理均不执行 Git 写操作。

## 提示词模板

### 1. 验证提示词（新会话首次检查隔离与三角色）

```text
请按项目的上下文规则，新建一个独立上下文的 researcher 子代理，让它只读根目录生效的代理指引（优先 AGENTS.override.md，否则 AGENTS.md），用不超过 5 行摘要说明：1）谁负责最终验收与 Code Review；2）S 级任务需要拉起哪些子代理；3）纯问答非编码任务是否拉起子代理。同时请主代理确认当前可用角色包含 researcher、implementer、tester，并报告实际派单参数。全程不修改文件，不执行 Git 写操作。
```

### 2. 每次任务提示词

```text
任务：<目标与期望结果>

你是主代理，按当前项目生效的代理指引（AGENTS.override.md / AGENTS.md）先判定任务是否属于研发改动任务及任务分级（S/M/L）：
- 非编码/非改动咨询直接回答，不拉起子代理；
- 研发改动任务由你负责方案拆解、契约定义、派单协调、亲自审阅实际 diff（Code Review 终审）与最终验收，不直接创建、修改或删除项目文件，也不自行接管实现、修复或会改动项目文件的验证。请完成派单、审核、返工和验证闭环，不要只给计划。

允许修改：<路径/范围>
排除范围：<路径/行为>
验收标准：<可观察条件>
验证方法：<拟运行检查与所需证据>
必要背景：<脱离主会话也能理解的上下文>

先检查项目指引、相关代码、当前分支和 git status，保护已有未提交改动，不因无关改动停止安全范围内的独立工作。检查后说明简短计划（含 S/M/L 分级）、允许修改范围、排除范围、验收标准及验证方法。

按分级与成本规则派单：
- S 级（1–2 文件、低风险）直接派 1 个 implementer 实现与自检，跳过 researcher 与 tester；
- M/L 级按需先派只读 researcher 摸底（仅回传精炼摘要与 文件:行号 证据），再由你定契约、派 implementer 实现（互不依赖且路径互斥时同轮并行；涉及共享文件、先后依赖或 Unity/CMake 等强构建锁时串行），需要独立验证时派 tester（仅改测试路径，不改业务源码）补测并实跑。
- 派单默认独立上下文，按当前接口实际可用字段二选一显式设置 fork_context: false 或 fork_turns: "none"，不同时传入，也不传接口不支持的字段。返工优先复用原子代理以命中缓存；连续未收敛、跑偏或上下文膨胀时关闭并新开独立子代理。完成后及时关闭不再复用的子代理以释放并发额度。

子代理完成后由你亲自审阅实际 diff 与新增文件，执行必要的只读验证；会改动项目文件的测试、构建、格式化或生成交由 implementer / tester 执行并审核证据。发现明确缺陷或验证失败时，汇总具体证据一次性派单返工，再审核与验证。仅在范围冲突无法安全处理、缺失必要用户决策或遇到真实技术阻塞时报告具体阻塞。

日常实现、测试、修复和验收不得自动暂存、提交或推送，也不得修改用户原有暂存状态，未获提交指令时保留工作区修改。验收结论、“可以提交”的判断或“具备人工提交条件”的说明均不构成 Git 操作授权。仅当用户明确要求提交或推送，且必要验证审核通过、范围清楚时，由主代理直接执行限定暂存、本地提交或推送（不再为此拉起子代理）；所有子代理均不执行 git add、git commit 或 git push。部署及其他外部写操作仍需用户另行明确授权。

最终报告验收通过、未通过或受阻结论，列出实际验证结果、审查与返工情况、遗留风险与最终工作区状态。尚未提交时，明确回答“是否具备人工提交条件”及依据，建议提交路径仅包含本次任务相关改动；必要验证未通过、未运行或受阻时不得宣称可以提交，应说明尚不能确认及缺失证据。已按用户明确要求提交时，核对实际提交范围、分支、提交哈希和工作区状态后汇报。只报告实际观察到的结果。
```

## 常见问题排查

- **子代理模型不对 / 跨供应商读取失败**：检查 CC Switch 聚合配置中的主/子模型及“经典子代理工具”开关（MultiAgentV2 在跨模型/跨供应商时存在加密载荷不兼容），重启 Codex 并新开会话。
- **`researcher` / `implementer` / `tester` 不可用**：运行 `codex-kit status "<目标目录>"` 或 `codex-kit agents status` 确认角色文件已写入全局 `~/.codex/agents/`（或项目 `.codex/agents/`），重启或新开会话。
- **原 `AGENTS.md` 更新后未生效**：未装 Hook（或仓库配置了 `core.hooksPath`）时执行 `sync`；已装 Hook 则直接新开 Codex 会话加载。
- **旧版 v1 项目如何升级**：在老项目上直接运行 `codex-kit sync "<目标目录>"`，脚本会自动把项目内旧托管的 `.codex/agents/implementer.toml` 迁至全局 3 角色并清理空 `.codex/` 目录（若仍想保留项目级角色，加 `--agents-scope project`）。
- **脚本提示文件已被 Git 跟踪而中止**：说明历史提交中包含了 `AGENTS.override.md` 等文件，建议移出跟踪并加入 `.gitignore`，或确认接受 diff 后加 `--force`。
- **尾部规则被截断**：`AGENTS.override.md` 超 32 KiB 时，在 `~/.codex/config.toml` 调大 `project_doc_max_bytes = 65536` 并重启 Codex。
- **无法并行（只能开 1 个子代理）**：检查 `~/.codex/config.toml` 中 `[agents]` 的 `max_threads` 是否为 `1`（建议改为 `3` 或 `4`，并确认 CC Switch 未覆盖该值）；同时注意已完成但未关闭的子代理也会占用并发额度，修改配置后重启 Codex。
- **上下文隔离与缓存**：核对派单实际参数是否隔离父会话；主/子代理各自维护提示词缓存，返工复用原子代理可命中子代理自身缓存。

## 官方参考

- [CC Switch 聚合模式](https://ccswitch.co/zh/docs/proxy-aggregation.html)
- [Codex 子代理与自定义角色](https://learn.chatgpt.com/docs/agent-configuration/subagents)
- [Codex AGENTS.md 项目指令](https://learn.chatgpt.com/docs/agent-configuration/agents-md)
