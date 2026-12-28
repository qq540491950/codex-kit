# Codex 主代理与子代理协作配置包（全局版 v3.3.1）

本目录是配置包，可克隆到本机任意位置使用。`scripts/codex-kit.mjs`（Node.js 18+，无需 `npm install`，无需 Python）把协作规则、三个子代理角色与托管 Hook 写入当前用户的全局目录 `~/.codex`，可用环境变量 `CODEX_HOME` 指向其他全局目录。安装不需要指定目标项目，不会在项目目录里生成或改动文件。

v3.3.1 沿用 v3 托管格式（`version=3`），可从 v3.0、v3.1、v3.2.x 原地 `install` 或 `sync`，不新增命令。TOML 由随包的 smol-toml 1.9.1（`scripts/vendor/smol-toml/`，含 `LICENSE`、校验与升级说明）直接解析。脚本只改动确有差异的托管内容，所有托管内容均与预期一致时输出“无需修改文件”，不写入文件。主要行为：

- `researcher`、`implementer`、`tester` 统一继承 `config.toml` 中的 `[agents].default_subagent_model` 和 `[agents].default_subagent_reasoning_effort`。在 CC Switch 切换后无需手动 `sync`。
- 从 v3.2.x 升级时运行一次 `install` 或 `sync`，清除受管角色中旧的固定值，并将模型守卫更新为运行时读取配置。已运行的子代理可能继续使用旧设置。
- 包含两条 Codex Hook（`PreToolUse` 与 `PreModelRequest`），合并写入全局 `hooks.json` 并配套 `codex-kit-guard.cjs`。Hook 仅写入磁盘，必须在 Codex 中审核并信任后才会运行。

> 直接用提示词，见 [prompts/setup-subagent.md](prompts/setup-subagent.md)。三节提示词各自独立，可单独复制：第 1 节一键全局安装或更新，第 2 节按旧版项目清单清理，第 3 节全局卸载。

```text
配置包/
├── README.md                      # 使用说明
├── package.json                   # 包信息与版本；直接 node 运行脚本，无需 npm install
├── docs/
│   ├── guide.md                   # 图文手册（CC Switch 可选、安装、验证、模型排查、旧版清理、卸载）
│   └── images/                    # 脱敏后的 CC Switch 界面截图
├── prompts/
│   └── setup-subagent.md          # 提示词（第1节安装或更新，第2节旧版清理，第3节卸载）
├── scripts/
│   ├── codex-kit.mjs              # 命令入口、全局规则与角色、Hook 接入
│   ├── model.mjs                  # 只读解析和校验 config.toml，供命令行检查
│   ├── guard.mjs                  # 托管 Hook 的计划与合并
│   ├── files.mjs                  # 托管文件校验与原子写入
│   ├── legacy.mjs                 # v1/v2 旧项目清理
│   └── vendor/smol-toml/          # 随包 smol-toml 1.9.1（dist/index.cjs、LICENSE、说明）
├── templates/
│   ├── AGENTS.md                  # 全局协作规则模板
│   ├── codex-kit-guard.cjs        # 托管 Hook 配套脚本模板
│   └── .codex/agents/
│       ├── researcher.toml        # 只读调研子代理
│       ├── implementer.toml       # 实现与修复子代理
│       └── tester.toml            # 独立测试子代理
└── test/
    ├── codex-kit.test.mjs         # node --test 回归测试
    └── v3.2.test.mjs              # v3.2 升级、默认值继承与 Hook 回归测试
```

## 写入内容与边界

`install` 与 `sync` 只改动当前用户全局目录里的托管内容。

| 位置 | 内容 | 说明 |
| --- | --- | --- |
| `$CODEX_HOME/AGENTS.md`（默认 `~/.codex/AGENTS.md`） | 带 `codex-subagent-kit:begin-global` 与 `end-global` 标记的规则块 | 只增删这个托管块。原有的个人全局指引、BOM、换行风格与尾部空白原样保留。卸载只删除托管块，块外内容（含安装后新增的个人内容）都保留，只有文件原本不存在且删块后为空时才删除该文件 |
| `$CODEX_HOME/agents/researcher.toml`、`implementer.toml`、`tester.toml` | 三个角色定义 | 首行带 `# codex-subagent-kit:managed version=3` 标记。哈希覆盖角色模板，模型与推理强度由 Codex 继承。`researcher` 的只读是职责约束，`sandbox_mode` 不改变宿主沙箱权限 |
| `$CODEX_HOME/hooks.json`、`$CODEX_HOME/codex-kit-guard.cjs`、`$CODEX_HOME/codex-kit-guard.state.json`、`$CODEX_HOME/codex-kit-alerts.jsonl` | 两条托管 Codex Hook、脚本、状态元数据与告警记录 | 将 `PreToolUse` 与 `PreModelRequest` 两条 Hook 合并进 `hooks.json`，非受管条目按 JSON 语义保留。Hook 仅落盘，需在 Codex 中审核并信任后才可能运行，脚本不会自动信任。状态文件只记录首次 `hooks.json` 是否存在、是否含 hooks 键、空事件名、格式与校验，不含个人 Hook 快照，卸载时移除。告警文件只记录时间与事件名，达到 64 KiB 后停止写入，卸载时保留。这是 Codex Hook，与 Git Hook 无关 |

`install`、`sync`、`status`、`uninstall` 只读写当前用户全局目录，不访问任何项目。只有旧版迁移用的 `cleanup` 会进入旧项目目录。日常命令不会修改 `config.toml`、供应商与模型配置、CC Switch 聚合设置、`multi_agent_v2` 开关、自定义角色文件、项目目录，以及项目里的 `AGENTS.md`、`AGENTS.override.md`、`.gitignore` 和 Git Hook。套件不启用 V2，也不强制切换 CC Switch，不在规则、模板或脚本中硬编码具体模型值。

### 默认模型与推理强度的继承

- `install`、`sync`、`status` 需要 Node.js 18+，直接只读解析 `$CODEX_HOME/config.toml`。脚本只读取 `[agents].default_subagent_model`、可选的 `[agents].default_subagent_reasoning_effort`，以及用于冲突提醒的 `[features].hooks`、现有内联 `[hooks]` 事件（忽略 `[hooks.state]`）。不解析非 TOML 文本，不读取顶层 `model` 作为子代理默认值，不修改 `config.toml`。
- 三个角色均省略 `model` 和 `model_reasoning_effort`，派单时也省略 `model` 和 `reasoning_effort`。切换默认设置后，角色文件、Hook 脚本和托管哈希保持不变。`status` 分别显示两项是否已配置。
- 守卫自带 TOML 解析器。两条 Hook 在需要比较模型时读取脚本同目录的 `config.toml`，不缓存模型值，不检查或改写推理强度。未设置默认模型时跳过模型比较，仍拦截恢复。
- `config.toml` 无效或字段类型不符时，脚本以抽象错误中止且不改动任何文件，不把 `config.toml` 内容输出到日志。`[features].hooks = false` 或已有内联 `[hooks]` 事件时会提醒冲突，但不修改 `config.toml`。
- `status` 在顶层 `model` 与 `[agents].default_subagent_model` 相同时提示“配置文件中主、子默认模型相同，实际会话可覆盖”，不显示模型值，也不阻止安装。
- 配置缺失时由 Codex 决定回退值。已有会话可能沿用旧设置，如仍看到旧模型，请新开会话并核对实际用量。套件不会重载 Codex 或更改已有线程。

### 托管 Hook 与审核信任

- 如果配置文件不可读、TOML 解析失败或模型值无效，守卫拒绝显式指定模型的派单，省略模型的派单仍可继续。观察 Hook 跳过此次比较，错误信息不包含配置内容。
- `PreToolUse` 拦截 V1 接口的 `resume_agent` 恢复调用；配置了默认子代理模型时，还拦截派单时显式指定其他模型的调用，未配置默认模型时只有恢复拦截，不做模型比较。`PreModelRequest` 只观察并记录，不拦截请求。它在每次模型请求前启动一次本机 Node 进程同步执行，超时上限 3 秒，本身不发起模型请求，也不返回拦截结果，超时或出错时同样放行。运行时仍依赖宿主提供的事件标记与用户对 Hook 的信任，宿主未提供标记时不会写入告警；每个请求都有一次本地进程启动开销，观察结果只覆盖宿主触发的事件，不承诺全量审计或锁定模型。告警文件 `codex-kit-alerts.jsonl` 只追加时间和事件名，达到 64 KiB 后停止写入，卸载时保留；`codex-kit-guard.state.json` 只记录首次 `hooks.json` 是否存在、是否含 hooks 键、空事件名、格式与校验，不含个人 Hook 快照，卸载时随托管内容移除，非受管条目按 JSON 语义保留。
- 两条 Hook 与 `codex-kit-guard.cjs` 只由脚本写入磁盘。必须由用户本人在 Codex 桌面版“设置 → Hooks”或 CLI 的 `/hooks` 中审核并信任后才会运行，脚本、提示词与规则都不得自动信任或代替用户确认。更新 `hooks.json` 后可能需要重新审核。
- `hooks.json` 以合并方式维护，只增删本工具的条目，其他工具或用户自己的 Hook 项保留。`uninstall` 会移除本工具托管的 Hook 条目与 guard 脚本，不删除其他 Hook 项。
- 这里的 V1 指旧子代理工具接口（在线续派用 `send_input`，`resume_agent` 仅用于恢复旧线程），V2 指启用 `multi_agent_v2` 后的接口（续派用 `followup_task` 等，没有 `resume_agent`，`send_input` 不是 V2 续派接口）。如需有条件试用 V2，可在新会话使用单次 CLI 命令 `codex --enable multi_agent_v2`，无需修改 `config.toml`，新会话检查实际可用工具；套件不代为启用。Hooks 与 Git 的 `.git/hooks` 无关，套件不安装 Git Hook；旧版清理只负责移除 v1/v2 项目级残留。

### 个人配置与错误保护

`$CODEX_HOME/AGENTS.override.md` 非空时会遮蔽同目录的 `AGENTS.md`。`install` 与 `sync` 遇到非空 override、`agents/` 下的同名非托管角色、无效 `config.toml`、被改动的托管块或角色文件、无法识别或冲突的 Hook 状态时，会在改动任何文件前整体中止并保留现场。`uninstall` 不会被非空 override、同名非托管角色或无效 `config.toml` 阻止，也不读取 `config.toml`。

从 v3.0、v3.1 或 v3.2.x 升级时直接执行 `install` 或 `sync` 即可，托管标记同为 `version=3`，不需要先卸载或清理。安装后各项目继续按各自指引工作。全局规则写明项目及子目录的适用指引优先，业务范围、代码风格、验证方法和 Git 交付要求仍以项目为准。纯问答、代码解释、方案讨论这类非编码对话由主代理直接回答，不拉起子代理。

## 快速开始

1. 准备 Node.js 18+。把配置包克隆到本机任意位置，例如 `git clone --branch main https://github.com/qq540491950/codex-kit.git ~/.codex/codex-kit-repo`，也可直接使用可信本地目录；自动拉取或更新配置包需要 Git。
2. 进入配置包目录，核对来源可信与版本，再预览、安装、复核状态并审核信任 Hook。手动安装无需 `npm link`，直接运行 `node scripts/codex-kit.mjs` 即可；只有想使用 `codex-kit` 短命令时才在配置包目录可选执行 `npm link`，移动或重新克隆目录后需在新目录重新执行 `npm link`，无需 `npm install`。

```bash
cd ~/.codex/codex-kit-repo  # 或你使用的可信本地配置包目录
# 确认 package.json 的 name 为 codex-subagent-kit、version 为 3.3.1；--help 首行以 codex-kit v3.3.1 · 开头
node scripts/codex-kit.mjs --help
node scripts/codex-kit.mjs install --dry-run
node scripts/codex-kit.mjs install
node scripts/codex-kit.mjs status
```

`package.json` 的 `version` 应为 `3.3.1`，`--help` 与 `status` 首行应以 `codex-kit v3.3.1 · ` 开头。远端尚未发布 v3.3.1 时，自动拉取后版本核验会失败并停止，请改用用户明确指定的可信本地 v3.3.1 配置包，不要运行旧脚本或手工改版本号。升级配置包后运行一次 `sync`。以后调整默认子代理设置无需同步。`status` 仅反映磁盘上的托管状态，不代表 Hook 已被信任或已经生效。

3. 打开 Codex 桌面版“设置 → Hooks”或 CLI 的 `/hooks`，逐条审核并信任两条托管 Hook；套件不会自动信任。
4. 新开一个 Codex 会话，发送下方验证提示词确认规则与角色生效。若 `status` 提示未设置默认模型，或提示主、子默认模型相同，按实际用量核对，不要仅凭标签判断。
5. 使用 CC Switch 聚合模式让子代理走低费用模型是可选步骤，截图与设置项见 [图文手册](docs/guide.md)。套件不修改 CC Switch 或 `config.toml`。

想让 Agent 代劳，直接复制 [prompts/setup-subagent.md](prompts/setup-subagent.md) 第 1 节提示词。

## 命令

| 命令 | 作用 |
| --- | --- |
| `install [--dry-run]` | 安装或升级全局规则、三个继承默认设置的角色与两条托管 Hook |
| `sync [--dry-run]` | 使用当前本地模板更新套件，补齐缺失文件。切换默认模型或推理强度无需运行此命令 |
| `status` | 只读核对版本、全局规则、角色、托管 Hook、体积与旧版清单，并给出未设置默认模型、主/子默认模型相同与 Hook 配置冲突提示；不表示 Hook 已被信任或生效 |
| `uninstall [--dry-run]` | 只移除本工具托管的全局内容，包括规则块、三个托管角色、本工具的 Hook 条目、guard 脚本与状态文件。不读取 `config.toml`；保留块外个人内容、告警文件与其他 Hook 项（按 JSON 语义保留） |
| `cleanup --all [--dry-run]` | 仅用于旧版迁移，按 v1/v2 旧清单清理清单内各项目的旧配置。目录不存在时跳过并保留该条记录 |
| `cleanup <目录> [--dry-run]` | 仅用于旧版迁移，按目录清理未登记在旧清单里的旧安装，不用于卸载 v3 全局配置 |

环境变量 `CODEX_HOME` 指定全局目录，默认 `~/.codex`。`CODEX_KIT_REGISTRY` 指定旧版项目清单路径，默认 `$CODEX_HOME/codex-kit-projects.json`，只有 v1/v2 会生成该清单。

`status` 的全局结论有“已安装（完整且最新）”“不完整或需要同步”“未安装”。只有规则块、三个角色与托管 Hook 都存在且与当前模板一致时才显示“已安装（完整且最新）”。Hook 仅落盘，是否已信任、是否生效需要在 Codex 中另行核对。出现同名非托管角色、被改动的托管文件、无效配置或版本过低时，脚本会保留现场并提示或报错，处理办法见手册的异常速查。

## 模型继承与 Hook 速查

| 场景 | 行为 |
| --- | --- |
| `config.toml` 无 `[agents].default_subagent_model` | 角色保持不绑定并警告，仍安装恢复拦截 Hook；只有恢复拦截、不做模型比较，不能保证子代理模型 |
| 在 CC Switch 中切换模型或推理强度 | 确认修改写入同一 `$CODEX_HOME/config.toml`。无需同步，下一次 Hook 比较读取新值 |
| 从 v3.2.x 升级 | 一次 `install` 或 `sync` 即可迁移哈希校验通过的受管角色及守卫。无需卸载 |
| 顶层 `model` 与 `[agents].default_subagent_model` 相同 | `status` 提示“配置文件中主、子默认模型相同，实际会话可覆盖”，不显示模型值，不阻止安装 |
| `[features].hooks = false` 或已有内联 `[hooks]` 事件 | 提醒冲突并保留 `config.toml`；`[hooks.state]` 不计为冲突 |
| Hook 刚写入 | 仅落盘，需在 Codex 桌面版“设置 → Hooks”或 CLI `/hooks` 审核并信任，禁止自动信任 |
| `config.toml` 无效或字段类型不符 | 报抽象错误并中止，不改动文件；`uninstall` 仍可执行 |

## 旧版 v1/v2 项目清理

v1/v2 曾把角色或规则写进项目目录，与上文的 V1/V2 子代理工具接口不是同一概念。从 v1/v2 升级只需更新配置包并执行 `install` 写入全局，旧项目残留用清理命令处理。从 v3.0、v3.1 或 v3.2.x 升级到 v3.3.1 继续沿用 `version=3`，按当前模板同步，同样不向项目写文件，不产生项目残留，无需清理。

```bash
# 先预览旧清单内的全部项目
node scripts/codex-kit.mjs cleanup --all --dry-run
# 确认无误后执行
node scripts/codex-kit.mjs cleanup --all

# 仅当旧安装没有登记在清单里（或清单已丢失）时，进入旧项目根目录单独清理
cd "<旧项目目录>"
node ~/.codex/codex-kit-repo/scripts/codex-kit.mjs cleanup . --dry-run
node ~/.codex/codex-kit-repo/scripts/codex-kit.mjs cleanup .
```

配置包不在 `~/.codex/codex-kit-repo` 时把脚本路径换成实际位置。`sync` 只使用当前本地模板，需要新版模板时先更新配置包。

清理只删除带 v1/v2 托管标记且校验通过的文件、由此变空的 `.codex` 目录、`.git/info/exclude` 与 `post-merge`、`post-checkout`、`post-rewrite` 中的旧标记块，并同步更新旧清单。涉及的文件有项目内 `AGENTS.override.md`、`AGENTS.local.md` 与 `.codex/agents/*.toml`。手写文件、非托管角色、Hook 里的其他逻辑、项目 `AGENTS.md` 与 `.gitignore` 都会保留。遇到文件已被 Git 跟踪、标记块残缺或内容与旧哈希不符时，脚本停止并保留原状。

`cleanup --all` 批量清理时，清单里确实不存在的目录（例如位于当前未接入的外接盘）会被跳过并给出警告，脚本继续清理其他项目，同时保留这条清单记录，所以一次批量清理后旧清单不一定为空。单独清理时 `cleanup .` 或 `cleanup <目录>` 指向不存在的路径仍会直接报错。

清理不会处理项目里手写的 Git 规则，也不会动单独安装的技能，例如 `.agents/rules/git.md`、`.agents/skills/git-commit/SKILL.md`、`.agents/skills/git-push/SKILL.md`。需要一并清理时，先逐项列出候选并取得用户明确授权，再只处理指定条目，业务规则与提交边界保持不变。

也可以复制 [prompts/setup-subagent.md](prompts/setup-subagent.md) 第 2 节提示词让 Agent 预览并清理。

## 提示词示例

### 新会话验证

```text
请按当前生效的上下文规则，新建一个独立上下文的 researcher 子代理，让它只读全局规则与当前项目根目录的代理指引，用不超过 5 行摘要说明 1）谁负责最终验收与 Code Review，2）S 级任务默认由谁实现、项目另有规定时如何处理，3）M 级通常同时保持几个活跃子代理，4）纯问答这类非编码任务是否拉起子代理。再请主代理确认当前可用角色包含 researcher、implementer、tester，说明派单是否为独立上下文，以及派单时是否省略了模型和推理强度参数（不要展示或汇报具体模型值）。全程不修改文件，不执行 Git 写操作，不审核或信任 Hook。
```

### 每次任务

```text
任务：<目标与期望结果>
验收标准：<可观察条件>
验证方法：<拟运行检查与所需证据>
必要背景：<脱离主会话也能理解的上下文>

你是主代理，遵守全局协作规则与当前项目的指引。先判断是否属于研发改动任务并定级（S/M/L），非编码咨询直接回答。S 级由你直接实现、自检并审 diff 验收（项目另有规定时从其规定），M/L 由子代理实现并由你完成拆解、契约、派单、亲自审阅实际 diff 与最终验收的整个闭环，不要只给计划。
```

## 协作规则速览

规则全文在 [templates/AGENTS.md](templates/AGENTS.md)，角色定义在 `templates/.codex/agents/`。

- 主代理按复杂度、风险和工作量分级，文件数仅供参考。范围明确、低风险、工作量小的多文件机械改动也可定为 S 级，默认由主代理直接实现、自检并审 diff 验收（项目另有规定时从其规定）。
- M/L 由主代理拆解需求、确定接口契约和验证方法、协调派单、核对证据并最终验收。实现与修复必须交给 `implementer`，会改动项目文件的验证也由子代理承担。
- `researcher` 只读调研，返回精炼摘要与 `文件:行号` 证据；只读是职责约束，不改变宿主沙箱权限。`implementer` 在派单范围内实现、修复并基础自检。`tester` 只在允许的测试路径补测并独立验证，不修改业务源码。
- M 级（跨模块开发、一般缺陷）按需派 `researcher` 和 `tester`，同时活跃的子代理通常共 1–2 个。L 级（含单文件底层内存或并发风险）须按[分级路由](templates/AGENTS.md#任务分级路由)分阶段执行。
- 接口有先后依赖、修改路径重叠或共享构建锁时串行。独立调研与互斥实现优先同轮并行。并发上限由 `config.toml` 的 `[agents]` 下 `max_concurrent_threads_per_session`（旧别名 `max_threads`）控制，未设置时用 Codex 默认，套件不代为修改。
- 默认独立上下文：按当前接口二选一设置 `fork_context: false` 或 `fork_turns: "none"`。关联任务优先续派仍在线、未关闭的原角色，用完即关；无关任务另开独立上下文。在线续派仅 V1 用 `send_input`，V2 只用 `followup_task` 等可用接口。不调用 `resume_agent` 恢复旧线程（V2 无此接口）。
- 已关闭、失联、状态或模型不明的旧线程不恢复：先核实已落盘结果与在途写入，确需继续且无冲突时用摘要新建独立子代理。已观察到 V1 使用 `resume_agent` 恢复可能把模型设置切回主模型，详见手册的模型排查与隔离实测。
- 同一任务合并派单与反馈，附上已知的 `文件:行号` 或符号、契约、已确认事实和待查问题。任务在途不重复派发、非必要不打断；有独立工作才继续推进，没有可推进事项时收束当前回合并返回或结束当前子任务，收到新通知再继续，不机械轮询，不做无界等待。
- 复用仍有效的证据；信息缺失、变更、冲突或需独立核实时，定向回读。复用验证须确认代码、依赖、环境和参数一致，覆盖充分，命令、退出码与成功证据完整。变更后复验受影响范围，项目强制检查、高风险验证和 L 级独立回归不可省。
- 调用工具先限定范围，避开无关生成目录和依赖。按[工作闭环](templates/AGENTS.md#工作闭环与-git-边界)分级汇报，各级均保留原始退出码及失败、跳过、超时、截断信息，不凭过滤输出判通过。
- 主代理亲自审阅本次全部实际 diff 和新增文件（含未跟踪），高风险改动深查关联影响。返工只复用已审且确认未变的部分，无法区分时重新核对。见[操作示例](docs/guide.md#按需读取与增量审查)。
- 测试待接口稳定后再做（必要基线除外），文档待实现稳定后集中同步。收束与交接按[上下文规则](templates/AGENTS.md#上下文与-token-控制)执行。
- 连接失败先核对状态与已落盘结果，同一故障最多重试 1 次，不盲目拉起、反复唤醒或擅自切换到主模型。工具或环境错误先排障；同一业务缺陷首次按证据修复，再次失败先核对根因和新增证据，没有新证据或重复同一失败时停止盲试，由主代理收束或调整方案，有新证据时再决定返工或拆分，不以固定次数强制继续。
- 派单省略模型和推理强度，让 Codex 使用默认设置。不擅自调整全局模型或供应商配置。仅在路由异常时按实际用量核对并报告。
- 托管 Hook 仅写入磁盘，需在 Codex 桌面版“设置 → Hooks”或 CLI `/hooks` 中审核并信任后才会运行；不自动信任，不因文件存在就宣称已生效。
- 默认不暂存、不提交、不推送，也不修改用户原有暂存状态。仅在用户明确要求提交或推送且必要验证通过后，由主代理执行 Git 写操作，子代理不执行 `git add`、`git commit`、`git push`。

## 常见问题

- **如何确认用的是 3.3.1**。先确认配置包来源可信，再核对 `package.json` 的 `name` 为 `codex-subagent-kit`、`version` 为 `3.3.1`；`--help` 与 `status` 首行应以 `codex-kit v3.3.1 · ` 开头。远端尚未发布 v3.3.1 时，自动拉取后版本校验会失败并停止，请改用用户明确指定的可信本地 v3.3.1 配置包，不要运行旧脚本或手工改版本号。
- **找不到 `researcher` / `implementer` / `tester`**。运行 `node scripts/codex-kit.mjs status` 查看三个角色是否“已托管且最新”，缺失时执行 `sync`，然后新开会话。
- **`config.toml` 报错或字段类型不符**。错误只给出抽象原因和文件路径，不显示配置值；按 TOML 语法与字段要求修正后重试。脚本在写入前中止且不改动文件，`uninstall` 不读取 `config.toml`，仍可执行。
- **本机 Node.js 未安装或版本低于 18**。运行前用 `node --version` 确认 Node.js 18+，不足时先升级 Node.js；不需要 `npm install` 或额外解释器。
- **角色文件里没有模型字段**。这是 v3.3.1 的预期行为。用 `status` 查看默认模型和推理强度是否已配置。未配置模型时，Hook 仍拦截恢复。
- **切换后仍看到旧模型**。确认 CC Switch 与 Codex 使用同一个全局目录，检查是否仍在使用旧线程。已升级的套件无需再次同步。新开会话后按实际请求核对。
- **升级后提示需要同步**。检查逐项输出。旧版角色和守卫需迁移一次，手工修改过的托管文件会保留并报错。
- **Hook 为什么没有拦截**。两条 Hook 仅写入磁盘，需用户本人在 Codex 桌面版“设置 → Hooks”或 CLI `/hooks` 审核并信任后才会运行，更新 `hooks.json` 后可能需要重新审核；`config.toml` 的 `[features].hooks = false` 也会禁用 Hook。套件不会自动信任 Hook。告警文件只记录时间与事件名，达到 64 KiB 后停止写入，卸载时保留。`PreModelRequest` 在每次请求前同步启动本机 Node 观察，超时上限 3 秒，不拦截请求，也不承诺全量审计。
- **`status` 提示主、子默认模型相同**。这只说明 `config.toml` 顶层 `model` 与 `[agents].default_subagent_model` 相同，实际会话仍可覆盖；提示不展示模型值，也不阻止安装。
- **`hooks.json` 里已有自己的 Hook**。脚本只合并两条托管 Hook，非受管条目按 JSON 语义保留；状态文件不含个人 Hook 快照。`config.toml` 中若已有内联 `[hooks]` 事件或 `[features].hooks = false` 会提醒冲突但不改动。`[hooks.state]` 属于状态记录，不计为内联事件冲突。
- **怀疑子代理没走预期模型**。界面模型标签不等于实际请求，以实际请求与用量统计核对。v3.3.1 由 Codex 继承默认设置，实际路由仍可能受会话、客户端或聚合配置影响。V1 在线续派用 `send_input`，`resume_agent` 仅用于恢复旧线程且可能切回主模型；V2 用 `followup_task` 等接口续派，没有 `resume_agent`，`send_input` 不是 V2 续派接口。`PreToolUse` 在配置默认子代理模型时拦截 V1 `resume_agent` 恢复与显式其他模型派单，未配置默认模型时只有恢复拦截，不做模型比较；`PreModelRequest` 每次请求前同步启动本机 Node，只观察并记录到告警文件，短超时且不拦截请求，均需信任后才会运行。详见手册的模型排查与隔离实测（V2 在模型目录 v2 与 v1 下均观察到 B→B，V1 对照为 B→A）。
- **只能同时跑一个子代理**。`config.toml` 中 `[agents]` 的 `max_concurrent_threads_per_session` 是并发上限（旧别名 `max_threads`），未设置时由 Codex 默认决定，按需自行调整，套件不会修改它。
- **旧项目里还有 `.codex/agents/implementer.toml`**。先预览再执行 `cleanup --all`，未登记在清单里的旧项目，进入其根目录用 `cleanup .`。
- **脚本报错说某个文件被改动或冲突**。这是保护机制，脚本不会覆盖该文件。按报错核对对应文件后再决定后续操作。

## 官方参考

- [CC Switch 聚合模式](https://ccswitch.co/zh/docs/proxy-aggregation.html)
- [Codex 子代理与自定义角色](https://learn.chatgpt.com/docs/agent-configuration/subagents)
- [Codex Hooks](https://learn.chatgpt.com/docs/hooks)
- [Codex AGENTS.md 项目指令](https://learn.chatgpt.com/docs/agent-configuration/agents-md)
