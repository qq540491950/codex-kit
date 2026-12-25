# Codex 主子代理协作图文手册（安装 · 验证 · 迁移 · 卸载）

本手册面向团队成员，覆盖 v3.1 全局配置的完整流程。v3.1 沿用 v3 托管格式（`version=3`），只更新模板与哈希，可从 v3.0 原地升级。安装只写入当前用户全局目录 `~/.codex`（`CODEX_HOME` 可覆盖），不需要指定任何项目目录。CC Switch 聚合配置为可选步骤。

> 截图中的供应商名称、接口地址、内网 IP 与账户金额已做模糊脱敏，实际操作时按本机已添加的供应商选择即可。

---

## 一、CC Switch 聚合配置（可选）

不使用 CC Switch 时，新建子代理按 Codex 默认设置（`config.toml` 的 `[agents]` 下若配置了 `default_subagent_model`、`default_subagent_reasoning_effort` 则按该默认），本手册其余步骤照常适用。CC Switch 聚合模式适合希望主代理与子代理使用不同供应商或模型的团队。套件不写 `model` 字段，也不修改 `config.toml`，规则本身不锁定模型或路由。

### 第 1 步 切到聚合模式并添加子代理供应商

![CC Switch 聚合主界面](./images/cc-switch-aggregation.png)

按上图从上到下核对 4 个位置。

1. 顶部模式选中「聚合」，聚合设置只在该模式下生效。
2. 将负责主代理的强模型供应商设为「当前默认」，由它负责任务拆解、接口契约与 Code Review 终审。
3. 在下方「可添加」里找到给子代理使用的低费用或高速供应商，加入「已添加」。
4. 点击「聚合」标签行最右侧的设置图标，进入聚合设置。

### 第 2 步 配置子代理模型与工具模式

![CC Switch 聚合设置面板](./images/cc-switch-aggregation-settings.png)

在右侧「聚合设置」抽屉中逐项确认。

| 设置项 | 建议配置 | 说明 |
| --- | --- | --- |
| 暂停使用官方登录 | 保持关闭 | 官方登录受限或额度用完时再按需开启，切换后彻底重启 Codex |
| 子代理模型 | 选择聚合内的低费用或高速模型 | 供新建子代理使用；修改后新开对话，以实际请求与用量统计确认是否生效，界面模型标签不能单独证明实际路由 |
| 子代理推理强度 | `medium` 或 `high` | 复杂代码库（C/C++、Unity）可偏高，轻量任务用默认或 `medium` |
| 聚合模式下子 agent 用经典工具 | 子代理收不到派单内容或报错时开启 | 跨模型或跨供应商使用子代理时若出现指令丢失、子代理无响应，打开该开关并按界面提示重启 Codex |
| 自动审批模型 | 主模型自己审批（默认） | 保持默认即可 |

### 第 3 步 重启 Codex

- 切换聚合模式或修改聚合设置后，按界面提示重启 Codex 桌面版（macOS 用 `⌘Q` 彻底退出再打开，IDE 插件重载窗口），随后新开对话。

---

## 二、安装与更新

`install` 与 `sync` 都会写入两项内容。当前用户全局 `AGENTS.md` 中带 `codex-subagent-kit:begin-global` 标记的规则块，以及 `agents/` 下的 `researcher.toml`、`implementer.toml`、`tester.toml`。原有个人全局指引原样保留，三个角色不写 `model` 字段；`researcher` 的只读是职责约束，角色文件里的 `sandbox_mode` 不改变宿主沙箱权限。脚本不改 `config.toml`，不写项目目录，不装 Git Hook，不生成项目清单。`install`、`sync`、`status`、`uninstall` 都不访问项目，只有旧版清理 `cleanup` 会进入旧项目目录。v3.1 沿用 `version=3` 托管标记，可从 v3.0 直接原地 `install` 或 `sync`，不需要先卸载，也没有新增命令。

### 方式 A 用提示词让 Agent 完成（推荐）

复制 [prompts/setup-subagent.md](../prompts/setup-subagent.md) 第 1 节提示词（一键全局安装或更新）发给能执行终端命令的 Agent。它会自动克隆或更新配置包到 `~/.codex/codex-kit-repo`（`CODEX_SUBAGENT_KIT_DIR` 可覆盖），先 `--dry-run` 预览再执行，最后校验状态。提示词无需填写路径。

### 方式 B 手动命令

以下命令在配置包目录执行。

```bash
# 首次克隆（已克隆可跳过）
git clone https://github.com/qq540491950/codex-kit.git ~/.codex/codex-kit-repo
cd ~/.codex/codex-kit-repo
# 更新配置包
git pull --ff-only

# 先核对 package.json 的 version 为 3.1.x，再确认 --help 首行以 codex-kit v3.1 · 开头
node scripts/codex-kit.mjs --help
node scripts/codex-kit.mjs install --dry-run
node scripts/codex-kit.mjs install
node scripts/codex-kit.mjs status

# 配置包更新后补齐或刷新，再复核状态
node scripts/codex-kit.mjs sync --dry-run
node scripts/codex-kit.mjs sync
node scripts/codex-kit.mjs status
```

核对 `package.json` 的 `version` 为 `3.1.x` 后再运行脚本。`--help` 首行应以 `codex-kit v3.1 · ` 开头，`status` 首行同样以 `codex-kit v3.1 · ` 开头，帮助里只有全局命令和旧版 `cleanup`。若 `version` 为 `3.0.x`、首行仍是 `codex-kit v3` 或出现 `install <目录>` 这类带项目路径的旧用法，说明本地配置包不是 3.1：执行 `git pull --ff-only` 更新，或改用用户明确指定的可信本地 3.1 配置包。远端尚未发布 3.1 时更新后仍是 3.0，此时保持现有安装即可。`sync` 只使用当前本地模板，不负责拉取远端，需要新版模板时先更新配置包。

在配置包目录执行一次 `npm link` 后，可以把 `node scripts/codex-kit.mjs` 简写为 `codex-kit`。Windows 下 `~/.codex` 对应 `%USERPROFILE%\.codex`。设置了 `CODEX_HOME` 时，脚本只操作该目录。

### 状态解读

| 输出 | 含义 | 处理 |
| --- | --- | --- |
| `status` 首行 `codex-kit v3.1 · 全局目录 …` | 正在运行的脚本版本 | 不是以 `codex-kit v3.1 · ` 开头时先更新或改用可信的 3.1 配置包 |
| `全局状态：已安装（完整且最新）` | 规则块与三个角色都已托管，且与当前模板一致 | 无需处理 |
| `全局状态：不完整或需要同步`（退出码 1） | 缺少角色、模板已更新，或存在同名非托管文件 | 执行 `sync` 后查看逐项输出 |
| `全局状态：未安装` | 没有本工具的托管内容 | 执行 `install` |
| `AGENTS.md 超过 32 KiB` 提示 | 全局规则文件偏大 | 精简个人全局指引，或核对实际加载的指令 |
| `发现旧版项目清单` 提示 | 本机还留有 v1/v2 清单文件 | 见第五节 |

脚本在写入前完成冲突检查，发现问题会整体中止并保留现场，不会覆盖文件。`install` 与 `sync` 遇到非空全局 `AGENTS.override.md`、`agents/` 下同名非托管角色、托管块或角色被手工改过、托管标记重复或不完整、目标不是普通文件时会中止。`uninstall` 不被非空 override 与同名非托管角色阻止，会保留它们并卸载托管内容，被改动的托管文件仍会让卸载中止。按报错核对对应文件后再决定后续操作。

---

## 三、新会话验证

安装或更新后，在任意目录新开一个 Codex 会话，发送 [README 中的验证提示词](../README.md)。

满足以下表现即可确认规则与角色已生效。

- 主代理能拉起 `researcher`，子代理正常返回精炼结论。
- 子代理能说出主代理负责最终验收与 Code Review、S 级默认由主代理直接实现并自检（项目另有规定时从其规定）、M 级通常同时保持 1–2 个活跃子代理、纯问答不拉子代理。
- 会话中可用角色包含 `researcher`、`implementer`、`tester`，派单参数为独立上下文且默认不指定模型。
- 使用 CC Switch 聚合时，到「用量统计」按实际请求核对主会话与子代理各自命中的模型，界面模型标签只作参考。

### 模型排查（标签、实际请求、压缩与恢复）

四项分开核对，避免把界面显示当成路由结论。

1. **模型标签**：会话或子代理标题旁的模型标签只反映界面当前状态，不能单独证明子代理请求实际使用的模型。
2. **实际代理请求**：新建子代理的模型来自 Codex 默认设置或客户端聚合配置。`config.toml` 的 `[agents]` 下 `default_subagent_model`、`default_subagent_reasoning_effort` 是新建子代理的默认值，调用时的显式指定或角色配置可覆盖。套件不写 `model` 字段，也不修改 `config.toml`，无法锁定模型。以客户端「用量统计」或实际请求记录为准。
3. **上下文压缩**：压缩后路由是否变化因客户端与配置而异，规则不承诺锁定模型。压缩后继续任务，用摘要交接新线程更可控。
4. **恢复**：已观察到子线程关闭或丢失后用 `resume_agent` 恢复的瞬间，模型设置可能切回主模型，且早于上下文压缩；活动线程通过 `send_input` 续派未观察到该切换。这是已观察到的现象，不推广为所有版本的行为。因此对已关闭、失联或宿主重启后无法确认模型的旧线程默认不调用 `resume_agent`（含等价恢复）：先核实已落盘结果和在途写入，确需继续且与旧线程无冲突时，用精炼摘要新建独立子代理。

续派、恢复或压缩后如怀疑路由异常，按真实用量核对并如实报告，不要为查模型额外频繁读取日志或改动路由配置。

### 常见异常速查

| 现象 | 排查方向 | 处理 |
| --- | --- | --- |
| 子代理报错、无响应或读不到派单内容 | CC Switch 聚合设置 | 开启「聚合模式下子 agent 用经典工具」，重启 Codex 后新开会话 |
| 子代理疑似用了主模型或费用异常 | 先区分模型标签与实际请求，再核对恢复、压缩与续派记录 | 按用量统计核对实际路由并报告；已关闭或失联线程改用摘要新建，不调用 `resume_agent`；不为查模型频繁读日志或改路由 |
| 找不到 `researcher` / `implementer` / `tester` | 角色未安装、被删除或同名文件冲突 | 运行 `node scripts/codex-kit.mjs status`，执行 `sync`，新开会话 |
| 全局规则未生效 | 被非空 `AGENTS.override.md` 遮蔽，或 `CODEX_HOME` 不一致 | 核对报错与运行环境，处理遮蔽文件后新开会话 |
| 只能串行派发子代理 | 并发上限偏小，或已完成子代理未关闭 | 查看 `config.toml` 中 `[agents]` 的 `max_concurrent_threads_per_session`（旧别名 `max_threads`），按需自行调整并重启 Codex；未设置时由 Codex 默认决定 |
| 旧项目残留 `.codex/agents/implementer.toml` | 尚未清理 v1/v2 项目 | 见第五节 |

---

## 四、日常开发分级流转速览

| 场景 | 触发流程 | 成本与安全要点 |
| --- | --- | --- |
| 纯问答、方案讨论、代码解释 | 主代理直接回答，不拉子代理 | 规则写明非编码免触发，不输出验收或提交清单 |
| S 级轻量改动（1–2 文件、范围清晰、低风险） | 主代理默认直接实现、自检并审 diff 验收（项目另有规定时从其规定） | 跳过 `researcher` 与 `tester`；主代理仍亲自审实际 diff 与新增文件 |
| M 级常规或跨模块开发 | 定契约后通常同时保持 1–2 个活跃子代理（含互斥 `implementer`），按需 `tester`，主代理终审 | “1–2”指同时活跃子代理总数；先定公共接口再并行，修改路径严格互斥 |
| L 级高风险任务（C/C++、Unity、大重构） | `researcher` 摸底，分波次 `implementer`，`tester` 独立回归，主代理终审 | Unity 资产与编辑器构建、共享 CMake build 目录强制串行写入 |
| Git 提交与推送 | 日常保留工作区改动，仅在用户明确要求时由主代理执行 | 子代理不执行 `git add`、`git commit`、`git push` |

上下文与成本要点。

- 主代理派单给出定位、契约与验证方法；双方按需局部读取并去重，避免重复扫描，输出精简，不回传整屏日志。
- 审查按阶段增量进行；测试待接口稳定后再做（必要基线除外）；文档待实现稳定后集中同步。
- 默认独立上下文，仅任务确实依赖完整历史且无法用摘要传递时才继承历史。续派只对仍在线、未关闭、确有必要的原子代理短续派；完成或不再复用时及时关闭子代理。
- 可见上下文且单次输入约达窗口 70%，或连续 2 轮无实质进展时先收束并汇报，确需继续再用摘要交接新独立线程。看不到上下文时不查日志估算，以停滞、反复读取为信号。
- 连接失败先核对状态与已落盘结果，同一故障最多重试 1 次，不盲目拉起、反复唤醒或擅自切换主模型。
- 规则默认不指定模型或供应商，日常派单不擅自调整全局模型或供应商配置；只在怀疑路由异常时按真实用量核对，不为核对模型频繁读日志或改路由。

---

## 五、旧版 v1/v2 项目清理

v1/v2 曾把规则和角色写进项目目录。v3 起不再向项目写任何文件；从 v3.0 升级到 v3.1 只更新全局模板与哈希，不产生项目残留，无需清理。更新配置包并完成 `install` 后，旧项目残留按下面的顺序处理。

### 1. 按旧清单一次性清理（推荐）

```bash
node scripts/codex-kit.mjs cleanup --all --dry-run
node scripts/codex-kit.mjs cleanup --all
```

旧清单保存在 `~/.codex/codex-kit-projects.json`（`CODEX_KIT_REGISTRY` 可覆盖），只有 v1/v2 会生成。先看预览里每个项目将删除或保留哪些内容，确认后再执行正式清理。

批量清理时，清单里确实不存在的目录（例如存放在当前未接入的外接盘上）会被跳过并给出警告，脚本继续清理其他项目，同时保留这些目录在清单里的记录。一次 `cleanup --all` 后清单不一定为空，剩余条目都是当前访问不到的旧目录即可，不需要为了清空清单去手工改记录或补建空目录。这些条目会保留到对应目录可访问时，再次运行 `cleanup --all` 即可完成清理。

### 2. 单目录清理（仅用于无清单的旧安装）

旧项目没有登记在清单里，或清单已经丢失时，可以指定旧目录单独清理。该命令只识别 v1/v2 托管标记，v3 在项目里没有可清的东西。

```bash
cd "<旧项目目录>"
node ~/.codex/codex-kit-repo/scripts/codex-kit.mjs cleanup . --dry-run
node ~/.codex/codex-kit-repo/scripts/codex-kit.mjs cleanup .
```

在旧项目根目录用 `cleanup .` 即可，不需要手填目录。配置包不在 `~/.codex/codex-kit-repo` 时把脚本路径换成实际位置。

### 3. 清理范围与保护

- 会被清理的内容有项目内带 v1/v2 托管标记的 `AGENTS.override.md`、`AGENTS.local.md`、`.codex/agents/*.toml`，由此变空的 `.codex` 目录，`.git/info/exclude` 中的旧标记块，以及 `post-merge`、`post-checkout`、`post-rewrite` 中的旧标记块。
- 会保留的内容有项目原有 `AGENTS.md`、`.gitignore`、业务代码、手写规则文件、非托管角色、Hook 里的其他逻辑，以及用户改过的 `AGENTS.local.md`。
- 清单中的目录不存在时，`cleanup --all` 跳过该目录并警告，保留它的清单记录后继续其余项目。单目录 `cleanup .` 或 `cleanup <目录>` 指向不存在的路径仍直接报错。
- 遇到旧托管文件已被 Git 跟踪、旧标记块残缺或重复、文件内容与旧哈希不符、清单无法识别时，脚本停止并保留原状，不做强制覆盖。
- 整个清理过程不改写项目 `AGENTS.md`，也不改动业务文件与暂存区。

### 4. 手写 Git 规则与技能

清理命令不会处理项目里手写的 Git 规则和单独安装的技能。需要一并清理时，让 Agent 先检查并列出候选，例如 `.agents/rules/git.md`，以及 `.agents/skills/git-commit/SKILL.md`、`.agents/skills/git-push/SKILL.md`。取得用户明确授权后只处理指定条目，业务规则与提交边界保持不变。

### 5. 提示词方式

完整提示词见 [prompts/setup-subagent.md](../prompts/setup-subagent.md) 第 2 节（按旧版项目清单清理）。

### 6. 清理后核验

不要只看全局 `status` 与 `git status --porcelain`。旧版的 `AGENTS.override.md` 等文件写在 `.git/info/exclude` 里，属于被忽略文件，`git status` 看不到它们。

1. 清理前预览时记下脚本列出的每个待删除路径和标记块。
2. 在旧项目根目录复跑 `cleanup . --dry-run`，输出应显示 `无需修改文件`，没有 `[预览] 删除` 条目。
3. 直接查看旧项目根目录的隐藏文件，确认 `AGENTS.override.md`、`AGENTS.local.md` 与 `.codex/agents/*.toml` 中的托管文件已不存在，非托管的同名自定义文件仍在。
4. 旧项目在 Git 仓库中时，查看 `.git/info/exclude` 与 `.git/hooks/` 下的 `post-merge`、`post-checkout`、`post-rewrite`，确认没有 `codex-subagent-kit` 标记块，Hook 里原有的其他逻辑仍在。
5. 按旧清单清理后查看 `~/.codex/codex-kit-projects.json`。清单应已删除，或只剩 `cleanup --all` 因目录不存在而跳过的条目。`status` 仍提示“发现旧版项目清单”时，说明清单里还有这类保留记录。

---

## 六、卸载全局配置

```bash
node scripts/codex-kit.mjs uninstall --dry-run
node scripts/codex-kit.mjs uninstall
```

卸载只删除本工具托管的内容，包括 `AGENTS.md` 里的全局标记块、三个托管角色文件，以及变空的 `agents` 目录。删块后块外内容全部保留，包括安装后新增的个人内容。只有安装前不存在该文件且删块后为空时才会删除 `AGENTS.md`。自定义角色、同名非托管角色、非空 `AGENTS.override.md`、个人其他全局规则、`config.toml` 都保留，override 与同名非托管角色不阻止卸载。被手工改过的托管文件会让卸载中止，按报错核对后再处理。

对应提示词见 [prompts/setup-subagent.md](../prompts/setup-subagent.md) 第 3 节（全局卸载）。卸载后运行 `node scripts/codex-kit.mjs status`，首行以 `codex-kit v3.1 · ` 开头，全局状态应为未安装。

---

规则速览与官方参考见 [README](../README.md)。
