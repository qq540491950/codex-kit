# Codex 主代理与子代理协作配置包（全局版 v3.1）

本目录是配置包，可克隆到本机任意位置使用。`scripts/codex-kit.mjs`（Node.js 18+，零依赖）把协作规则与三个子代理角色写入当前用户的全局目录 `~/.codex`，可用环境变量 `CODEX_HOME` 指向其他全局目录。安装不需要指定目标项目，不会在项目目录里生成或改动文件。v3.1 沿用 v3 托管格式（`version=3`），只更新模板与哈希，可从 v3.0 原地 `install` 或 `sync`，不新增命令。

> 直接用提示词，见 [prompts/setup-subagent.md](prompts/setup-subagent.md)，其中第 1 节一键全局安装或更新，第 2 节按旧版项目清单清理，第 3 节全局卸载。

```text
配置包/
├── README.md                      # 使用说明
├── package.json                   # 可选，npm link 后注册全局命令 codex-kit
├── docs/
│   ├── guide.md                   # 图文手册（CC Switch 可选配置、验证、旧版清理、卸载）
│   └── images/                    # 脱敏后的 CC Switch 界面截图
├── prompts/
│   └── setup-subagent.md          # 提示词（第1节一键全局安装或更新，第2节按旧版项目清单清理，第3节全局卸载）
├── scripts/
│   ├── codex-kit.mjs              # 命令入口
│   ├── files.mjs                  # 托管文件校验与原子写入
│   └── legacy.mjs                 # v1/v2 旧项目清理
├── templates/
│   ├── AGENTS.md                  # 全局协作规则模板
│   └── .codex/agents/
│       ├── researcher.toml        # 只读调研子代理
│       ├── implementer.toml       # 实现与修复子代理
│       └── tester.toml            # 独立测试子代理
└── test/
    └── codex-kit.test.mjs         # node --test 回归测试
```

## 写入内容与边界

`install` 只改动当前用户全局目录里的两类内容。

| 位置 | 内容 | 说明 |
| --- | --- | --- |
| `$CODEX_HOME/AGENTS.md`（默认 `~/.codex/AGENTS.md`） | 带 `codex-subagent-kit:begin-global` 与 `end-global` 标记的规则块 | 只增删这个托管块。文件里原有的个人全局指引、BOM、换行风格与尾部空白原样保留。卸载只删除托管块，块外内容（含安装后新增的个人内容）都保留，只有文件原本不存在且删块后为空时才删除该文件 |
| `$CODEX_HOME/agents/researcher.toml`、`implementer.toml`、`tester.toml` | 三个角色定义 | 首行带 `# codex-subagent-kit:managed` 标记，不写 `model` 字段。新建子代理的模型来自 Codex 默认设置（`config.toml` 的 `[agents]` 下可用 `default_subagent_model`、`default_subagent_reasoning_effort` 指定）或 CC Switch 聚合，套件不改这些配置，也不锁定模型。`researcher` 的只读是职责约束，角色文件里的 `sandbox_mode` 不改变宿主沙箱权限 |

`install`、`sync`、`status`、`uninstall` 只读写当前用户全局目录，不访问任何项目。只有旧版迁移用的 `cleanup` 会进入旧项目目录，属于日常全局操作的例外。日常命令不会触碰 `config.toml`、供应商与模型配置、自定义角色文件、项目目录，以及项目里的 `AGENTS.md`、`AGENTS.override.md`、`.gitignore` 和 Git Hook。v3 起不安装 Hook，也不生成项目清单。从 v3.0 升级到 v3.1 直接执行 `install` 或 `sync` 即可，托管标记同为 `version=3`，不需要先卸载或清理。

安装后各项目继续按各自指引工作。全局规则写明项目及子目录的适用指引优先，业务范围、代码风格、验证方法和 Git 交付要求仍以项目为准。纯问答、代码解释、方案讨论这类非编码对话由主代理直接回答，不拉起子代理。

`$CODEX_HOME/AGENTS.override.md` 非空时会遮蔽同目录的 `AGENTS.md`。`install` 与 `sync` 遇到非空 override 或 `agents/` 下的同名非托管角色（例如你自写的 `tester.toml`）会在改动任何文件前整体中止，并保留这些文件。`uninstall` 不被这两类情况阻止，会原样保留它们并卸载托管内容。被手工改动过的托管块和角色文件会阻止 `install`、`sync` 与 `uninstall`，脚本保留现场并报错。

## 快速开始

1. 准备 Node.js 18+，把配置包克隆到本机任意位置，例如 `git clone https://github.com/qq540491950/codex-kit.git ~/.codex/codex-kit-repo`（提示词自动使用这个路径）。想用 `codex-kit` 短命令，可在配置包目录执行一次 `npm link`，否则直接用 `node` 运行脚本。
2. 先核对 `package.json` 版本与 `--help` 首行，再预览、安装并复核状态。

```bash
# 先核对 package.json 的 version 为 3.1.x，再确认 --help 首行以 codex-kit v3.1 · 开头
node scripts/codex-kit.mjs --help
node scripts/codex-kit.mjs install --dry-run
node scripts/codex-kit.mjs install
node scripts/codex-kit.mjs status
```

`package.json` 的 `version` 应为 `3.1.x`，`--help` 首行应以 `codex-kit v3.1 · ` 开头（完整为 `codex-kit v3.1 · 当前用户全局协作规则和角色`），`status` 首行同样以 `codex-kit v3.1 · ` 开头。帮助里只有 `install` / `sync` / `status` / `uninstall` / `cleanup`。若 `version` 为 `3.0.x`、首行仍是 `codex-kit v3` 或出现 `install <目录>` 这类带项目路径的旧用法，说明配置包不是 3.1：更新配置包，或改用用户明确指定的可信本地 3.1 配置包。远端尚未发布 3.1 时保持现有安装即可。

3. 新开一个 Codex 会话，发送下方验证提示词确认规则与角色生效。
4. 使用 CC Switch 聚合模式让子代理走低费用模型是可选步骤，截图与设置项见 [图文手册](docs/guide.md)。

想让 Agent 代劳，直接复制 [prompts/setup-subagent.md](prompts/setup-subagent.md) 第 1 节提示词（一键全局安装或更新）。它会自动克隆或更新配置包，先 `--dry-run` 预览再执行，最后核对状态。

## 命令

| 命令 | 作用 |
| --- | --- |
| `install [--dry-run]` | 写入或更新全局规则托管块与三个角色 |
| `sync [--dry-run]` | 与 `install` 相同的同步逻辑，补齐缺失或被删掉的文件。只使用当前本地模板，不拉取远端 |
| `status` | 只读核对，首行显示版本，输出逐项状态、体积提示和旧版清单提示 |
| `uninstall [--dry-run]` | 只移除本工具托管的全局内容，只删 `AGENTS.md` 里的托管块，块外内容保留 |
| `cleanup --all [--dry-run]` | 仅用于旧版迁移，按 v1/v2 旧清单清理清单内各项目的旧配置。目录不存在时跳过并保留该条记录 |
| `cleanup <目录> [--dry-run]` | 仅用于旧版迁移，按目录清理未登记在旧清单里的旧安装，不用于卸载 v3 全局配置 |

环境变量 `CODEX_HOME` 指定全局目录，默认 `~/.codex`。`CODEX_KIT_REGISTRY` 指定旧版项目清单路径，默认 `$CODEX_HOME/codex-kit-projects.json`，只有 v1/v2 会生成该清单。v3.1 与 v3.0 命令相同，没有新增命令。

`status` 的全局结论有“已安装（完整且最新）”“不完整或需要同步”“未安装”三种，出现同名非托管角色或被改动的托管文件时，脚本会保留现场并提示或报错，处理办法见手册的异常速查。

## 旧版 v1/v2 项目清理

v1/v2 曾把角色或规则写进项目目录。从 v1/v2 升级只需更新配置包并执行 `install` 写入全局，旧项目残留用清理命令处理。从 v3.0 升级到 v3.1 不产生项目残留，无需清理。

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

也可以复制 [prompts/setup-subagent.md](prompts/setup-subagent.md) 第 2 节提示词（按旧版项目清单清理）让 Agent 预览并清理。

## 提示词示例

### 新会话验证

```text
请按当前生效的上下文规则，新建一个独立上下文的 researcher 子代理，让它只读全局规则与当前项目根目录的代理指引，用不超过 5 行摘要说明 1）谁负责最终验收与 Code Review，2）S 级任务默认由谁实现、项目另有规定时如何处理，3）M 级通常同时保持几个活跃子代理，4）纯问答这类非编码任务是否拉起子代理。再请主代理确认当前可用角色包含 researcher、implementer、tester，并报告实际派单参数（独立上下文、默认不指定模型）。全程不修改文件，不执行 Git 写操作。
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
- 默认独立上下文：按当前接口二选一设置 `fork_context: false` 或 `fork_turns: "none"`。续派优先短续派，只对仍在线、未关闭、确有必要的原子代理使用 `send_input` 等接口。
- 已关闭、失联或宿主重启后无法确认模型的旧线程默认不调用 `resume_agent`（含等价恢复）：先核实已落盘结果与在途写入，确需继续且无冲突时用摘要新建独立子代理。已观察到恢复瞬间可能把模型设置切回主模型，详见手册的模型排查。
- 双方按需局部读取并去重，输出精简；审查按阶段增量进行；测试待接口稳定后再做（必要基线除外），文档待实现稳定后集中同步。可见上下文且单次输入约达窗口 70%，或连续 2 轮无实质进展时先收束并汇报，确需继续再以摘要交接新独立线程；看不到上下文时不查日志估算，以停滞、反复读取为信号。
- 连接失败先核对状态与已落盘结果，同一故障最多重试 1 次，不盲目拉起、反复唤醒或擅自切换到主模型。
- 默认不指定模型或供应商，不承诺锁定模型或路由；日常派单不擅自调整全局模型或供应商配置，只在怀疑路由异常时按真实用量核对并如实报告，不为查模型频繁读取日志或改动路由。
- 默认不暂存、不提交、不推送，也不修改用户原有暂存状态。仅在用户明确要求提交或推送且必要验证通过后，由主代理执行 Git 写操作，子代理不执行 `git add`、`git commit`、`git push`。

## 常见问题

- **如何确认用的是 3.1**。先核对 `package.json` 的 `version` 为 `3.1.x` 再运行脚本；`--help` 首行以 `codex-kit v3.1 · ` 开头，`status` 首行同样带 `codex-kit v3.1 · `。远端尚未发布 3.1 时，自动拉取会校验失败并停止，可改用用户明确指定的可信本地 3.1 配置包。
- **找不到 `researcher` / `implementer` / `tester`**。运行 `node scripts/codex-kit.mjs status` 查看三个角色是否“已托管且最新”，缺失时执行 `sync`，然后新开会话。
- **全局规则没有生效**。确认运行环境的 `CODEX_HOME`，检查是否存在非空的 `AGENTS.override.md`（脚本会中止并提示），处理后新开会话。全局 `AGENTS.md` 超过 32 KiB 时脚本也会给出提示。
- **子代理报错或收不到派单内容**。核对手册里的 CC Switch 聚合设置，按需开启“聚合模式下子 agent 用经典工具”并重启 Codex，之后新开会话确认。
- **怀疑子代理没走预期模型**。界面上的模型标签不等于实际请求，以实际请求与用量统计核对。新建子代理的模型来自 Codex 默认设置（`[agents]` 的 `default_subagent_model`、`default_subagent_reasoning_effort` 等）或客户端聚合配置，规则与角色文件都不锁定模型。已观察到子线程关闭或丢失后用 `resume_agent` 恢复的瞬间可能切回主模型，因此默认不恢复旧线程，改用摘要新建独立子代理。续派、恢复或压缩后如怀疑路由异常，按真实用量核对并报告，详见手册的模型排查。
- **只能同时跑一个子代理**。`config.toml` 中 `[agents]` 的 `max_concurrent_threads_per_session` 是并发上限（旧别名 `max_threads`），未设置时由 Codex 默认决定，按需自行调整，套件不会修改它。
- **旧项目里还有 `.codex/agents/implementer.toml`**。先预览再执行 `cleanup --all`，未登记在清单里的旧项目，进入其根目录用 `cleanup .`。
- **脚本报错说某个文件被改动或冲突**。这是保护机制，脚本不会覆盖该文件。按报错核对对应文件后再决定后续操作。

## 官方参考

- [CC Switch 聚合模式](https://ccswitch.co/zh/docs/proxy-aggregation.html)
- [Codex 子代理与自定义角色](https://learn.chatgpt.com/docs/agent-configuration/subagents)
- [Codex AGENTS.md 项目指令](https://learn.chatgpt.com/docs/agent-configuration/agents-md)
