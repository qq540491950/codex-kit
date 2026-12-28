# Codex 主子代理协作图文手册（安装 · 验证 · 迁移 · 卸载）

本手册面向团队成员，覆盖 v3.3.1 全局配置的完整流程。v3.3.1 沿用 v3 托管格式（`version=3`），可从 v3.0、v3.1、v3.2.x 原地 `install` 或 `sync` 升级。所有托管内容均与预期一致时脚本输出“无需修改文件”，不写入文件。安装只写入当前用户全局目录 `~/.codex`（`CODEX_HOME` 可覆盖），不需要指定任何项目目录。运行只需要 Node.js 18+，无需 `npm install`，无需 Python；TOML 解析器 smol-toml 1.9.1 已随包位于 `scripts/vendor/smol-toml/`（含许可证、校验与升级说明）。`uninstall` 不读取 `config.toml`。CC Switch 聚合配置为可选步骤，套件不会强制启用 V2 或修改 CC Switch。

> 截图中的供应商名称、接口地址、内网 IP 与账户金额已做模糊脱敏，实际操作时按本机已添加的供应商选择即可。

---

## 一、CC Switch 聚合配置（可选）

三个角色统一继承 `config.toml` 中 `[agents]` 的 `default_subagent_model` 和 `default_subagent_reasoning_effort`。CC Switch 可选。只要它更新的是 Codex 使用的同一份全局配置，切换这两项后无需执行 `sync`。套件不修改配置、供应商或 `multi_agent_v2` 开关。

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

`install` 与 `sync` 维护三类托管内容，`status` 只读比较并读取用户配置给出提示。

| 托管内容 | 位置 | v3.3.1 行为 |
| --- | --- | --- |
| 全局规则块 | `$CODEX_HOME/AGENTS.md` | 只增删 `codex-subagent-kit:begin-global version=3` 到 `end-global` 的托管块，块外个人内容原样保留 |
| 三个角色 | `$CODEX_HOME/agents/researcher.toml`、`implementer.toml`、`tester.toml` | 首行带 `# codex-subagent-kit:managed version=3` 与模板哈希。角色均省略 `model` 和 `model_reasoning_effort`。`researcher` 的只读是职责约束，`sandbox_mode` 不改变宿主沙箱权限 |
| 两条 Codex Hook 与记录 | `$CODEX_HOME/hooks.json`、`codex-kit-guard.cjs`、`codex-kit-guard.state.json`、`codex-kit-alerts.jsonl` | 合并写入 `PreToolUse` 与 `PreModelRequest` 两条 Hook，非受管条目按 JSON 语义保留；状态文件只记录首次 `hooks.json` 是否存在、是否含 hooks 键、空事件名、格式与校验，不含个人 Hook 快照。仅落盘，需在 Codex 中审核并信任后才会运行，脚本不会自动信任 |

脚本只读解析 `config.toml`，不修改它。读取的字段限于 `[agents].default_subagent_model`、`[agents].default_subagent_reasoning_effort`，以及用于冲突提醒的 `[features].hooks` 与内联 `[hooks]` 事件（忽略 `[hooks.state]`）。不把顶层 `model` 当作子代理默认值；仅当它与 `[agents].default_subagent_model` 相同时，`status` 提示“配置文件中主、子默认模型相同，实际会话可覆盖”，不显示模型值也不阻止安装。脚本通过随包的 smol-toml 1.9.1 直接解析 `config.toml`，只校验并提取上述字段，不执行配置内容；错误信息只含抽象原因与文件路径，不把 `config.toml` 内容发到日志。

脚本不写项目目录，不安装 Git Hook（`.git/hooks` 与本工具的 Codex Hooks 无关），不生成项目清单，不修改 `config.toml`、供应商、CC Switch、`multi_agent_v2` 开关或自定义角色。`install`、`sync`、`status`、`uninstall` 都不访问项目，只有旧版清理 `cleanup` 会进入旧项目目录。

### 方式 A 用提示词让 Agent 完成（推荐）

复制 [prompts/setup-subagent.md](../prompts/setup-subagent.md) 第 1 节提示词发给能执行终端命令的 Agent。新用户从空白机器只复制这一段即可：它会检查 Node.js 18+（自动下载或更新配置包时还检查 Git），按固定 HTTPS 仓库首次克隆或校验 `origin`、`main` 与干净工作区后 `pull --ff-only origin main`，到 `~/.codex/codex-kit-repo`（`CODEX_SUBAGENT_KIT_DIR` 可覆盖；也可改用用户指定的可信本地包），核对 `package.json` 版本 3.3.1 与 `--help` 首行，再运行脚本：先 `--dry-run` 预览再执行，最后校验状态。不会自动修改 `config.toml`、CC Switch 或其他个人配置。

### 方式 B 手动命令

以下为手动安装与更新步骤，在配置包目录执行；不需要 `npm install` 或额外解释器，直接使用 Node.js 18+ 运行脚本。

```bash
# 确认 Node.js 18+（自动下载或更新配置包时还需 Git）
node --version
# 首次克隆（已克隆可跳过）；应位于 main 且 origin 为固定 HTTPS 仓库
git clone --branch main https://github.com/qq540491950/codex-kit.git ~/.codex/codex-kit-repo
cd ~/.codex/codex-kit-repo
# 更新配置包前确认工作区干净、分支 main、origin 正确，再快进到 origin/main
git status --porcelain
git symbolic-ref --short HEAD
git remote get-url origin
git pull --ff-only origin main

# 先确认来源可信，package.json 的 version 为 3.3.1，--help 首行以 codex-kit v3.3.1 · 开头
node scripts/codex-kit.mjs --help
node scripts/codex-kit.mjs install --dry-run
node scripts/codex-kit.mjs install
node scripts/codex-kit.mjs status

# 配置包更新或修改 config.toml 默认子代理设置后刷新
node scripts/codex-kit.mjs sync --dry-run
node scripts/codex-kit.mjs sync
node scripts/codex-kit.mjs status
```

核对 `package.json` 的 `name` 为 `codex-subagent-kit`、`version` 为 `3.3.1` 后再运行脚本。`--help` 首行应以 `codex-kit v3.3.1 · ` 开头，`status` 首行同样以 `codex-kit v3.3.1 · ` 开头，帮助里只有全局命令和旧版 `cleanup`。若远端尚未发布 v3.3.1，自动拉取后版本核验会失败：停止并保持现有安装，改用用户明确指定的可信本地 v3.3.1 配置包，不要运行旧脚本或手工改版本号。`sync` 只使用当前本地模板，不负责拉取远端。手动安装不要求 `npm link`：直接运行 `node scripts/codex-kit.mjs` 即可，无需 `npm install` 或额外解释器。只有想使用 `codex-kit` 短命令时，才在配置包目录可选执行 `npm link`；如果之后移动或重新克隆了配置包目录，需要在新目录重新执行一次 `npm link`，否则短命令仍指向旧位置。Windows 下 `~/.codex` 对应 `%USERPROFILE%\.codex`，设置了 `CODEX_HOME` 时只操作该目录。

### 默认模型与推理强度的继承

| 场景 | 脚本行为 |
| --- | --- |
| `config.toml` 不存在或未设置 `[agents].default_subagent_model` | 三个角色保持不绑定并输出明确警告，仍安装恢复拦截 Hook，但未配置模型时不比较显式派单模型；无法保证子代理模型 |
| 配置了默认模型或推理强度 | `status` 分别报告两项是否已配置，角色和守卫均不保存具体值 |
| 新增、修改或移除默认设置 | 托管文件与哈希不变，无需 `sync`。已有会话可能保留旧设置 |
| 旧版受管角色含固定值 | 通过完整性检查后，升级时一次性移除旧绑定并更新守卫。手工改过的托管文件会保留并报错 |
| 顶层 `model` 与 `[agents].default_subagent_model` 相同 | 仅 `status` 提示“配置文件中主、子默认模型相同，实际会话可覆盖”，不展示模型值，不阻止安装 |
| `config.toml` 无效或字段类型不符 | 报抽象错误并在写入前中止，不修改任何文件；`uninstall` 不读取它，仍可执行 |
| `[features].hooks = false` 或已有内联 `[hooks]` 事件 | 提醒冲突并保留 `config.toml`；`[hooks.state]` 只是状态记录，不计为冲突 |
| 从 v3.0、v3.1 或 v3.2.x 升级到 v3.3.1 | 直接运行 `install` 或 `sync`，沿用 `version=3`，不需要先卸载或清理 |

在 CC Switch 保存后，可用 `node scripts/codex-kit.mjs status` 确认两项配置状态。套件只读取配置。已有线程不会由套件切换模型，必要时新开 Codex 会话。

守卫脚本内置 smol-toml，脱离仓库也能运行。每次需要比较模型时，守卫只读脚本同目录的 `config.toml`，忽略工作目录中的同名文件。推理强度由 Codex 继承，Hook 只比较模型。配置文件不可读、TOML 解析失败或模型值无效时，显式指定模型的派单会被拒绝，省略模型的派单可继续，观察 Hook 跳过此次比较。修复配置后，下次比较即恢复，无需同步。

### Hook 写入、审核与信任

- `install` 与 `sync` 会把两条托管 Hook 合并进 `$CODEX_HOME/hooks.json`，并写入 `codex-kit-guard.cjs`，`hooks.json` 中其他工具或用户自己的 Hook 项保留。即使没有设置默认子代理模型，非卸载操作也会安装拦截恢复 Hook。
- 两条 Hook 分别是 `PreToolUse` 与 `PreModelRequest`。`PreToolUse` 拦截 V1 子代理接口的 `resume_agent` 恢复调用；仅在配置了默认子代理模型时，才拦截派单时显式指定其他模型的调用，未配置默认模型时只有恢复拦截、不做模型比较。`PreModelRequest` 只观察并记录，不拦截请求。这条观察 Hook 在每次模型请求前启动一次本机 Node 进程并同步执行，超时上限 3 秒，本身不发起模型请求，也不返回拦截结果，超时或出错时同样放行。运行时它仍依赖 Codex 宿主提供事件标记并依赖用户已审核信任 Hook，宿主未提供 `hook_event_name`、`agent_id` 或 `agent_type`、`model` 等标记时不会写入告警；每个请求都会有一次本地进程启动开销，观察结果只覆盖宿主触发的 `PreModelRequest` 事件，不承诺全量审计，也不承诺锁定模型或路由。告警文件 `codex-kit-alerts.jsonl` 只追加时间与事件名，达到 64 KiB 后停止写入，卸载时保留；`codex-kit-guard.state.json` 只记录首次 `hooks.json` 是否存在、是否含 hooks 键、空事件名、格式与校验，不含个人 Hook 快照。安装后应存在 `hooks.json`、`codex-kit-guard.cjs` 与状态文件，非受管 Hook 项按 JSON 语义保留，卸载会移除本工具的 Hook 条目、guard 脚本与状态文件。
- Hook 写入磁盘后不会自动运行。请由用户本人在 Codex 桌面版“设置 → Hooks”或 CLI 的 `/hooks` 中逐条审核并信任；脚本、提示词与规则都不得自动信任或代替用户确认。更新 `hooks.json` 后可能需要重新审核。在该步骤完成前，不要声称 Hook 已生效或正在拦截。
- `uninstall` 会移除本工具写入的 Hook 条目与 guard 脚本，保留 `hooks.json` 中其他条目。`.git/hooks` 下的 Git Hook 与这里的 Codex Hook 无关，套件不会安装 Git Hook。
- 本文的 V1 指旧子代理工具接口（在线续派用 `send_input`，`resume_agent` 仅用于恢复旧线程），V2 指启用 `multi_agent_v2` 后的接口（续派用 `followup_task` 等，没有 `resume_agent`，`send_input` 不是 V2 续派接口）。套件不启用 V2，也不修改 CC Switch。如需有条件试用 V2，可在新会话使用单次 CLI 命令 `codex --enable multi_agent_v2`，无需修改 `config.toml`，新会话检查实际可用工具。这里的 V1/V2 与旧版项目安装的 v1/v2 不是同一概念。

### 状态解读

| 输出 | 含义 | 处理 |
| --- | --- | --- |
| `status` 首行 `codex-kit v3.3.1 · 全局目录 …` | 正在运行的脚本版本 | 不是以 `codex-kit v3.3.1 · ` 开头或版本不是 3.3.1 时先更新配置包或改用可信的 v3.3.1 配置包 |
| `全局状态：已安装（完整且最新）` | 规则块、三个角色与托管 Hook 都已落盘且与当前模板一致 | 仍需在 Codex 中审核并信任 Hook；状态不代表 Hook 已生效 |
| `全局状态：不完整或需要同步`（退出码 1） | 缺少角色或 Hook、旧版模板、同名非托管文件等 | 按逐项输出处理。升级套件可执行一次 `sync` |
| `全局状态：未安装` | 没有本工具的托管内容 | 执行 `install` |
| `警告：…子代理模型由 Codex 决定` | 配置缺失或未设置 `[agents].default_subagent_model` | 按需在 CC Switch 设置子代理模型，保存后无需同步 |
| `提示：配置文件中主、子默认模型相同，实际会话可覆盖` | 顶层 `model` 与 `[agents].default_subagent_model` 相同 | 仅作提醒，不展示模型值，不阻止安装；以实际请求为准 |
| `警告：…hooks = false` 或 `内联 [hooks] 事件` | Hook 会被配置禁用，或与内联 Hook 同时加载可能冲突 | 脚本未改 `config.toml`；按需自行调整配置后重新审核 Hook |
| `AGENTS.md 超过 32 KiB` 提示 | 全局规则文件偏大 | 精简个人全局指引，或核对实际加载的指令 |
| `发现旧版项目清单` 提示 | 本机还留有 v1/v2 清单文件 | 见第五节 |

脚本在写入前完成冲突与配置检查，发现问题会整体中止并保留现场。运行前请先用 `node --version` 确认 Node.js 18+，脚本不代查系统运行时版本。`install` 与 `sync` 遇到非空全局 `AGENTS.override.md`、`agents/` 下同名非托管角色、无效 `config.toml`、托管块或角色被手工改过、托管标记异常、目标不是普通文件等情况时会中止。`uninstall` 不被非空 override、同名非托管角色或无效 `config.toml` 阻止，会保留它们并卸载托管内容；被改动的托管文件仍会让卸载中止。

---

## 三、新会话验证

安装或更新后，先在 Codex 桌面版“设置 → Hooks”或 CLI `/hooks` 审核并信任两条 Hook（未信任前 Hook 不会运行），再在任意目录新开一个 Codex 会话，发送 [README 中的验证提示词](../README.md)。

满足以下表现即可确认规则与角色已生效。

- 主代理能拉起 `researcher`，子代理正常返回精炼结论。
- 子代理能说出主代理负责最终验收与 Code Review、S 级默认由主代理直接实现并自检（项目另有规定时从其规定）、M 级通常同时保持 1–2 个活跃子代理、纯问答不拉子代理。
- 会话中可用角色包含 `researcher`、`implementer`、`tester`，派单为独立上下文，省略 `model` 与 `reasoning_effort`。汇报时不展示具体模型值。
- 使用 CC Switch 聚合时，到「用量统计」按实际请求核对主会话与子代理各自命中的模型，界面模型标签只作参考。
- Hook 经用户审核信任后，`PreToolUse` 才会在支持的事件上拦截 V1 `resume_agent` 恢复，配置了默认子代理模型时才拦截显式指定其他模型的派单；`PreModelRequest` 每次请求前同步启动本机 Node 观察，短超时且不拦截，只记录观察结果。不要仅凭 `status` 或文件存在认定已拦截。

### 模型排查（标签、实际请求、默认值继承、压缩、恢复与 Hook）

分清以下各项，避免把界面显示或文件内容当作路由结论。

1. **模型标签**：会话或子代理标题旁的模型标签只反映界面当前状态，不能单独证明子代理请求实际使用的模型。
2. **默认设置与实际请求**。先确认已升级到 v3.3.1，并核对 CC Switch 和 Codex 的全局配置目录。切换模型或推理强度后，Hook 在下一次比较时读取新值。Codex 何时重载配置由宿主决定，已有子代理可能仍按旧模型发起请求。可在新会话中核对实际请求与用量。
3. **上下文压缩**：压缩后路由是否变化因客户端与配置而异，规则不承诺锁定模型。压缩后继续任务，用摘要交接新线程更可控。
4. **恢复与续派**：V1 接口在线续派用 `send_input`，`resume_agent` 只用于恢复旧线程；V2 接口续派用 `followup_task` 等接口，没有 `resume_agent`，`send_input` 不是 V2 续派接口。隔离实测中，V1 重启父进程后用 `resume_agent` 恢复、再用 `send_input` 续派，子线程 ID 不变但子请求模型可从 B 切回 A；V2 退出进程后 `exec resume` 父线程并用 `followup_task` 续派同一子线程仍为 B（见下方隔离实测）。规则因此要求 V1 不调用 `resume_agent` 等恢复，V2 只使用实际可用接口；对已关闭、失联或宿主重启后无法确认模型的旧线程，先核实已落盘结果和在途写入，确需继续且无冲突时用摘要新建独立子代理。
5. **Hook 的作用与边界**：`PreToolUse` 在信任后拦截 V1 `resume_agent` 恢复，配置了默认子代理模型时才拦截显式指定其他模型的派单，未配置默认模型时只有恢复拦截、不做模型比较；`PreModelRequest` 每次请求前同步启动本机 Node 观察并记录，短超时且不阻断请求，运行时仍依赖宿主标记与用户信任，不承诺全量审计或锁定。告警文件 `codex-kit-alerts.jsonl` 只记录时间与事件名，达到 64 KiB 后停止写入，卸载时保留。未信任的 Hook 不会运行，`[features].hooks = false` 也会禁用 Hook。Hook 不能替代用量核对，不能保证模型切换在所有路径都被拦住，也不保证实际供应商路由。

### 隔离对照验证：V1 与 V2

以下为隔离环境实测结果，仅用于说明两类接口在恢复与续派时的行为差异。环境为 Windows 桌面内核 `codex-cli 0.180.0-alpha.5.1`，使用环回模拟 Responses 服务，不连接线上服务，模型目录分别配置 v1 与 v2 两种情形，并覆盖启用与未启用 `multi_agent_v2` 的组合。实验中的 A、B 为抽象标签，不代表任何用户配置或推荐模型。

| 接口情形 | 操作 | 观察结果 |
| --- | --- | --- |
| V2（模型目录 v2，启用 `multi_agent_v2`） | 主 A 通过 `spawn_agent` 创建子 B；退出进程后 `exec resume` 父线程，再用 `followup_task` 续派同一子线程 | 子线程保持同一 ID，子请求仍为 B；V2 没有 `resume_agent` |
| V2（模型目录 v1，启用 `multi_agent_v2`） | 同上 | 同样保持同一子线程且子请求仍为 B（B→B） |
| V1 对照（模型目录 v1，未启用 V2） | 主 A 创建子 B 后重启父进程，用 `resume_agent` 恢复旧线程，再用 `send_input` 在线续派 | 子线程 ID 不变，但子请求模型由 B 变为 A |

实际证据（Hook 启用后，与上表未启用 Hook 的基线区分）：在同一版本的本机 Codex 内核下，于隔离目录安装 v3.2 自带的两条 Hook 并在测试环境启用后，使用 `researcher` 复测。V1 首次创建子线程 B 正常；仅带 id 的 `multi_agent_v1resume_agent` 调用被 `PreToolUse` 明确拒绝，`codex-kit-alerts.jsonl` 记录 1 条事件，未产生模型 A 的子请求。V2 在同一子线程续派仍为 B→B，未被误拦。

结论与限制：V1 下重启父进程后使用 `resume_agent` 恢复存在切回主模型的现象，与规则禁止 V1 恢复一致；V2 下无论模型目录为 v2 还是 v1，`followup_task` 续派在隔离环境中均保持 B。以上结果不推广到所有版本或真实供应商，也不能据此承诺实际供应商路由。套件不强制启用 V2，不修改 CC Switch，也不输出用户的真实模型值。如需有条件试用 V2，可使用单次 CLI 命令 `codex --enable multi_agent_v2`，不改 `config.toml`，在新会话检查实际可用工具。

### 常见异常速查

| 现象 | 排查方向 | 处理 |
| --- | --- | --- |
| 子代理报错、无响应或读不到派单内容 | CC Switch 聚合设置 | 开启「聚合模式下子 agent 用经典工具」，重启 Codex 后新开会话 |
| 子代理疑似用了主模型或费用异常 | 核对全局目录、默认设置、恢复、压缩与续派记录 | 按用量统计核对实际路由并报告。V1 下不调用 `resume_agent`，已关闭或失联线程改用摘要新建 |
| Hook 没有拦截或告警文件没有新记录 | Hook 未审核信任、`hooks.json` 被更新未重审、`[features].hooks = false`、未触发对应事件，或告警文件已达 64 KiB 上限 | 在桌面版“设置 → Hooks”或 CLI `/hooks` 审核信任；核对配置冲突警告；告警文件只记录时间与事件名，达 64 KiB 后停写；不要手改 `codex-kit-alerts.jsonl` 或自动信任 |
| 找不到 `researcher` / `implementer` / `tester` | 角色未安装、被删除或同名文件冲突 | 运行 `node scripts/codex-kit.mjs status`，执行 `sync`，新开会话 |
| 角色文件没有模型字段 | v3.3.1 统一继承默认设置 | 用 `status` 核对配置状态，无需手工编辑角色或反复同步 |
| 报错提示 `config.toml` 无效或字段类型不符 | 配置语法冲突或字段类型不对 | 按提示修正 `config.toml` 后重试原命令。脚本已在写入前中止且未改文件 |
| 运行前发现 Node.js 未安装或版本低于 18 | 运行环境不满足要求 | 先用 `node --version` 确认 Node.js 18+，不足时升级后重试；无需 `npm install` 或额外解释器 |
| 全局规则未生效 | 被非空 `AGENTS.override.md` 遮蔽，或 `CODEX_HOME` 不一致 | 核对报错与运行环境，处理遮蔽文件后新开会话 |
| 只能串行派发子代理 | 并发上限偏小，或已完成子代理未关闭 | 查看 `config.toml` 中 `[agents]` 的 `max_concurrent_threads_per_session`（旧别名 `max_threads`），按需自行调整并重启 Codex；未设置时由 Codex 默认决定 |
| 旧项目残留 `.codex/agents/implementer.toml` | 尚未清理 v1/v2 项目 | 见第五节 |

---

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

---

## 五、旧版 v1/v2 项目清理

这里清理的是旧版把规则和角色写进项目目录留下的项目级配置，与上文子代理工具接口 V1/V2、Codex Hooks 都不是同一概念。v3 起不再向项目写任何文件；从 v3.0、v3.1 或 v3.2.x 升级到 v3.3.1 沿用 `version=3`，按需更新全局模板与哈希、移除受管角色的固定模型与推理设置并合并托管 Hook，同样不向项目写文件，不产生项目残留，无需清理。更新配置包并完成 `install` 后，旧项目残留按下面的顺序处理。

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

- 会被清理的内容有项目内带 v1/v2 托管标记的 `AGENTS.override.md`、`AGENTS.local.md`、`.codex/agents/*.toml`，由此变空的 `.codex` 目录，`.git/info/exclude` 中的旧标记块，以及 Git 的 `post-merge`、`post-checkout`、`post-rewrite` 钩子中的旧标记块。
- 会保留的内容有项目原有 `AGENTS.md`、`.gitignore`、业务代码、手写规则文件、非托管角色、Git Hook 里的其他逻辑，以及用户改过的 `AGENTS.local.md`。
- 清单中的目录不存在时，`cleanup --all` 跳过该目录并警告，保留它的清单记录后继续其余项目。单目录 `cleanup .` 或 `cleanup <目录>` 指向不存在的路径仍直接报错。
- 遇到旧托管文件已被 Git 跟踪、旧标记块残缺或重复、文件内容与旧哈希不符、清单无法识别时，脚本停止并保留原状，不做强制覆盖。
- 整个清理过程不改写项目 `AGENTS.md`，也不改动业务文件与暂存区，不触碰 `$CODEX_HOME/hooks.json` 或 Codex Hook。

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

卸载只删除本工具托管的内容，包括 `AGENTS.md` 里的全局标记块、三个托管角色文件、由此变空的 `agents` 目录，以及本工具写入的 Hook 条目与 `codex-kit-guard.cjs`，并移除变空的托管目录。删块后块外内容全部保留，包括安装后新增的个人内容。只有安装前不存在该文件且删块后为空时才会删除 `AGENTS.md`。`hooks.json` 中其他工具或用户自己的 Hook 项按 JSON 语义保留；自定义角色、同名非托管角色、非空 `AGENTS.override.md`、个人其他全局规则与 `config.toml` 都保留。override 与同名非托管角色不阻止卸载，被手工改过的托管文件会让卸载中止。`uninstall` 不读取 `config.toml`，配置无效或缺失仍可卸载。告警文件 `codex-kit-alerts.jsonl` 卸载时原样保留，状态文件 `codex-kit-guard.state.json` 随托管内容移除，具体增删项以 `--dry-run` 预览与实际执行输出为准，不要手工删除或改写托管文件。

### 卸载前后检查

1. 卸载前记录 `CODEX_HOME/AGENTS.md` 是否存在及其托管块外内容的 SHA-256 哈希，记录 `AGENTS.override.md` 是否存在且非空，记录 `config.toml` 与 `agents/` 下自定义角色文件的存在性和 SHA-256 哈希，并记录 `hooks.json` 是否存在、其中非本工具的 Hook 项，以及 `codex-kit-guard.cjs`、`codex-kit-guard.state.json`、`codex-kit-alerts.jsonl` 是否存在及告警文件哈希。只记录和比较存在性与哈希，不展示真实配置值或个人内容。
2. 先执行 `uninstall --dry-run`，核对将删除或更新的路径与保留项，再执行 `uninstall`。
3. 卸载后比较哈希：`config.toml` 与自定义角色应完全未变，`AGENTS.md` 托管块外个人内容应保持原哈希或按规则被正常删除；`hooks.json` 中非本工具的 Hook 项应仍在，本工具的托管条目、guard 脚本与状态文件应已移除，`codex-kit-alerts.jsonl` 保留且哈希未变；其他用户文件未变。
4. 运行 `node scripts/codex-kit.mjs status`，首行以 `codex-kit v3.3.1 · ` 开头，全局状态应为“未安装”（存在非空 `AGENTS.override.md` 时可能只提示遮蔽，需按上一步直接核对实际文件与 Hook）。

对应提示词见 [prompts/setup-subagent.md](../prompts/setup-subagent.md) 第 3 节（全局卸载）。

---

规则速览与官方参考见 [README](../README.md)。
