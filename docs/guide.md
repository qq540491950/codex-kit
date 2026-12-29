# Codex 主子代理协作图文手册

适用于 **codex-kit v3.3.1**。首次使用可直接从[安装与更新](#二安装与更新)开始。已有用户可跳到[状态解读](#状态解读)、[日常开发](#四日常开发分级流转速览)、[旧项目清理](#五旧版-v1v2-项目清理)或[全局卸载](#六卸载全局配置)。

## 一、CC Switch 聚合配置（可选）

直接使用 Codex 的默认配置也可完成安装。仅在需要通过 CC Switch 给子代理选择其他模型时执行本节。套件不会调整供应商、模型、审批策略或 `multi_agent_v2`。

截图是已脱敏的历史界面，原图未注明客户端版本。选项名称和位置会随版本变化。操作前核对本机版本及 [CC Switch 聚合模式说明](https://ccswitch.co/zh/docs/proxy-aggregation.html)。

### 选择供应商

![CC Switch 聚合主界面](./images/cc-switch-aggregation.png)

1. 选中“聚合”模式，确认主代理使用的“当前默认”供应商。
2. 在“可添加”中选择允许用于当前项目的子代理供应商，加入“已添加”。
3. 打开“聚合”页签右侧的设置图标。只需使用现有供应商时可跳过添加步骤。

### 设置子代理

![CC Switch 聚合设置面板](./images/cc-switch-aggregation-settings.png)

| 设置项 | 核对方法 |
| --- | --- |
| 子代理模型 | 选择聚合目录中可用的模型，或选择跟随主模型。确认 CC Switch 写入的是 Codex 正在读取的全局配置 |
| 子代理推理强度 | 选择该模型支持的档位。没有特定需求时可用模型默认值 |
| 经典子代理工具 | 当前聚合模式下跨供应商派单要开启经典工具，否则子代理可能无法读取任务。经典工具不提供 `followup_task`。若 `[features].multi_agent_v2 = true`，该显式设置优先。两者冲突时可先选用同一供应商，再由用户决定是否调整设置 |
| 自动审批模型 | 仅影响启用了自动审批的场景。CC Switch 的默认行为取决于当前默认供应商，官方供应商用官方自动审批，第三方供应商由主模型审批。安装套件无需改动此项 |
| 官方登录相关选项 | 不同版本提供的入口可能不同。正常安装无需暂停登录。遇到额度或账号问题时查对应版本说明 |

### 什么时候需要重启

| 变动 | 下一步 |
| --- | --- |
| 只更改默认子代理模型或推理强度 | 无需 `sync`，新开对话验证。旧线程可能沿用原设置 |
| 进入或退出聚合、增删供应商、改变模型目录或自动审批模型 | 保存工作后按 CC Switch 提示重启。桌面版彻底退出后重开，IDE 重载窗口，CLI 若使用共享守护进程须按提示重启该进程，这可能中断其他任务 |
| 更改经典工具设置 | 按客户端提示重启 Codex，在新会话核对实际可用工具 |

## 二、安装与更新

先确定三个位置。**配置包目录**存放命令和模板，**全局目录**保存用户配置，**旧版清单**仅用于迁移。三者可以位于不同路径。

| 位置 | 默认值和覆盖方式 |
| --- | --- |
| 自动下载的配置包 | `~/.codex/codex-kit-repo`，自动安装提示词可用 `CODEX_SUBAGENT_KIT_DIR` 指向其他位置。手动运行使用指定脚本所在的包 |
| 全局目录 | `CODEX_HOME`，未设置时为 `~/.codex`，Windows 默认为 `%USERPROFILE%\.codex` |
| v1/v2 旧清单 | `CODEX_KIT_REGISTRY`，未设置时为 `$CODEX_HOME/codex-kit-projects.json`，这里的 `$CODEX_HOME` 表示解析后的全局目录 |

`install` 与 `sync` 只更新存在差异的托管内容，不写入业务项目。`status` 只读。使用可信本地配置包执行全局命令只需 Node.js 18+。自动下载、更新仓库或清理可访问的旧项目还需要 Git。随包的 [smol-toml 1.9.1](../scripts/vendor/smol-toml/README.md) 负责解析 TOML，无需 Python 或 `npm install`。

| 托管内容 | 位置 | v3.3.1 行为 |
| --- | --- | --- |
| [全局规则模板](../templates/AGENTS.md) | `$CODEX_HOME/AGENTS.md` | 只维护 `codex-subagent-kit:begin-global version=3` 到 `end-global` 的托管块，块外个人内容原样保留 |
| `templates/.codex/agents/` 中的三个角色 | `$CODEX_HOME/agents/researcher.toml`、`implementer.toml`、`tester.toml` | 首行带 `# codex-subagent-kit:managed version=3` 与模板哈希。角色均省略 `model` 和 `model_reasoning_effort`。`researcher` 的只读是职责约束，`sandbox_mode` 不改变宿主沙箱权限 |
| 两条 Codex Hook 与记录 | `$CODEX_HOME/hooks.json`、`codex-kit-guard.cjs`、`codex-kit-guard.state.json`、`codex-kit-alerts.jsonl` | 合并写入 `PreToolUse` 与 `PreModelRequest` 两条 Hook，非受管条目按 JSON 语义保留；状态文件只记录首次 `hooks.json` 是否存在、是否含 hooks 键、空事件名、格式与校验，不含个人 Hook 快照。仅落盘，需在 Codex 中审核并信任后才会运行，脚本不会自动信任 |

安装器使用 `templates/codex-kit-guard.cjs` 生成独立守卫脚本。告警文件仅在守卫记录事件时按需创建，缺少它不影响完整性。全局操作不修改 `config.toml`、自定义角色或项目 Git Hook。

配置包根目录的 [AGENTS.md](../AGENTS.md) 用于指导仓库开发。安装器从 [templates/AGENTS.md](../templates/AGENTS.md) 读取全局协作规则。仅更新仓库开发规范时，已安装的用户无需执行 `sync`。

### 方式 A 用提示词让 Agent 完成

复制[全局安装或更新](../prompts/setup-subagent.md#1-全局安装或更新)。可明确指定可信本地包。自动下载模式会检查仓库、分支、工作区、来源和版本，再预览、安装、复查个人文件和托管状态。只想检查时使用[只读检查](../prompts/setup-subagent.md#4-只读检查全局安装)，不会下载或更新配置包。

### 方式 B 手动命令

分步执行，任一步失败时先停下排查。示例使用默认配置包路径，使用其他路径时请替换。已有可信离线包可直接进入包目录，从“核对版本”开始。

**首次下载**时，确认目标目录不存在。

```bash
git --version
git clone --branch main https://github.com/qq540491950/codex-kit.git ~/.codex/codex-kit-repo
cd ~/.codex/codex-kit-repo
```

**更新已有克隆**时，先进入配置包根目录核对来源。仅在本机查看远端地址，避免把含凭据的地址复制到报告。

```bash
git rev-parse --show-toplevel
git symbolic-ref --short HEAD
git remote get-url origin
git status --porcelain
git status --porcelain --ignored -- AGENTS.md
```

旧版配置包可能忽略了根目录的 `AGENTS.md`。如果最后一条命令显示 `!! AGENTS.md`，先停止更新，将该个人文件移到仓库外妥善保存，核对内容后重新检查。请保留全局目录中的 `$CODEX_HOME/AGENTS.md`。

确认仓库根就是选定目录、分支为 `main`、origin 是上面的固定 HTTPS 仓库、两条状态命令都无输出，再快进更新。拉取后两个提交号须相同，最后一条命令应无输出。发现额外提交、本地改动或分叉时保留现场。

```bash
git pull --ff-only origin main
git rev-parse HEAD
git rev-parse origin/main
git status --porcelain
```

**核对版本**时，先确认 `package.json` 的 `name` 为 `codex-subagent-kit`，`version` 为 `3.3.1`，再检查 Node.js 和脚本帮助。

```bash
node --version
node scripts/codex-kit.mjs --help
```

帮助首行应以 `codex-kit v3.3.1 ·` 开头。若版本不符，停止操作并选择可信的对应版本。不要改版本号绕过校验。直接调用脚本即可，可选的 `npm link` 仅提供本机短命令。移动或重新克隆包目录后，在新位置重新执行 `npm link`。

**选择一种操作**，先单独执行预览，核对退出码为 0 且变更限于上表列出的托管内容后再执行正式命令。

| 场景 | 选择 |
| --- | --- |
| 全新安装，或从 v1/v2 迁移 | 使用 `install`。有旧项目残留时另看[第五节](#五旧版-v1v2-项目清理) |
| 从 v3.0、v3.1 或 v3.2.x 升级 | 用 `install` 或 `sync` 之一原地升级。v3.2.x 固定值通过校验后自动移除 |
| 从 v3.3.0 升级 | 同样只执行一种操作，同步新版规则与三个角色。沿用 `version=3`，无需卸载或清理项目 |
| 当前版托管文件缺失或模板有更新 | 预览 `sync` 并核对差异。同步使用本地模板，不执行 Git 拉取 |
| 只调整默认模型或推理强度 | 无需同步，运行 `status` 并新开会话 |

安装或升级使用以下两条命令。

```bash
node scripts/codex-kit.mjs install --dry-run
node scripts/codex-kit.mjs install
```

若选择同步，使用下列命令，跳过上面的安装步骤。

```bash
node scripts/codex-kit.mjs sync --dry-run
node scripts/codex-kit.mjs sync
```

**检查磁盘安装**时，确认命令均返回 0，首行版本和全局目录正确，`status` 显示“全局状态：已安装（完整且最新）”，再次预览显示“无需修改文件”。遇到差异请先按[状态解读](#状态解读)排查。

```bash
node scripts/codex-kit.mjs status
node scripts/codex-kit.mjs install --dry-run
```

### 默认模型与推理强度的继承

脚本只读解析全局 `config.toml`。三个角色省略 `model` 和 `model_reasoning_effort`，由 Codex 继承 `[agents].default_subagent_model` 和 `[agents].default_subagent_reasoning_effort`。这两项如有设置，应为非空单行字符串且无首尾空白或控制字符。脚本还会比较顶层 `model` 以便提示默认值相同，并检查 `[features].hooks` 及内联 `[hooks]` 事件，忽略 `[hooks.state]`。配置语法或所检查字段类型错误时，在写入前中止，不展示配置内容。

守卫脚本内置 smol-toml，脱离仓库也能运行。每次需要比较模型时，守卫只读脚本同目录的 `config.toml`，忽略工作目录中的同名文件。推理强度由 Codex 继承，Hook 只比较模型。配置文件不可读、TOML 解析失败或模型值无效时，显式指定模型的派单会被拒绝，省略模型的派单可继续，观察 Hook 跳过此次比较。修复配置后，下次比较即恢复，无需同步。

### Hook 写入、审核与信任

这里的“托管”指套件负责维护文件。Codex 仍将这两条 Hook 作为用户级定义处理，需要本人审核。由组织策略信任的系统 Hook 适用另一套规则，详见 [Codex Hooks](https://learn.chatgpt.com/docs/hooks)。

`install` 与 `sync` 合并两条 Hook，按 JSON 语义保留其他条目。请本人在 Codex 桌面版“设置 → Hooks”或 CLI `/hooks` 检查来源和实际命令，确认后逐条信任。更新后可能需要复审。套件不会自动信任。`[features].hooks = false` 会禁用 Hook。

| 事件 | 触发后的行为 |
| --- | --- |
| `PreToolUse` | 拒绝恢复旧子代理的 `resume_agent`。设置了默认子代理模型时，拒绝显式指定其他模型的派单。未配置时只拦截恢复。命令超时设为 10 秒，失败策略为 `block` |
| `PreModelRequest` | 宿主触发事件时同步启动本地 Node 进程，超时设为 3 秒。只观察，不拦截、不发起模型请求。仅当能识别子代理、取得请求模型和默认模型且两者不同时才尝试写入告警 |

观察依赖 `hook_event_name`、`agent_id` 或 `agent_type`、`model` 等宿主字段，每次触发都有进程启动开销。告警仅记录时间与事件名，下一条会超过 64 KiB 时停止追加，卸载保留。没有告警不能证明所有请求都符合预期。怀疑路由异常时核对真实用量。

### 状态解读

| 输出 | 含义 | 处理 |
| --- | --- | --- |
| `status` 首行 `codex-kit v3.3.1 · 全局目录 …` | 正在运行的脚本版本 | 版本不符时先核实实际调用的脚本和来源 |
| `全局状态：已安装（完整且最新）`（退出码 0） | 规则块、三个角色与托管 Hook 都已落盘且与当前模板一致 | 仍需在 Codex 中审核并信任 Hook；状态不代表 Hook 已生效 |
| `全局状态：不完整或需要同步`（退出码 1） | 已存在部分托管内容，但缺少角色或 Hook、模板过旧等 | 按逐项输出处理。升级套件可执行一次 `sync` |
| `全局状态：未安装`（退出码 0） | 没有本工具的托管内容 | 执行 `install` |
| `警告：…子代理模型由 Codex 决定` | 配置缺失或未设置 `[agents].default_subagent_model` | 按需在 CC Switch 设置子代理模型，保存后无需同步 |
| `提示：配置文件中主、子默认模型相同，实际会话可覆盖` | 顶层 `model` 与 `[agents].default_subagent_model` 相同 | 仅作提醒，不展示模型值，不阻止安装；以实际请求为准 |
| `警告：…hooks = false` 或 `内联 [hooks] 事件` | Hook 会被配置禁用，或与内联 Hook 同时加载可能冲突 | 脚本未改 `config.toml`；按需自行调整配置后重新审核 Hook |
| `AGENTS.md 超过 32 KiB` 提示 | 全局规则文件偏大 | 精简个人全局指引，或核对实际加载的指令 |
| `发现旧版项目清单` 提示 | 旧清单路径存在，内容尚未核验 | 见第五节 |

退出码 1 也可能表示检查出错。若未输出全局状态，按错误信息核对具体文件，不推断安装结果。脚本在写入前完成冲突与配置检查，发现问题会整体中止并保留现场。运行前请先用 `node --version` 确认 Node.js 18+，脚本不代查系统运行时版本。`install` 与 `sync` 遇到非空全局 `AGENTS.override.md`、`agents/` 下同名非托管角色、无效 `config.toml`、托管块或角色被手工改过、托管标记异常、目标不是普通文件等情况时会中止。`uninstall` 不被非空 override、同名非托管角色或无效 `config.toml` 阻止，会保留它们并卸载托管内容；被改动的托管文件仍会让卸载中止。

## 三、新会话验证

文件核验、Hook 信任和会话行为分别记录。安装后如只需检查磁盘状态，可到此停止。需要验证运行效果时，新开会话并发送[第 5 套提示词](../prompts/setup-subagent.md#5-新会话运行验证)。这一步会产生实际模型请求，可能计入用量。

1. 检查宿主是否提供 `researcher`、`implementer` 和 `tester`。只派一个独立上下文的 `researcher` 执行只读任务，另两个角色仅确认可发现性。
2. 核对派单时是否省略模型和推理强度、子代理能否准确说明分级与终审职责。工具缺失或无法确认时记为未验证。
3. 在宿主确认 Hook 信任及可见的运行证据。仅凭角色回答、文件存在、告警缺失或模型标签不能判断 Hook 生效或实际路由。不主动调用被禁止的恢复接口。

### 模型排查

先确认 CC Switch 和 Codex 使用同一全局目录，再比较新旧会话及实际用量。配置更新、上下文压缩、客户端重启都可能影响观察结果。不要输出真实模型值、日志正文或个人配置。

V1 在线续派使用 `send_input`，V2 使用 `followup_task` 等实际提供的工具。V2 没有 `resume_agent`。对已关闭、失联或无法确认状态的旧线程，先核查已落盘结果和在途写入，确有需要再用摘要新建独立子代理。工具接口的 V1/V2 与旧项目安装的 v1/v2 是两组概念。

### 历史隔离实验

以下为历史数据。表格是未启用 Hook 的对照，后文的 Hook 复测使用 v3.2。当前版本的 `node --test` 只验证本地脚本、模板和模拟事件。真实客户端的信任状态与路由需另行核对。

以下为隔离环境实测结果，仅用于说明两类接口在恢复与续派时的行为差异。环境为 Windows 桌面内核 `codex-cli 0.180.0-alpha.5.1`，使用环回模拟 Responses 服务，不连接线上服务，模型目录分别配置 v1 与 v2 两种情形，并覆盖启用与未启用 `multi_agent_v2` 的组合。实验中的 A、B 为抽象标签，不代表任何用户配置或推荐模型。

| 接口情形 | 操作 | 观察结果 |
| --- | --- | --- |
| V2（模型目录 v2，启用 `multi_agent_v2`） | 主 A 通过 `spawn_agent` 创建子 B；退出进程后 `exec resume` 父线程，再用 `followup_task` 续派同一子线程 | 子线程保持同一 ID，子请求仍为 B；V2 没有 `resume_agent` |
| V2（模型目录 v1，启用 `multi_agent_v2`） | 同上 | 同样保持同一子线程且子请求仍为 B（B→B） |
| V1 对照（模型目录 v1，未启用 V2） | 主 A 创建子 B 后重启父进程，用 `resume_agent` 恢复旧线程，再用 `send_input` 在线续派 | 子线程 ID 不变，但子请求模型由 B 变为 A |

实际证据（Hook 启用后，与上表未启用 Hook 的基线区分）：在同一版本的历史测试的 Codex 内核下，于隔离目录安装 v3.2 自带的两条 Hook 并在测试环境启用后，使用 `researcher` 复测。V1 首次创建子线程 B 正常；仅带 id 的 `multi_agent_v1resume_agent` 调用被 `PreToolUse` 明确拒绝，`codex-kit-alerts.jsonl` 记录 1 条事件，未产生模型 A 的子请求。V2 在同一子线程续派仍为 B→B，未被误拦。

结论与限制：V1 下重启父进程后使用 `resume_agent` 恢复存在切回主模型的现象，与规则禁止 V1 恢复一致；V2 下无论模型目录为 v2 还是 v1，`followup_task` 续派在隔离环境中均保持 B。以上结果不推广到所有版本或真实供应商，也不能据此承诺实际供应商路由。套件不强制启用 V2，不修改 CC Switch，也不输出用户的真实模型值。如需有条件试用 V2，可使用单次 CLI 命令 `codex --enable multi_agent_v2`，不改 `config.toml`，在新会话检查实际可用工具。

### 常见异常速查

| 现象 | 排查方向 | 处理 |
| --- | --- | --- |
| 子代理报错、无响应或读不到派单内容 | CC Switch 聚合设置 | 按第一节核对经典工具与 V2 的优先级，必要时按提示重启 |
| 子代理疑似用了主模型或费用异常 | 核对全局目录、默认设置、恢复、压缩与续派记录 | 按用量统计核对实际路由并报告。V1 下不调用 `resume_agent`，已关闭或失联线程改用摘要新建 |
| Hook 没有拦截或告警文件没有新记录 | Hook 未审核信任、`hooks.json` 被更新未重审、`[features].hooks = false`、未触发对应事件，或告警文件已达 64 KiB 上限 | 在桌面版“设置 → Hooks”或 CLI `/hooks` 审核信任；核对配置冲突警告；告警文件只记录时间与事件名，达 64 KiB 后停写；不要手改 `codex-kit-alerts.jsonl` 或自动信任 |
| 找不到 `researcher` / `implementer` / `tester` | 角色未安装、被删除或同名文件冲突 | 运行 `node scripts/codex-kit.mjs status`。缺失时预览并执行 `sync`，同名冲突先保留并核实，处理后新开会话 |
| 角色文件没有模型字段 | v3.3.1 统一继承默认设置 | 用 `status` 核对配置状态，无需手工编辑角色或反复同步 |
| 报错提示 `config.toml` 无效或字段类型不符 | 配置语法冲突或字段类型不对 | 按提示修正 `config.toml` 后重试原命令。脚本已在写入前中止且未改文件 |
| 运行前发现 Node.js 未安装或版本低于 18 | 运行环境不满足要求 | 先用 `node --version` 确认 Node.js 18+，不足时升级后重试；无需 `npm install` 或额外解释器 |
| 全局规则未生效 | 被非空 `AGENTS.override.md` 遮蔽，或 `CODEX_HOME` 不一致 | 核对报错与运行环境，处理遮蔽文件后新开会话 |
| 只能串行派发子代理 | 并发上限偏小，或已完成子代理未关闭 | 查看 `config.toml` 中 `[agents]` 的 `max_concurrent_threads_per_session`（旧别名 `max_threads`），按需自行调整并重启 Codex；未设置时由 Codex 默认决定 |
| 旧项目残留 `.codex/agents/implementer.toml` | 尚未清理 v1/v2 项目 | 见第五节 |

## 四、日常开发分级流转速览

按复杂度、风险和工作量分级，文件数仅供参考。M/L 的实现与修复必须交给 `implementer`，主代理定契约、核对验证证据并终审。

| 场景 | 触发流程 | 成本与安全要点 |
| --- | --- | --- |
| 纯问答、方案讨论、代码解释 | 主代理直接回答，不拉子代理 | 规则写明非编码免触发，不输出验收或提交清单 |
| S 级：在多份文档中统一更正同一处错字 | 范围明确、低风险且工作量小的机械改动，默认由主代理直接实现、自检并验收（项目另有规定时从其规定） | 默认不派单，仍须[逐文件初审](#按需读取与增量审查) |
| M 级：给接口和调用方增加可选字段 | 按需先派 `researcher`；约定字段缺省行为后派 `implementer`，按需派 `tester` 验证兼容性 | 通常同时保持 1–2 个活跃子代理（所有角色合计）；仅互不依赖且修改路径互斥的部分并行 |
| L 级：修复单个 C++ 文件中并发释放内存的问题 | 须按[分级路由](../templates/AGENTS.md#任务分级路由)先梳理所有权与线程关系，分波实现后独立回归 | 即使只改一行，也要验证异常退出与并发释放路径，主代理深审关联影响 |
| Git 提交与推送 | 日常保留工作区改动，仅在用户明确要求时由主代理执行 | 子代理不执行 `git add`、`git commit`、`git push` |

### 派单、续派与返工

- 同一范围的要求合并派单，给出 `文件:行号` 或符号、契约、验证方法，分清已确认事实和待查问题。已有可靠定位时不重复全仓扫描；证据缺失、过期、冲突或需独立核实时，定向回读。
- 任务在途不重复派发，非必要不打断。例如接口实现中，主代理可先审已落盘的独立模块；有独立工作才继续推进，没有可推进事项时收束当前回合并返回或结束当前子任务，收到新通知再继续，不机械轮询，不做无界等待。
- 审查按阶段增量进行；测试待接口稳定后再做（必要基线除外）；文档待实现稳定后集中同步。
- 关联返工优先续派仍在线、未关闭的原角色。例如旧客户端缺省字段时出错，将复现步骤、已试方案和失败证据合并反馈给原 `implementer`，可短留原 `tester` 复验，结束即关。无关任务另开独立上下文。
- 默认独立上下文，仅在确需完整历史且无法用摘要传递时才继承。在线续派仅 V1 用 `send_input`，V2 只用 `followup_task` 等可用接口。不调用 `resume_agent`（V2 无此接口），不恢复已关闭、失联、状态或模型不明的旧线程。
- 先分清工具调用有误、环境缺依赖，还是业务行为不符。前两者先排障，不算业务返工。同一缺陷首次按证据修复；再次失败先核对根因和新增证据。没有新证据或重复同一失败时停止盲试，由主代理收束或调整方案；有新证据时再决定返工或拆分，不以固定次数强制继续。
- **收束优先于继续尝试**：没有新证据或没有可推进事项时，按[上下文规则](../templates/AGENTS.md#上下文与-token-控制)先报进展、剩余项与阻塞，确需继续再摘要交接。
- 连接失败先核对状态与已落盘结果，同一故障最多重试 1 次，不盲目拉起、反复唤醒或擅自切换主模型。
- 省略派单参数中的模型和推理强度。修改默认设置后无需同步。日常派单不擅自调整全局模型或供应商配置，只有怀疑路由异常时才核对实际用量。
- 托管 Hook 仅落盘，需用户在桌面版“设置 → Hooks”或 CLI `/hooks` 审核并信任后才可能运行，不自动信任、不代替用户确认。

### 按需读取与增量审查

| 场景 | 操作示例 |
| --- | --- |
| 大文件与结构化数据 | 从已定位的函数、调用方或目标字段开始，证据不足再展开上下文，不设固定行数。 |
| 构建与测试 | 先看统计、失败用例和相关错误，再查必要日志。核对原命令的退出码，保留失败、跳过、超时、截断信息。过滤器成功或未筛出错误都不等于通过。 |
| 能否复用上次验证 | 核实代码、依赖、环境、参数一致，覆盖充分，原命令、退出码和成功证据完整才可复用。超时、失败或结果不明不复用。变更后复验受影响范围，如改动公共头文件后重建并复测依赖它的目标。项目强制检查、高风险验证和 L 级独立回归不可省。 |
| Unity / C++ 共享构建 | 共用 Unity 资产与编辑器构建锁或同一 CMake build 目录时串行写入和构建。`implementer` 增量构建并基础自检；`tester` 可复用核实过的构建产物，独立补测边界与回归路径，主代理核对命令、结果及覆盖范围后终审。 |
| Unity 生成目录 | 搜索业务代码时避开无关的 `Library/` 和依赖目录；若构建报错指向其中的产物，再定向检查。 |
| 初审 | 主代理用 `git status --short` 核对清单，逐文件审阅本次全部实际改动（含 `git diff` 不显示的未跟踪文件），不以摘要代审。 |
| 返工与高风险改动 | 复核本轮增量和关联影响，只跳过已审且确认未变的部分；无法区分时重新核对。即使只改了一行，涉及锁或资源释放也要追查调用链和异常路径。 |

## 五、旧版 v1/v2 项目清理

仅当旧版曾写入项目时使用。全局 v3 系列之间升级无需清理。批量操作只处理清单列出的项目，单目录操作只处理指定目标，并核对已有清单。**可访问的目录即使不是 Git 仓库也需要 Git**，脚本会调用 `git rev-parse --show-toplevel` 判断仓库归属。非 Git 目录跳过后续 Git 检查。

### 预览和执行

在配置包根目录检查 Git 并选择一种预览方式。只需清理单个旧目录时把占位符替换为实际路径。

```bash
git --version
node scripts/codex-kit.mjs cleanup --all --dry-run
```

```bash
node scripts/codex-kit.mjs cleanup "<旧项目绝对路径>" --dry-run
```

执行前记录旧清单、可访问目录和预览列出的路径，核对个人文件、业务文件、Git 工作区与暂存区。只有明确无误时才运行对应命令，**两种方式任选其一**。

| 目标 | 正式命令 |
| --- | --- |
| 清单内全部项目 | `node scripts/codex-kit.mjs cleanup --all` |
| 单个旧项目 | `node scripts/codex-kit.mjs cleanup "<旧项目绝对路径>"` |

`--all` 仅跳过确实不存在的目录并保留对应记录。单目录不存在、清单无法解析、目标是链接或非目录、文件被跟踪、托管内容哈希不符或旧标记残缺时，停止并核对错误。不要强制覆盖。单项目清理也会更新对应的旧清单记录。

### 清理边界与 Git Worktree

- 只删除通过校验的 v1/v2 `AGENTS.override.md`、`AGENTS.local.md` 及 `.codex/agents/` 下三个对应的托管角色。由此变空的目录才会移除。带托管标记但已手改的文件会触发保护。
- 只移除 `info/exclude` 与 `post-merge`、`post-checkout`、`post-rewrite` 中匹配当前目标的旧标记块。保留其他逻辑、项目 `AGENTS.md`、`.gitignore`、自定义角色和业务文件。不会更改 Codex Hook。
- Git 仓库中用下面的命令定位公共目录。先在目标项目内执行第一条命令。确认属于 Git 仓库后再运行其余命令。相对路径从执行命令的项目目录解析。以公共目录下的 `info/exclude` 和 `hooks/` 为准。自定义 `core.hooksPath` 不属于脚本清理范围，不要据此改动用户钩子。
- Worktree 的 `.git` 可能是文件。比较公共目录与当前 Git 目录的真实路径。两者不同时，旧 Hook 标记可带 `worktree:<工作树根目录名>` 前缀。子目录安装还要匹配仓库内相对路径。保留其他工作树或子目录的标记。

```bash
git rev-parse --show-toplevel
git rev-parse --git-common-dir
git rev-parse --git-dir
git status --porcelain
```

手写 Git 规则和独立安装的技能不属于清理范围，例如 `.agents/rules/git.md`、`.agents/skills/git-commit/SKILL.md`、`.agents/skills/git-push/SKILL.md`。另行处理时先列出候选并取得用户明确授权。

### 清理后核验

1. 对每个已处理项目重跑单目录 `cleanup "<旧项目绝对路径>" --dry-run`，应返回 0 并显示“无需修改文件”。
2. 对比隐藏文件、旧标记块、个人文件和工作区。被忽略的旧文件无法仅通过 `git status` 发现。
3. 核对实际清单路径。批量成功后，清单应删除或仅保留跳过的缺失目录。`status` 只检查路径是否存在，不能说明剩余条目的内容。
4. `cleanup` 不解析 `config.toml`。另行运行 `status` 时若配置无效，单列该错误，不要据此重做清理。

需要代办时复制[旧版项目清理提示词](../prompts/setup-subagent.md#2-按旧版项目清单清理)。

## 六、卸载全局配置

在可信的配置包目录执行。仅移除套件托管内容。配置包目录、可选的 `npm link` 命令链接和旧项目清单均保留。如需代办请使用[全局卸载提示词](../prompts/setup-subagent.md#3-全局卸载)。

### 卸载前后检查

1. 在本机记录规则块外个人内容、`config.toml`、自定义角色（含同名非托管文件）、`AGENTS.override.md` 和已有告警文件的存在性及哈希。记录 `hooks.json` 中其他 Hook 的语义内容用于对照，勿输出原文。
2. 先预览。退出码为 0 且仅涉及托管内容时再执行卸载。遇到托管文件被改动、标记损坏或 Hook 冲突时停止，不手工删除。

```bash
node scripts/codex-kit.mjs uninstall --dry-run
node scripts/codex-kit.mjs uninstall
```

### 核对卸载结果

核对规则块、托管角色、两条 Hook、`codex-kit-guard.cjs` 和 `codex-kit-guard.state.json` 已移除。原本不存在且删块后为空的 `AGENTS.md` 才会删除。仅移除由此变空的角色目录。其他 Hook 按 JSON 语义保留，个人文件和 `codex-kit-alerts.jsonl` 保持原样。

执行 `node scripts/codex-kit.mjs status` 并按下表判断。新开会话确认加载结果。

| 情况 | 判定 |
| --- | --- |
| 正常状态 | 版本和目录正确，退出码 0 且显示“全局状态：未安装”，并且上述文件核对一致 |
| `config.toml` 无效 | `uninstall` 不解析它，后续 `status` 可能失败。分别记录卸载命令和文件核验结果，标明状态检查受阻 |
| 非空 `AGENTS.override.md` | 不阻止卸载，可能使 `status` 中止。保留该文件，按上文逐项核验文件 |
| 同名非托管角色 | 应保留并与卸载前一致，不作为托管残留 |
| 仍有托管内容或结果不明 | 报告具体差异和退出码，不宣称卸载完整，不擅自删文件 |

更多背景见[版本变更记录](../CHANGELOG.md)和[官方参考](../README.md#官方参考)。
