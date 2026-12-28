# Codex 主代理与子代理协作配置包（全局版 v3.2.1）

本目录是配置包，可克隆到本机任意位置使用。`scripts/codex-kit.mjs`（Node.js 18+，无需 `npm install`，无需 Python）把协作规则、三个子代理角色与托管 Hook 写入当前用户的全局目录 `~/.codex`，可用环境变量 `CODEX_HOME` 指向其他全局目录。安装不需要指定目标项目，不会在项目目录里生成或改动文件。

v3.2.1 沿用 v3 托管格式（`version=3`），可从 v3.0、v3.1、v3.2.0 原地 `install` 或 `sync`，不新增命令。TOML 由随包的 smol-toml 1.9.1（`scripts/vendor/smol-toml/`，含 `LICENSE`、校验与升级说明）直接解析。脚本只改动确有差异的托管内容，所有托管内容均与预期一致时输出“无需修改文件”，不写入文件。主要行为：

- `install`、`sync`、`status` 只读解析 `config.toml`；`install` 与 `sync` 把 `[agents]` 下的 `default_subagent_model` 与可选 `default_subagent_reasoning_effort` 动态写入三个托管角色并并入原有 `version=3` 哈希，`status` 只读比较并提示是否需要同步，不写入。
- 未配置默认子代理模型时角色保持不绑定并明确警告；先前已固定模型而后从配置移除时，`install` 与 `sync` 拒绝静默降级。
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
│   ├── model.mjs                  # 随包 smol-toml 解析 config.toml 并渲染角色模型字段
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
    └── v3.2.test.mjs              # v3.2 模型绑定与 Hook 回归测试
```

## 写入内容与边界

`install` 与 `sync` 只改动当前用户全局目录里的托管内容。

| 位置 | 内容 | 说明 |
| --- | --- | --- |
| `$CODEX_HOME/AGENTS.md`（默认 `~/.codex/AGENTS.md`） | 带 `codex-subagent-kit:begin-global` 与 `end-global` 标记的规则块 | 只增删这个托管块。原有的个人全局指引、BOM、换行风格与尾部空白原样保留。卸载只删除托管块，块外内容（含安装后新增的个人内容）都保留，只有文件原本不存在且删块后为空时才删除该文件 |
| `$CODEX_HOME/agents/researcher.toml`、`implementer.toml`、`tester.toml` | 三个角色定义 | 首行带 `# codex-subagent-kit:managed version=3` 标记。`config.toml` 的 `[agents].default_subagent_model` 有值时，脚本把 `model` 与可选的 `model_reasoning_effort` 写成合法 TOML 写入角色并计入原 `version=3` 哈希；未设置时角色保持不绑定。`researcher` 的只读是职责约束，角色文件里的 `sandbox_mode` 不改变宿主沙箱权限 |
| `$CODEX_HOME/hooks.json`、`$CODEX_HOME/codex-kit-guard.cjs`、`$CODEX_HOME/codex-kit-guard.state.json`、`$CODEX_HOME/codex-kit-alerts.jsonl` | 两条托管 Codex Hook、脚本、状态元数据与告警记录 | 将 `PreToolUse` 与 `PreModelRequest` 两条 Hook 合并进 `hooks.json`，非受管条目按 JSON 语义保留。Hook 仅落盘，需在 Codex 中审核并信任后才可能运行，脚本不会自动信任。状态文件只记录首次 `hooks.json` 是否存在、是否含 hooks 键、空事件名、格式与校验，不含个人 Hook 快照，卸载时移除。告警文件只记录时间与事件名，达到 64 KiB 后停止写入，卸载时保留。这是 Codex Hook，与 Git Hook 无关 |

`install`、`sync`、`status`、`uninstall` 只读写当前用户全局目录，不访问任何项目。只有旧版迁移用的 `cleanup` 会进入旧项目目录。日常命令不会修改 `config.toml`、供应商与模型配置、CC Switch 聚合设置、`multi_agent_v2` 开关、自定义角色文件、项目目录，以及项目里的 `AGENTS.md`、`AGENTS.override.md`、`.gitignore` 和 Git Hook。套件不启用 V2，也不强制切换 CC Switch，不在规则、模板或脚本中硬编码具体模型值。

### 模型动态绑定与防静默降级

- `install`、`sync`、`status` 需要 Node.js 18+，直接只读解析 `$CODEX_HOME/config.toml`。脚本只读取 `[agents].default_subagent_model`、可选的 `[agents].default_subagent_reasoning_effort`，以及用于冲突提醒的 `[features].hooks`、现有内联 `[hooks]` 事件（忽略 `[hooks.state]`）。不解析非 TOML 文本，不读取顶层 `model` 作为子代理默认值，不修改 `config.toml`。
- `config.toml` 不存在或未设置 `default_subagent_model` 时，三个角色保持不绑定并输出明确警告。配置了 `default_subagent_model` 时，`model` 与可选的 `model_reasoning_effort` 写入受管角色。修改 `config.toml` 中的模型或推理设置后，需要运行 `codex-kit sync`（或 `install`）才会更新角色，`status` 会提示“需要同步”。
- 如果受管角色已经写入固定模型，而 `config.toml` 之后不再设置 `default_subagent_model`，`install` 与 `sync` 会拒绝并保持原状，避免静默降级；`status` 会报告需要同步并给出警告。确需解除固定时，按报错提示先 `uninstall` 再 `install`。
- `config.toml` 无效或字段类型不符时，脚本以抽象错误中止且不改动任何文件，不把 `config.toml` 内容输出到日志。`[features].hooks = false` 或已有内联 `[hooks]` 事件时会提醒冲突，但不修改 `config.toml`。
- `status` 在顶层 `model` 与 `[agents].default_subagent_model` 相同时提示“配置文件中主、子默认模型相同，实际会话可覆盖”，不显示模型值，也不阻止安装。
- 角色固定值仍可能被会话、客户端或宿主覆盖。未配置默认模型时角色不绑定，套件无法判断或保证子代理实际使用的模型，也不承诺锁定路由。

### 托管 Hook 与审核信任

- `PreToolUse` 拦截 V1 接口的 `resume_agent` 恢复调用；配置了默认子代理模型时，还拦截派单时显式指定其他模型的调用，未配置默认模型时只有恢复拦截，不做模型比较。`PreModelRequest` 只观察并记录，不拦截请求。它在每次模型请求前启动一次本机 Node 进程同步执行，超时上限 3 秒，本身不发起模型请求，也不返回拦截结果，超时或出错时同样放行。运行时仍依赖宿主提供的事件标记与用户对 Hook 的信任，宿主未提供标记时不会写入告警；每个请求都有一次本地进程启动开销，观察结果只覆盖宿主触发的事件，不承诺全量审计或锁定模型。告警文件 `codex-kit-alerts.jsonl` 只追加时间和事件名，达到 64 KiB 后停止写入，卸载时保留；`codex-kit-guard.state.json` 只记录首次 `hooks.json` 是否存在、是否含 hooks 键、空事件名、格式与校验，不含个人 Hook 快照，卸载时随托管内容移除，非受管条目按 JSON 语义保留。
- 两条 Hook 与 `codex-kit-guard.cjs` 只由脚本写入磁盘。必须由用户本人在 Codex 桌面版“设置 → Hooks”或 CLI 的 `/hooks` 中审核并信任后才会运行，脚本、提示词与规则都不得自动信任或代替用户确认。更新 `hooks.json` 后可能需要重新审核。
- `hooks.json` 以合并方式维护，只增删本工具的条目，其他工具或用户自己的 Hook 项保留。`uninstall` 会移除本工具托管的 Hook 条目与 guard 脚本，不删除其他 Hook 项。
- 这里的 V1 指旧子代理工具接口（在线续派用 `send_input`，`resume_agent` 仅用于恢复旧线程），V2 指启用 `multi_agent_v2` 后的接口（续派用 `followup_task` 等，没有 `resume_agent`，`send_input` 不是 V2 续派接口）。如需有条件试用 V2，可在新会话使用单次 CLI 命令 `codex --enable multi_agent_v2`，无需修改 `config.toml`，新会话检查实际可用工具；套件不代为启用。Hooks 与 Git 的 `.git/hooks` 无关，套件不安装 Git Hook；旧版清理只负责移除 v1/v2 项目级残留。

### 个人配置与错误保护

`$CODEX_HOME/AGENTS.override.md` 非空时会遮蔽同目录的 `AGENTS.md`。`install` 与 `sync` 遇到非空 override、`agents/` 下的同名非托管角色、无效 `config.toml`、被改动的托管块或角色文件、无法识别或冲突的 Hook 状态时，会在改动任何文件前整体中止并保留现场。`uninstall` 不会被非空 override、同名非托管角色或无效 `config.toml` 阻止，也不读取 `config.toml`。

从 v3.0、v3.1 或 v3.2.0 升级时直接执行 `install` 或 `sync` 即可，托管标记同为 `version=3`，不需要先卸载或清理。安装后各项目继续按各自指引工作。全局规则写明项目及子目录的适用指引优先，业务范围、代码风格、验证方法和 Git 交付要求仍以项目为准。纯问答、代码解释、方案讨论这类非编码对话由主代理直接回答，不拉起子代理。

## 快速开始

1. 准备 Node.js 18+。把配置包克隆到本机任意位置，例如 `git clone --branch main https://github.com/qq540491950/codex-kit.git ~/.codex/codex-kit-repo`，也可直接使用可信本地目录；自动拉取或更新配置包需要 Git。
2. 进入配置包目录，核对来源可信与版本，再预览、安装、复核状态并审核信任 Hook。手动安装无需 `npm link`，直接运行 `node scripts/codex-kit.mjs` 即可；只有想使用 `codex-kit` 短命令时才在配置包目录可选执行 `npm link`，移动或重新克隆目录后需在新目录重新执行 `npm link`，无需 `npm install`。

```bash
cd ~/.codex/codex-kit-repo  # 或你使用的可信本地配置包目录
# 确认 package.json 的 name 为 codex-subagent-kit、version 为 3.2.1；--help 首行以 codex-kit v3.2.1 · 开头
node scripts/codex-kit.mjs --help
node scripts/codex-kit.mjs install --dry-run
node scripts/codex-kit.mjs install
node scripts/codex-kit.mjs status
```

`package.json` 的 `version` 应为 `3.2.1`，`--help` 与 `status` 首行应以 `codex-kit v3.2.1 · ` 开头。远端尚未发布 v3.2.1 时，自动拉取后版本核验会失败并停止，请改用用户明确指定的可信本地 v3.2.1 配置包，不要运行旧脚本或手工改版本号。升级配置包或修改 `config.toml` 默认子代理设置后运行 `sync`。`status` 仅反映磁盘上的托管状态，不代表 Hook 已被信任或已经生效。

3. 打开 Codex 桌面版“设置 → Hooks”或 CLI 的 `/hooks`，逐条审核并信任两条托管 Hook；套件不会自动信任。
4. 新开一个 Codex 会话，发送下方验证提示词确认规则与角色生效。若 `status` 提示角色保持不绑定，或提示主、子默认模型相同，按实际用量核对，不要仅凭标签判断。
5. 使用 CC Switch 聚合模式让子代理走低费用模型是可选步骤，截图与设置项见 [图文手册](docs/guide.md)。套件不修改 CC Switch 或 `config.toml`。

想让 Agent 代劳，直接复制 [prompts/setup-subagent.md](prompts/setup-subagent.md) 第 1 节提示词。

## 命令

| 命令 | 作用 |
| --- | --- |
| `install [--dry-run]` | 写入或更新全局规则托管块、三个角色（按 `config.toml` 动态绑定模型与推理设置）以及两条托管 Hook |
| `sync [--dry-run]` | 与 `install` 相同的同步逻辑，补齐缺失文件，并在修改 `config.toml` 默认模型或推理设置后刷新角色。只使用当前本地模板，不拉取远端 |
| `status` | 只读核对版本、全局规则、角色、托管 Hook、体积与旧版清单，并给出未绑定模型、主/子默认模型相同与 Hook 配置冲突提示；不表示 Hook 已被信任或生效 |
| `uninstall [--dry-run]` | 只移除本工具托管的全局内容，包括规则块、三个托管角色、本工具的 Hook 条目、guard 脚本与状态文件。不读取 `config.toml`；保留块外个人内容、告警文件与其他 Hook 项（按 JSON 语义保留） |
| `cleanup --all [--dry-run]` | 仅用于旧版迁移，按 v1/v2 旧清单清理清单内各项目的旧配置。目录不存在时跳过并保留该条记录 |
| `cleanup <目录> [--dry-run]` | 仅用于旧版迁移，按目录清理未登记在旧清单里的旧安装，不用于卸载 v3 全局配置 |

环境变量 `CODEX_HOME` 指定全局目录，默认 `~/.codex`。`CODEX_KIT_REGISTRY` 指定旧版项目清单路径，默认 `$CODEX_HOME/codex-kit-projects.json`，只有 v1/v2 会生成该清单。

`status` 的全局结论有“已安装（完整且最新）”“不完整或需要同步”“未安装”。只有规则块、三个角色与托管 Hook 都存在且与当前模板一致时才显示“已安装（完整且最新）”。Hook 仅落盘，是否已信任、是否生效需要在 Codex 中另行核对。出现同名非托管角色、被改动的托管文件、无效配置或版本过低时，脚本会保留现场并提示或报错，处理办法见手册的异常速查。

## 模型绑定与 Hook 速查

| 场景 | 行为 |
| --- | --- |
| `config.toml` 无 `[agents].default_subagent_model` | 角色保持不绑定并警告，仍安装恢复拦截 Hook；只有恢复拦截、不做模型比较，不能保证子代理模型 |
| 新增或修改默认模型、推理设置 | 角色显示“需要同步”，执行 `sync` 后更新，不改 `config.toml` |
| 固定模型后被移除默认模型 | `sync`/`install` 拒绝静默降级并保持原状；`status` 报告需要同步。确需解除固定时先 `uninstall` 再 `install` |
| 顶层 `model` 与 `[agents].default_subagent_model` 相同 | `status` 提示“配置文件中主、子默认模型相同，实际会话可覆盖”，不显示模型值，不阻止安装 |
| `[features].hooks = false` 或已有内联 `[hooks]` 事件 | 提醒冲突并保留 `config.toml`；`[hooks.state]` 不计为冲突 |
| Hook 刚写入 | 仅落盘，需在 Codex 桌面版“设置 → Hooks”或 CLI `/hooks` 审核并信任，禁止自动信任 |
| `config.toml` 无效或字段类型不符 | 报抽象错误并中止，不改动文件；`uninstall` 仍可执行 |

## 旧版 v1/v2 项目清理

v1/v2 曾把角色或规则写进项目目录，与上文的 V1/V2 子代理工具接口不是同一概念。从 v1/v2 升级只需更新配置包并执行 `install` 写入全局，旧项目残留用清理命令处理。从 v3.0、v3.1 或 v3.2.0 升级到 v3.2.1 继续沿用 `version=3`，按当前模板与 `config.toml` 同步，同样不向项目写文件，不产生项目残留，无需清理。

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
请按当前生效的上下文规则，新建一个独立上下文的 researcher 子代理，让它只读全局规则与当前项目根目录的代理指引，用不超过 5 行摘要说明 1）谁负责最终验收与 Code Review，2）S 级任务默认由谁实现、项目另有规定时如何处理，3）M 级通常同时保持几个活跃子代理，4）纯问答这类非编码任务是否拉起子代理。再请主代理确认当前可用角色包含 researcher、implementer、tester，说明派单是否为独立上下文，以及工具是否提示角色按用户 config.toml 动态绑定模型（不要展示或汇报具体模型值）。全程不修改文件，不执行 Git 写操作，不审核或信任 Hook。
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

- 主代理负责需求拆解、接口契约、派单协调、定位与验证方法、亲自审阅实际 diff 与新增文件并最终验收。S 级（1–2 个文件、范围清晰、低风险）默认由主代理直接实现、自检并审 diff（项目另有规定时从其规定）；M/L 任务的实现、修复和会改动项目文件的验证由子代理承担。
- `researcher` 只读调研，返回精炼摘要与 `文件:行号` 证据；只读是职责约束，不改变宿主沙箱权限。`implementer` 在派单范围内实现、修复并自检，互斥模块可并行。`tester` 只在允许的测试路径补测并实跑验证，不修改业务源码。
- M 级（多文件、跨模块、一般缺陷）按需先派 `researcher`，定契约后通常同时保持 1–2 个活跃子代理（含互斥 `implementer`），需要时派 `tester`，主代理审 diff 与证据后验收。“1–2”指同时活跃子代理总数，常规任务控制在 1–2 个。
- L 级（C/C++ 底层、Unity 核心、大重构、复杂疑难）先摸底、分波次实现，派 `tester` 独立回归，主代理深度审 diff。
- 存在接口先后依赖、修改路径重叠或共享构建锁（Unity 资产与编辑器构建、共享 CMake build 目录）时串行。只读调研与互斥实现优先同轮并行，完成或不再复用时及时关闭子代理。并发上限由 `config.toml` 的 `[agents]` 下 `max_concurrent_threads_per_session`（旧别名 `max_threads`）控制，未设置时用 Codex 默认，套件不代为修改。
- 默认独立上下文：按当前接口二选一设置 `fork_context: false` 或 `fork_turns: "none"`。仅对仍在线、未关闭、确有必要的原子代理短续派：V1 在线续派用 `send_input`，`resume_agent` 只用于恢复旧线程，一律不调用 `resume_agent` 等恢复；V2 续派只用当前实际可用的 `followup_task` 等接口，V2 没有 `resume_agent`，`send_input` 不是 V2 续派接口，不调用不存在的工具。
- 已关闭、失联或宿主重启后无法确认模型的旧线程不恢复：先核实已落盘结果与在途写入，确需继续且无冲突时用摘要新建独立子代理。已观察到 V1 使用 `resume_agent` 恢复可能把模型设置切回主模型，详见手册的模型排查与隔离实测。
- 双方按需局部读取并去重，输出精简；审查按阶段增量进行；测试待接口稳定后再做（必要基线除外），文档待实现稳定后集中同步。可见上下文且单次输入约达窗口 70%，或连续 2 轮无实质进展时先收束并汇报，确需继续再以摘要交接新独立线程；看不到上下文时不查日志估算，以停滞、反复读取为信号。
- 连接失败先核对状态与已落盘结果，同一故障最多重试 1 次，不盲目拉起、反复唤醒或擅自切换到主模型。
- 规则不指定或硬编码模型或供应商；角色文件可由安装脚本按用户 `config.toml` 的默认子代理设置动态绑定，修改后需 `sync`。角色固定值、Hook 与规则都不保证锁定模型或路由；只在怀疑路由异常时按真实用量核对并如实报告，不擅自调整全局模型或供应商配置，不为查模型频繁读取日志。
- 托管 Hook 仅写入磁盘，需在 Codex 桌面版“设置 → Hooks”或 CLI `/hooks` 中审核并信任后才会运行；不自动信任，不因文件存在就宣称已生效。
- 默认不暂存、不提交、不推送，也不修改用户原有暂存状态。仅在用户明确要求提交或推送且必要验证通过后，由主代理执行 Git 写操作，子代理不执行 `git add`、`git commit`、`git push`。

## 常见问题

- **如何确认用的是 3.2.1**。先确认配置包来源可信，再核对 `package.json` 的 `name` 为 `codex-subagent-kit`、`version` 为 `3.2.1`；`--help` 与 `status` 首行应以 `codex-kit v3.2.1 · ` 开头。远端尚未发布 v3.2.1 时，自动拉取后版本校验会失败并停止，请改用用户明确指定的可信本地 v3.2.1 配置包，不要运行旧脚本或手工改版本号。
- **找不到 `researcher` / `implementer` / `tester`**。运行 `node scripts/codex-kit.mjs status` 查看三个角色是否“已托管且最新”，缺失时执行 `sync`，然后新开会话。
- **`config.toml` 报错或字段类型不符**。错误只给出抽象原因和文件路径，不显示配置值；按 TOML 语法与字段要求修正后重试。脚本在写入前中止且不改动文件，`uninstall` 不读取 `config.toml`，仍可执行。
- **本机 Node.js 未安装或版本低于 18**。运行前用 `node --version` 确认 Node.js 18+，不足时先升级 Node.js；不需要 `npm install` 或额外解释器。
- **角色没有绑定模型或提示未设置默认模型**。确认 `config.toml` 的 `[agents]` 下设置了 `default_subagent_model`，按需设置 `default_subagent_reasoning_effort`，再运行 `sync`。未设置时角色保持不绑定并警告，仍会安装拦截恢复 Hook；此时无法保证子代理实际使用的模型。
- **修改模型或推理设置后角色没变**。`config.toml` 不会被脚本修改，修改后需运行 `sync`（或 `install`）刷新角色，再用 `status` 确认“已托管且最新”。
- **移除默认模型后 `sync` 报错**。这是防止已固定模型被静默降级的保护。恢复配置或按提示先 `uninstall` 再 `install` 解除固定；不要手工编辑受管角色文件。
- **Hook 为什么没有拦截**。两条 Hook 仅写入磁盘，需用户本人在 Codex 桌面版“设置 → Hooks”或 CLI `/hooks` 审核并信任后才会运行，更新 `hooks.json` 后可能需要重新审核；`config.toml` 的 `[features].hooks = false` 也会禁用 Hook。套件不会自动信任 Hook。告警文件只记录时间与事件名，达到 64 KiB 后停止写入，卸载时保留。`PreModelRequest` 在每次请求前同步启动本机 Node 观察，超时上限 3 秒，不拦截请求，也不承诺全量审计。
- **`status` 提示主、子默认模型相同**。这只说明 `config.toml` 顶层 `model` 与 `[agents].default_subagent_model` 相同，实际会话仍可覆盖；提示不展示模型值，也不阻止安装。
- **`hooks.json` 里已有自己的 Hook**。脚本只合并两条托管 Hook，非受管条目按 JSON 语义保留；状态文件不含个人 Hook 快照。`config.toml` 中若已有内联 `[hooks]` 事件或 `[features].hooks = false` 会提醒冲突但不改动。`[hooks.state]` 属于状态记录，不计为内联事件冲突。
- **怀疑子代理没走预期模型**。界面模型标签不等于实际请求，以实际请求与用量统计核对。v3.2.1 会把 `config.toml` 的默认子代理模型动态写入角色，但角色固定值、Hook 与实际供应商路由仍可能受会话、客户端或聚合配置影响，套件不承诺锁定。V1 在线续派用 `send_input`，`resume_agent` 仅用于恢复旧线程且可能切回主模型；V2 用 `followup_task` 等接口续派，没有 `resume_agent`，`send_input` 不是 V2 续派接口。`PreToolUse` 在配置默认子代理模型时拦截 V1 `resume_agent` 恢复与显式其他模型派单，未配置默认模型时只有恢复拦截，不做模型比较；`PreModelRequest` 每次请求前同步启动本机 Node，只观察并记录到告警文件，短超时且不拦截请求，均需信任后才会运行。详见手册的模型排查与隔离实测（V2 在模型目录 v2 与 v1 下均观察到 B→B，V1 对照为 B→A）。
- **只能同时跑一个子代理**。`config.toml` 中 `[agents]` 的 `max_concurrent_threads_per_session` 是并发上限（旧别名 `max_threads`），未设置时由 Codex 默认决定，按需自行调整，套件不会修改它。
- **旧项目里还有 `.codex/agents/implementer.toml`**。先预览再执行 `cleanup --all`，未登记在清单里的旧项目，进入其根目录用 `cleanup .`。
- **脚本报错说某个文件被改动或冲突**。这是保护机制，脚本不会覆盖该文件。按报错核对对应文件后再决定后续操作。

## 官方参考

- [CC Switch 聚合模式](https://ccswitch.co/zh/docs/proxy-aggregation.html)
- [Codex 子代理与自定义角色](https://learn.chatgpt.com/docs/agent-configuration/subagents)
- [Codex Hooks](https://learn.chatgpt.com/docs/hooks)
- [Codex AGENTS.md 项目指令](https://learn.chatgpt.com/docs/agent-configuration/agents-md)
