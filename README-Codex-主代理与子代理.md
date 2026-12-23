# Codex 主代理与子代理协作配置说明

本目录是**配置包**，不是目标仓库。不要直接在当前目录启动 Codex 应用这套规则。应通过 `scripts/codex-kit.mjs` 将这套配置无侵入地带入目标仓库根目录（或在需要共享给团队时手动复制 `templates/` 中的文件）。本文只说明操作顺序，不提供 CC Switch 的配置字段名，也不修改全局 Codex 配置。

## 文件布局

```text
当前配置包/
├── README-Codex-主代理与子代理.md
├── scripts/
│   └── codex-kit.mjs                  # Node.js 零依赖脚本（install / sync / status / uninstall）
└── templates/                         # 协作规则与角色模板源文件
    ├── AGENTS.md                      # 目标仓库的主代理与子代理协作规则
    └── .codex/
        └── agents/
            └── implementer.toml       # 目标仓库的执行子代理角色
```

## 工作原理（为什么不改原 `AGENTS.md` 也能共存）

Codex 在同一个目录内按 `AGENTS.override.md` → `AGENTS.md` → fallback 的顺序**只加载第一个非空文件**，因此直接放一个 `AGENTS.local.md` 不会被 Codex 自动读取，而直接写一个只含本套规则的 `AGENTS.override.md` 又会屏蔽项目原有的 `AGENTS.md`。

`scripts/codex-kit.mjs` 采用**本地合成 + Git 本地隐藏**方案，兼顾 Codex Desktop / IDE / CLI 全端稳定生效：

1. **原 `AGENTS.md` 与 `.gitignore` 一字不改**：脚本只读取目标项目现有的 `AGENTS.md`。
2. **本地合成 `AGENTS.override.md`**：若目标项目已有 `AGENTS.md`，脚本自动将「原 `AGENTS.md` 全文 + 本套协作规则」合成为 `AGENTS.override.md`；若原项目没有 `AGENTS.md`，则直接由协作规则生成 `AGENTS.override.md`。运行时两套规则同时生效。
3. **本地隐藏，Git 工作区零污染**：脚本将生成的 `AGENTS.override.md`、`.codex/agents/implementer.toml`（以及可选的 `AGENTS.local.md`）写入目标仓库的 `.git/info/exclude`（自动兼容普通 Git 仓库与 Worktree），不改动项目 `.gitignore`，`git status` 保持干净。
4. **防误覆盖与可追溯**：脚本写入的文件均带托管头与 SHA-256 校验值，不会静默覆盖已有手写文件，并支持随时检查过期状态、重新同步或无痕卸载。

## 操作顺序

1. 在 CC Switch 的 Codex 聚合页，选择用于主代理的供应商并设为默认供应商。
2. 将用于子代理的供应商及目标模型加入聚合，确认该模型出现在 Codex 模型列表中。
3. 在聚合设置中把子代理模型选为准备用于执行任务的模型，推理强度选择该模型支持的档位，或使用模型默认值。
4. 确认已开启“聚合模式下子 agent 用经典工具”，然后按 CC Switch 提示重启 Codex 或编辑器窗口。
5. 使用 Node.js 脚本（Node 18+，无需安装依赖）将配置无侵入带入目标仓库：

```bash
node scripts/codex-kit.mjs install "<目标仓库路径>"
```

   如需在目标仓库内保留一份可单独微调的 `AGENTS.local.md`（由脚本将 `AGENTS.md` + `AGENTS.local.md` 合成为 `AGENTS.override.md`），可追加 `--with-local`：

```bash
node scripts/codex-kit.mjs install "<目标仓库路径>" --with-local
```

   > 若希望把这套协作规则直接提交进团队仓库共享（而非本地隐藏），也可以按传统方式手动把 `templates/AGENTS.md` 合并到目标仓库的 `AGENTS.md`，并复制 `templates/.codex/agents/implementer.toml` 到目标仓库的 `.codex/agents/implementer.toml`。

6. 在 Codex Desktop / IDE 中打开目标仓库（或重新打开/新开一个会话），确认主代理和子代理各自使用预期模型，并确认 `implementer` 角色可用。
7. 发送下面的验证提示词与任务提示词，让主代理按闭环执行。

角色规则不绑定模型。代理指引（`AGENTS.override.md` / `AGENTS.md`）约定主代理与子代理的分工、派单方式和上下文管理规则，`implementer.toml` 定义执行子代理职责。具体由哪个模型担任哪个角色，由运行时的模型设置决定。更换模型不需要修改仓库里的协作规则。

## 脚本管理（推荐）

脚本路径：`scripts/codex-kit.mjs`，支持 4 个子命令：

```bash
# 查看完整帮助
node scripts/codex-kit.mjs --help

# 1. 带入目标项目（可加 --dry-run 先预览，不落盘）
node scripts/codex-kit.mjs install "D:\repos\my-project"
node scripts/codex-kit.mjs install "D:\repos\my-project" --dry-run
node scripts/codex-kit.mjs install "D:\repos\my-project" --with-local

# 2. 检查目标项目状态（原 AGENTS.md / 模板是否更新、字节体积是否超 32 KiB、Git 忽略状态）
node scripts/codex-kit.mjs status "D:\repos\my-project"

# 3. 原项目 AGENTS.md 被团队更新（如 git pull 后）、本地微调了 AGENTS.local.md 或本模板更新后，一键重新合成同步
node scripts/codex-kit.mjs sync "D:\repos\my-project"
# 若在 --with-local 模式下希望用最新模板覆盖刷新 AGENTS.local.md（覆盖前自动备份）：
node scripts/codex-kit.mjs sync "D:\repos\my-project" --update-local

# 4. 从目标项目无痕卸载（仅删除本脚本托管的文件、空 .codex 目录和 .git/info/exclude 块）
node scripts/codex-kit.mjs uninstall "D:\repos\my-project"
# 卸载时保留 AGENTS.local.md（同时保留其 exclude 忽略项）：
node scripts/codex-kit.mjs uninstall "D:\repos\my-project" --keep-local
```

常用保护行为说明：

- **冲突保护**：如果目标项目已经存在非本脚本托管的 `AGENTS.override.md` 或 `.codex/agents/implementer.toml`，脚本默认报错中止，不会静默覆盖；显式传 `--force` 时会先生成 `.bak.<时间戳>` 备份再覆盖。
- **保护本地定制**：在 `--with-local` 模式下，普通 `sync` 只会重新读取你的 `AGENTS.local.md` 和原 `AGENTS.md` 合成 `AGENTS.override.md`，不会覆盖你的微调；`uninstall` 检测到 `AGENTS.local.md` 被修改过时也会默认保留（追加 `--force` 可强制删除）。
- **体积预警**：Codex 默认 `project_doc_max_bytes` 为 32 KiB（32,768 bytes），合成结果超过该阈值时脚本会自动发出警告。

## 目标仓库里的分工

- **主代理**负责需求分析、读取项目指引、计划拆分、派单、进度协调、审阅实际 diff 与新增文件、执行必要的非修改性验证、判定验收和向人工汇报。
- **主代理不得直接创建、修改或删除项目文件，也不得自行接管实现和修复。**代码、文档、配置、测试、集成及冲突修复等任何项目文件改动，均交给执行子代理。验收验证如可能改动项目文件，也交由子代理执行并审核证据。
- **子代理**按主代理给定范围实现、修复并运行测试自检，向主代理报告实际 diff、改动文件、实际命令与观察结果和遗留问题，不自行宣布最终验收通过或具备人工提交条件。
- 主代理需要执行任何项目文件改动时调用 `implementer` 角色，并在派单中明确目标、允许修改范围、排除范围、完成条件和所需证据。
- 验证失败时，主代理提供具体证据并调整计划，重新派单给子代理修复，再审核和验证。避免并行子代理修改重叠文件或代码区域。
- 只有范围冲突无法安全处理、缺失必要用户决策或遇到真实技术阻塞时才报告具体阻塞。安全范围内的独立工作继续执行。
- 双方均不得执行 `git add`、`git commit`，不得自动暂存或提交，也不得修改用户原有暂存状态。任务结束后保留工作区修改，由人工决定是否提交及如何操作。验收结论、“可以提交”的判断或“具备人工提交条件”的说明均不构成 Git 操作授权。推送、部署及其他外部写操作仍需用户另行明确授权。

## 子代理上下文管理

- 主代理默认以独立上下文启动 `implementer`，不继承主会话的对话历史。按当前派单接口的实际可用字段二选一显式设置，支持 `fork_context` 时传 `fork_context: false`，支持 `fork_turns` 时传 `fork_turns: "none"`。两者不同时传入，也不传接口不支持的字段。没有对应字段时按实际接口能力操作，不能保证隔离时如实说明。这些参数只在派单时使用，不要写进 TOML。
- 独立派单要写清目标、必要背景、允许修改的路径、排除范围、验收标准和验证方法，让子代理自行读取项目指引和相关文件。返工优先复用原子代理并补充问题证据和修复范围，原子代理不可用时向新子代理提供必要的进展摘要，默认仍使用独立上下文。只有任务确实依赖完整对话历史且无法通过派单说明和必要摘要传递时，才允许继承完整历史。

在目标仓库的新会话中发送下面的提示词。检查派单记录中的实际参数和子会话是否继承了主会话历史。子代理的自述仅供参考。

```text
请按项目的上下文规则新建一个独立的 implementer 子代理，让它只读根目录生效的代理指引（优先 AGENTS.override.md，否则 AGENTS.md），说明谁负责最终验收。请主代理报告实际使用的派单参数和子代理的结论。全程不修改文件，不执行 Git 写操作。
```

## 每次任务提示词

```text
任务：<目标与期望结果>

你是主代理，按当前项目生效的代理指引（AGENTS.override.md / AGENTS.md）负责需求分析、读取项目指引、计划拆分、派单、进度协调、审核和验收，不直接创建、修改或删除项目文件，也不自行接管实现和修复。代码、文档、配置、测试、集成、冲突修复等任何项目文件改动，以及可能改动项目文件的验证，均交给 implementer 子代理。请完成派单、审核、返工和验证闭环，不要只给计划。

允许修改：<路径/范围>
排除范围：<路径/行为>
验收标准：<可观察条件>
验证方法：<拟运行检查与所需证据>
必要背景：<脱离主会话也能理解的上下文>

先检查项目指引、相关代码、当前分支和 git status，保护已有未提交改动，不因无关改动停止安全范围内的独立工作。检查后说明简短计划、允许修改范围、排除范围、验收标准及验证方法。

向 implementer 派单时按当前项目代理指引的“子代理上下文管理”规则执行，默认独立上下文，按当前接口实际可用字段二选一显式设置 fork_context: false 或 fork_turns: "none"，不同时传入，也不传接口不支持的字段。派单要能独立执行，返工优先复用原子代理，原子代理不可用时向新子代理提供必要进展摘要。

子代理完成后审阅实际 diff 与新增文件，执行必要的非修改性验证。会改动项目文件的测试、构建、格式化、生成或其他验证交由子代理执行，并审核命令结果与证据。验证失败时给出具体证据、调整计划并重新派单，再审核和验证。仅在范围冲突无法安全处理、缺失必要用户决策或遇到真实技术阻塞时报告具体阻塞。

双方均不得执行 git add、git commit，不得自动暂存或提交，也不得修改用户原有暂存状态。任务结束后保留工作区修改，由人工决定是否提交及如何操作。验收结论、“可以提交”的判断或“具备人工提交条件”的说明均不构成 Git 操作授权。推送、部署及其他外部写操作仍需用户另行明确授权。

最终报告验收通过、未通过或受阻的结论，列出实际验证结果、审核与返工情况、遗留风险、最终工作区状态、建议人工提交的路径，并明确回答“是否具备人工提交条件”及依据。必要验证未通过、未运行或受阻时不得宣称可以提交，应说明尚不能确认及缺失证据。建议人工提交路径只包含本次任务相关改动，不得包含无关改动。只报告实际观察到的结果。
```

## 交付说明

- 子代理向主代理交付实际 diff、改动文件、实际命令与观察结果及遗留问题，不自行宣布最终验收通过或具备人工提交条件。
- 主代理向人工交付验收通过、未通过或受阻的结论，实际验证结果、审核与返工情况、遗留风险、最终工作区状态、建议人工提交路径及“是否具备人工提交条件”的依据。
- 必要验证未通过、未运行或受阻时，主代理不得宣称可以提交，应明确尚不能确认及缺失证据。建议人工提交路径只包含本次任务相关改动，不得包含无关改动。

## 排查

- 子代理没有使用预期模型。回到 CC Switch 聚合设置核对主代理模型和子代理模型，确认目标模型仍已发布。新开会话后验证，并查看 CC Switch 的请求或用量记录。
- `implementer` 不可用。确认文件位于目标仓库的 `.codex/agents/implementer.toml`，并确认当前 Codex 版本支持项目级角色。重启或新开会话。
- 跨供应商任务读取失败。回到 CC Switch 聚合设置确认经典子代理工具已开启，并按提示重启 Codex。
- 子代理出现父会话内容或启动时提示上下文压缩。核对实际派单参数以及是否继承父会话历史，仅凭提示内容无法判断是否隔离，长任务仍可能压缩。
- 团队更新了目标项目的 `AGENTS.md` 后未生效。运行 `node scripts/codex-kit.mjs status "<目标仓库路径>"` 检查，并执行 `sync` 重新合成 `AGENTS.override.md`，随后在 Codex 中新开会话。
- 合成后的 `AGENTS.override.md` 超过 32 KiB 导致尾部协作规则被截断。在 `~/.codex/config.toml` 中调大 `project_doc_max_bytes`（例如 `project_doc_max_bytes = 65536`），重启 Codex 后生效。
- 主代理与子代理的提示词缓存由各自的上游维护，互不共享。调用子代理不会主动清空主代理的缓存。工具结果变化会改变后续请求内容和缓存命中范围。

## 官方参考

- [CC Switch 聚合模式](https://ccswitch.co/zh/docs/proxy-aggregation.html)
- [Codex 子代理与自定义角色](https://learn.chatgpt.com/docs/agent-configuration/subagents)
- [Codex AGENTS.md 项目指令](https://learn.chatgpt.com/docs/agent-configuration/agents-md)
