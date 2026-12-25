# Codex 主代理与子代理协作配置包（全局版 v3）

本目录是配置包，可克隆到本机任意位置使用。`scripts/codex-kit.mjs`（Node.js 18+，零依赖）把协作规则与三个子代理角色写入当前用户的全局目录 `~/.codex`，可用环境变量 `CODEX_HOME` 指向其他全局目录。安装不需要指定目标项目，不会在项目目录里生成或改动文件。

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
| `$CODEX_HOME/agents/researcher.toml`、`implementer.toml`、`tester.toml` | 三个角色定义 | 首行带 `# codex-subagent-kit:managed` 标记，不写 `model` 字段，模型由 Codex 默认设置或 CC Switch 聚合决定 |

`install`、`sync`、`status`、`uninstall` 只读写当前用户全局目录，不访问任何项目。只有旧版迁移用的 `cleanup` 会进入旧项目目录，属于日常全局操作的例外。日常命令不会触碰 `config.toml`、供应商与模型配置、自定义角色文件、项目目录，以及项目里的 `AGENTS.md`、`AGENTS.override.md`、`.gitignore` 和 Git Hook。v3 不安装 Hook，也不生成项目清单。

安装后各项目继续按各自指引工作。全局规则写明项目及子目录的适用指引优先，业务范围、代码风格、验证方法和 Git 交付要求仍以项目为准。纯问答、代码解释、方案讨论这类非编码对话由主代理直接回答，不拉起子代理。

`$CODEX_HOME/AGENTS.override.md` 非空时会遮蔽同目录的 `AGENTS.md`。`install` 与 `sync` 遇到非空 override 或 `agents/` 下的同名非托管角色（例如你自写的 `tester.toml`）会在改动任何文件前整体中止，并保留这些文件。`uninstall` 不被这两类情况阻止，会原样保留它们并卸载托管内容。被手工改动过的托管块和角色文件会阻止 `install`、`sync` 与 `uninstall`，脚本保留现场并报错。

## 快速开始

1. 准备 Node.js 18+，把配置包克隆到本机任意位置，例如 `git clone https://github.com/qq540491950/codex-kit.git ~/.codex/codex-kit-repo`（提示词默认使用这个路径）。想用 `codex-kit` 短命令，可在配置包目录执行一次 `npm link`，否则直接用 `node` 运行脚本。
2. 先确认命令集、预览改动并安装，装完再看一次状态。

```bash
# 先确认命令集是 v3，再预览、安装并复核状态
node scripts/codex-kit.mjs --help
node scripts/codex-kit.mjs install --dry-run
node scripts/codex-kit.mjs install
node scripts/codex-kit.mjs status
```

`--help` 首行应显示 `codex-kit v3`，帮助里只有 `install` / `sync` / `status` / `uninstall` / `cleanup`。如果显示的是 `install <目录>` 这类带项目路径的旧用法，说明本地是旧版，先更新配置包再执行。

3. 新开一个 Codex 会话，发送下方验证提示词确认规则与角色生效。
4. 使用 CC Switch 聚合模式让子代理走低费用模型是可选步骤，截图与设置项见 [图文手册](docs/guide.md)。

想让 Agent 代劳，直接复制 [prompts/setup-subagent.md](prompts/setup-subagent.md) 第 1 节提示词（一键全局安装或更新）。它会自动克隆或更新配置包，先 `--dry-run` 预览再执行，最后核对状态。

## 命令

| 命令 | 作用 |
| --- | --- |
| `install [--dry-run]` | 写入或更新全局规则托管块与三个角色 |
| `sync [--dry-run]` | 与 `install` 相同的同步逻辑，补齐缺失或被删掉的文件。只使用当前本地模板，不拉取远端 |
| `status` | 只读核对，输出逐项状态、体积提示和旧版清单提示 |
| `uninstall [--dry-run]` | 只移除本工具托管的全局内容，只删 `AGENTS.md` 里的托管块，块外内容保留 |
| `cleanup --all [--dry-run]` | 仅用于旧版迁移，按 v1/v2 旧清单清理清单内各项目的旧配置。目录不存在时跳过并保留该条记录 |
| `cleanup <目录> [--dry-run]` | 仅用于旧版迁移，按目录清理未登记在旧清单里的旧安装，不用于卸载 v3 全局配置 |

环境变量 `CODEX_HOME` 指定全局目录，默认 `~/.codex`。`CODEX_KIT_REGISTRY` 指定旧版项目清单路径，默认 `$CODEX_HOME/codex-kit-projects.json`，只有 v1/v2 会生成该清单。

`status` 的全局结论有“已安装（完整且最新）”“不完整或需要同步”“未安装”三种，出现同名非托管角色或被改动的托管文件时，脚本会保留现场并提示或报错，处理办法见手册的异常速查。

## 旧版 v1/v2 项目清理

v1/v2 曾把角色或规则写进项目目录。升级到 v3 只需更新配置包并执行 `install` 写入全局，旧项目残留用清理命令处理。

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
请按当前生效的上下文规则，新建一个独立上下文的 researcher 子代理，让它只读全局规则与当前项目根目录的代理指引，用不超过 5 行摘要说明 1）谁负责最终验收与 Code Review，2）S 级任务需要拉起哪些子代理，3）纯问答这类非编码任务是否拉起子代理。同时请主代理确认当前可用角色包含 researcher、implementer、tester，并报告实际派单参数。全程不修改文件，不执行 Git 写操作。
```

### 每次任务

```text
任务：<目标与期望结果>
验收标准：<可观察条件>
验证方法：<拟运行检查与所需证据>
必要背景：<脱离主会话也能理解的上下文>

你是主代理，遵守全局协作规则与当前项目的指引。先判断是否属于研发改动任务并定级（S/M/L），非编码咨询直接回答。研发改动由你完成拆解、契约、派单、亲自审阅实际 diff 与最终验收的整个闭环，不要只给计划。
```

## 协作规则速览

规则全文在 [templates/AGENTS.md](templates/AGENTS.md)，角色定义在 `templates/.codex/agents/`。

- 主代理负责需求拆解、接口契约、派单协调、亲自审阅实际 diff 与最终验收，研发改动中不直接创建、修改或删除项目文件。
- `researcher` 只读调研，返回精炼摘要与 `文件:行号` 证据。
- `implementer` 在派单范围内实现、修复并做基础自检，修改路径互斥的模块可并行。
- `tester` 只在允许的测试路径补测并实跑验证，不修改业务源码。
- S 级（1–2 个文件、低风险）直接派 1 个 `implementer`，主代理审 diff 收口。
- M 级（多文件、跨模块、一般缺陷）按需先派 `researcher`，定契约后并行或串行派 `implementer`，需要独立验证时派 `tester`。
- L 级（C/C++ 底层、Unity 核心、大重构、复杂疑难）先摸底再分波次实现，派 `tester` 回归，主代理深度审 diff。
- 存在接口先后依赖、修改路径重叠或共享构建锁（如 Unity 资产与编辑器构建、共享 CMake build 目录）时串行。只读调研与互斥实现优先同轮并行，完成后及时关闭子代理。派单默认独立上下文，按当前接口实际可用字段二选一显式设置 `fork_context: false` 或 `fork_turns: "none"`。
- 默认不暂存、不提交、不推送，也不修改用户原有暂存状态。仅在用户明确要求提交或推送且必要验证通过后，由主代理执行 Git 写操作，子代理不执行 `git add`、`git commit`、`git push`。

## 常见问题

- **找不到 `researcher` / `implementer` / `tester`**。运行 `node scripts/codex-kit.mjs status` 查看三个角色是否“已托管且最新”，缺失时执行 `sync`，然后新开会话。
- **全局规则没有生效**。确认运行环境的 `CODEX_HOME`，检查是否存在非空的 `AGENTS.override.md`（脚本会中止并提示），处理后新开会话。全局 `AGENTS.md` 超过 32 KiB 时脚本也会给出提示。
- **子代理报错、收不到派单内容，或费用走了主模型**。核对手册里的 CC Switch 聚合设置，按需开启“聚合模式下子 agent 用经典工具”并重启 Codex，之后新开会话确认。
- **只能同时跑一个子代理**。检查 `~/.codex/config.toml` 中 `[agents]` 的 `max_threads`，建议设为 3 或 4，修改后重启 Codex。
- **旧项目里还有 `.codex/agents/implementer.toml`**。先预览再执行 `cleanup --all`，未登记在清单里的旧项目，进入其根目录用 `cleanup .`。
- **脚本报错说某个文件被改动或冲突**。这是保护机制，脚本不会覆盖该文件。按报错核对对应文件后再决定后续操作。

## 官方参考

- [CC Switch 聚合模式](https://ccswitch.co/zh/docs/proxy-aggregation.html)
- [Codex 子代理与自定义角色](https://learn.chatgpt.com/docs/agent-configuration/subagents)
- [Codex AGENTS.md 项目指令](https://learn.chatgpt.com/docs/agent-configuration/agents-md)
