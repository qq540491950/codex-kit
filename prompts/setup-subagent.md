# Codex 子代理协作包 v3.2.1 提示词

本配置包 v3.2.1 采用完全全局安装，沿用 v3 托管格式（`version=3`），可从 v3.0、v3.1、v3.2.0 原地 `sync` 或 `install`，不新增命令。协作规则写入用户全局 `~/.codex/AGENTS.md` 的托管块，三个子代理角色写入 `~/.codex/agents/`，两条 Codex Hook 合并写入 `~/.codex/hooks.json` 并配套 `codex-kit-guard.cjs`。脚本遵循环境变量 `CODEX_HOME`，未设置时使用 `~/.codex`。日常安装与卸载只处理全局目录，不改动任何业务项目。

下面三节提示词各自独立，按需整段复制给能执行终端命令的 Agent，无需填写路径或参数。运行时只需要 Node.js 18+，`config.toml` 由随包提供的 smol-toml 1.9.1 直接解析，无需 `npm install` 或额外解释器。第 1 节在需要自动下载或更新配置包时还需要 Git，第 2 节处理 Git 仓库时使用 Git 只读命令，第 3 节 `uninstall` 不读取 `config.toml`。每段都会先核验可信来源与版本：优先使用本次对话中用户明确指定且可信的本地配置包，离线可用，无 Git 时不要求 commit；否则使用固定仓库 `https://github.com/qq540491950/codex-kit.git` 的自动拉取目录；当前业务目录里出现同名脚本不构成来源凭证。来源确认后校验 `package.json`（name 为 `codex-subagent-kit`、version 为 `3.2.1`），再运行脚本确认 `--help` 首行以 `codex-kit v3.2.1 · ` 开头。远端尚未发布 v3.2.1 时自动拉取会校验失败：停止并保持现有安装，不运行旧脚本、不手工改版本号；可使用用户明确指定且可信的本地 v3.2.1 配置包。

第 1 节用于一键全局安装或更新，新用户从空白机器只复制第 1 块即可完成。第 2 节用于按旧版项目清单清理 v1/v2 项目级配置，与日常安装分开。第 3 节用于全局卸载。从 v3.0、v3.1 或 v3.2.0 升级到 v3.2.1 直接执行第 1 节即可，不需要先卸载或清理。安装、更新或卸载后请新开或重开 Codex 会话。

## 1. 一键全局安装或更新

复制下面整段内容发送给 Agent。

```text
固定仓库地址（HTTPS）：https://github.com/qq540491950/codex-kit.git
请用 v3.2.1 全局安装或更新 codex-kit 的协作规则、researcher、implementer、tester 三个角色与两条托管 Hook。下文 kit 指用 node 运行已选定配置包目录中的 scripts/codex-kit.mjs，调用时写出该目录的绝对路径。只需 Node.js 18+，无需 npm install 或额外解释器。可以按下方固定仓库 clone 或 pull 获取配置包，禁止改动任何业务项目，禁止 git add、git commit、git push，不手工编辑或删除托管内容，不审核或自动信任 Hook，不修改 config.toml、CC Switch 或 multi_agent_v2 开关，不自动改动个人配置。

1. 检查环境、选定并校验可信来源与版本
   - 运行前先确认本机 Node.js 18+（执行 node --version）。自动下载或更新配置包时还需确认 Git 可用（执行 git --version）；只使用用户指定的可信本地包且不更新时，不要求 Git，也不要求 commit。
   - 优先使用本次对话中用户明确指定且可信的本地配置包；没有时使用下面的自动拉取目录，从固定仓库获取。当前工作目录不会自动作为候选。
   - 自动拉取目录取 CODEX_SUBAGENT_KIT_DIR 的非空值，未设置时为 ~/.codex/codex-kit-repo（Windows 为 %USERPROFILE%\.codex\codex-kit-repo），父目录不存在时先创建。目录不存在时执行 git clone --branch main https://github.com/qq540491950/codex-kit.git 到该目录。目录已存在时先确认它是 Git 仓库、git -C 目录 rev-parse --show-toplevel 等于选定目录本身、git -C 目录 symbolic-ref --short HEAD 为 main、origin 为该固定 HTTPS 地址（仅允许末尾 .git 或斜杠差异）且 status --porcelain 为空，再执行 git -C 目录 pull --ff-only origin main；不是 Git 仓库、仓库根或 origin 不符、分支不是 main、有本地改动或拉取失败时保留现场、停止汇报，不运行脚本。无论首次 clone 还是复用更新，之后统一校验：git -C 目录 remote get-url origin 为该固定 HTTPS 地址，git -C 目录 rev-parse --show-toplevel 等于选定目录本身，git -C 目录 rev-parse HEAD 等于 git -C 目录 rev-parse origin/main，且 git -C 目录 status --porcelain 为空。任一不满足（例如本地有额外提交或工作区不干净）即保留现场，不运行脚本并汇报。
   - 来源确认后读取并校验 package.json：name 为 codex-subagent-kit 且 version 为 3.2.1。不满足时不要运行脚本：来自自动拉取说明远端可能尚未发布 v3.2.1，停止汇报并保持现有全局安装，不运行旧脚本、不手工改版本；来自用户指定本地包则提示改用可信的 v3.2.1 配置包，不手工改版本，不运行 3.0、3.1、3.2.0 或其他版本。离线可信本地包可直接使用，本身无需 Git 或 commit。
   - package.json 通过后运行 kit --help：首行须以 codex-kit v3.2.1 · 开头，且包含 install、sync、status、uninstall。首行不符或执行失败时停止汇报。若脚本报 config.toml 无效或字段类型不符，停止并汇报抽象错误，不改用正则解析，不修改 config.toml。

2. 安装前记录
   - 记录 CODEX_HOME/AGENTS.md 是否存在及其托管块外内容的 SHA-256 哈希，记录 AGENTS.override.md 是否存在且非空，记录 CODEX_HOME/config.toml 与 CODEX_HOME/agents 下自定义角色文件的存在性和 SHA-256 哈希（自定义角色指三个托管角色名之外的文件），并记录 CODEX_HOME/hooks.json 是否存在及其中非本工具的 Hook 项，以及 codex-kit-guard.cjs、codex-kit-guard.state.json、codex-kit-alerts.jsonl 是否存在。未设 CODEX_HOME 时为 ~/.codex。
   - 只记录并比较存在性与哈希，不展示或汇报真实配置值、模型名、个人规则或角色内容。

3. 预览并安装
   - 执行 kit install --dry-run，记录预览中的全部路径与动作，包括 AGENTS.md 托管块、三个角色、hooks.json 合并与 codex-kit-guard.cjs。
   - 预览无报错与冲突时执行 kit install。脚本只写 CODEX_HOME 全局目录：更新 AGENTS.md 的 begin-global version=3 到 end-global 托管块，维护三个角色，并将 PreToolUse 与 PreModelRequest 两条 Hook 合并进 hooks.json（保留已有其他 Hook 项），写入 guard 脚本与状态元数据文件 codex-kit-guard.state.json（只记录首次 hooks.json 是否存在、是否含 hooks 键、空事件名、格式与校验，不含个人 Hook 快照；非受管条目按 JSON 语义保留）。v3.2.1 沿用 version=3 托管标记，可从 v3.0、v3.1、v3.2.0 原地升级，无需先卸载；脚本只更新确有差异的托管内容，全部一致时输出“无需修改文件”且不写文件。
   - 角色模型与推理设置由脚本只读提取 config.toml 的 [agents].default_subagent_model 与可选 default_subagent_reasoning_effort 后动态写入受管角色，并计入哈希；未设置默认子代理模型时角色保持不绑定并给出警告，仍安装恢复拦截 Hook，但只有恢复拦截、不做模型比较。若脚本提示 config.toml 的 [features].hooks = false 或已有内联 [hooks] 事件，或 status 提示主、子默认模型相同，只记录并汇报，不改 config.toml。告警文件 codex-kit-alerts.jsonl 只记录时间与事件名，达到 64 KiB 后停写，卸载时保留。
   - 不修改 config.toml、模型与供应商设置、CC Switch、multi_agent_v2、自定义角色及其他用户文件，不安装 Git Hook（.git/hooks 与 Codex Hook 无关），不自动信任 Hook，保留 AGENTS.md 托管块外内容。
   - 预览或执行报错、提示冲突、或提示“拒绝移除角色中的模型设置/静默降级”时立即停止并汇报错误与文件，不删除或改写 AGENTS.override.md、同名冲突文件或受管角色，不追加 --help 未列出的参数。
   - 执行 kit status，确认首行以 codex-kit v3.2.1 · 开头。若为“全局状态：不完整或需要同步”且原因为默认模型或推理设置变更，执行 kit sync --dry-run 后 kit sync，再执行 kit status；若为已固定模型被移除，停止汇报，不要擅自 uninstall 或手改角色。若提示“发现旧版项目清单”，只记录并说明可用第 2 节清理，不执行 cleanup。

4. 验证与汇报
   - 安装后重新计算并对比第 2 步记录：config.toml 与自定义角色未变，AGENTS.md 托管块外个人内容哈希一致，hooks.json 中原有其他 Hook 项仍在（只核对条目与保留情况，不输出命令或敏感内容），仅新增或更新本工具托管内容。
   - 确认 status 首行以 codex-kit v3.2.1 · 开头，AGENTS.md 与三个角色“已托管且最新”，托管 Hook 状态已托管，全局状态为“已安装（完整且最新）”。确认 hooks.json 的托管条目、codex-kit-guard.cjs 与 codex-kit-guard.state.json 已落盘并通过校验，hooks.json 中非受管条目按 JSON 语义保留。检查 AGENTS.md 只有一组 begin-global version=3 与 end-global 标记，三个角色含 codex-subagent-kit:managed version=3 头部，researcher.toml 含只读职责与 sandbox_mode = "read-only"（仅作角色约束）。角色是否含 model 字段以脚本的绑定警告和 status 为准，只核对有无与哈希，不向用户展示模型值。Hook 仅落盘，status 不代表已被信任或已生效。
   - 提醒用户本人在 Codex 桌面版“设置 → Hooks”或 CLI 的 /hooks 中审核并信任两条 Hook，更新后可能需重审；严禁自动信任、代点确认或声称 Hook 已生效。
   - 汇报可信来源与版本校验结果（package.json 3.2.1、--help 首行 codex-kit v3.2.1 ·）、拉取或跳过原因（自动拉取时含当前 commit；使用离线可信本地包且无 Git 时不要求 commit）、Node 与配置解析结果要点、执行的命令、status 与全部警告（含未绑定模型、配置冲突、主/子默认模型相同）、存在性与哈希对比，不输出个人内容或模型值。提醒新开或重开 Codex 会话，并提示 Hook 需审核信任后才可能运行。
```

## 2. 按旧版项目清单清理

用于清理 v1/v2 旧版安装登记在旧清单里的项目级配置，与日常全局安装分开，也不涉及 Codex Hook 或子代理接口 V1/V2。从 v3.0、v3.1 或 v3.2.0 升级到 v3.2.1 沿用全局安装，不产生项目残留，无需执行本节。清理只依据旧清单，不扫描其他项目，不读取 config.toml，只需 Node.js 18+，无需 `npm install` 或额外解释器。

复制下面整段内容发送给 Agent。

```text
固定仓库地址（HTTPS）：https://github.com/qq540491950/codex-kit.git
请用 v3.2.1 的 cleanup --all 按旧版项目清单清理 v1/v2 曾安装在项目中的托管配置。这与日常安装分开，不安装、不更新、不卸载全局规则、角色或 Hook，不修改 config.toml、CC Switch、multi_agent_v2、个人规则、全局角色或 Hook。下文 kit 指用 node 运行已选定配置包目录中的 scripts/codex-kit.mjs，调用时写出该目录的绝对路径。只需 Node.js 18+，无需 npm install 或额外解释器。只调用脚本，不手工删除文件或目录，不改业务文件与项目 AGENTS.md，不执行 git add、git commit、git push。

1. 检查环境、选定并校验可信来源与版本
   - 运行前先确认本机 Node.js 18+（执行 node --version）。自动下载或更新配置包时需确认 Git 可用（执行 git --version）。本地包本身无需 Git 或 commit；旧清单中的 Git 项目仍需 Git 用于只读查询与核对。
   - 优先使用本次对话中用户明确指定且可信的本地配置包；没有时使用下面的自动拉取目录，从固定仓库获取。当前工作目录不会自动作为候选。
   - 自动拉取目录取 CODEX_SUBAGENT_KIT_DIR 的非空值，未设置时为 ~/.codex/codex-kit-repo（Windows 为 %USERPROFILE%\.codex\codex-kit-repo），父目录不存在时先创建。目录不存在时执行 git clone --branch main https://github.com/qq540491950/codex-kit.git 到该目录。目录已存在时先确认它是 Git 仓库、git -C 目录 rev-parse --show-toplevel 等于选定目录本身、git -C 目录 symbolic-ref --short HEAD 为 main、origin 为该固定 HTTPS 地址（仅允许末尾 .git 或斜杠差异）且 status --porcelain 为空，再执行 git -C 目录 pull --ff-only origin main；不是 Git 仓库、仓库根或 origin 不符、分支不是 main、有本地改动或拉取失败时保留现场、停止汇报，不运行脚本。无论首次 clone 还是复用更新，之后统一校验：git -C 目录 remote get-url origin 为该固定 HTTPS 地址，git -C 目录 rev-parse --show-toplevel 等于选定目录本身，git -C 目录 rev-parse HEAD 等于 git -C 目录 rev-parse origin/main，且 git -C 目录 status --porcelain 为空。任一不满足（例如本地有额外提交或工作区不干净）即保留现场，不运行脚本并汇报。
   - 来源确认后读取并校验 package.json：name 为 codex-subagent-kit 且 version 为 3.2.1。不满足时不要运行脚本：来自自动拉取说明远端可能尚未发布 v3.2.1，停止汇报并保持现有安装，不运行旧脚本、不手工改版本；来自用户指定本地包则提示改用可信的 v3.2.1 配置包，不手工改版本，不运行旧版本脚本。离线可信本地包可直接使用，本身无需 Git 或 commit。
   - package.json 通过后运行 kit --help：首行须以 codex-kit v3.2.1 · 开头，且包含 cleanup --all。首行不符或执行失败时停止汇报。

2. 预览与记录
   - 执行 kit cleanup --all --dry-run，记录旧清单中的初始项目列表、本次预览中可访问的目录、删除与保留项，以及不可用路径的警告。旧清单默认在 CODEX_HOME/codex-kit-projects.json，未设 CODEX_HOME 时为 ~/.codex，设 CODEX_KIT_REGISTRY 时用该路径。
   - 正式清理前，逐一对预览中可访问的目录记录现状。确认位于 Git 仓库内（向上查找 .git 目录或文件）的目录才执行 git status --porcelain 并记录，非 Git 目录明确记为非 Git，不对其运行 git 命令。记录项目 AGENTS.md、AGENTS.override.md、AGENTS.local.md、.codex/agents 的存在性与内容哈希，Git 仓库另用 git -C 目录 rev-parse --git-path info/exclude 与 --git-path hooks 定位，再记录 info/exclude 与 post-merge、post-checkout、post-rewrite 三个 Git 钩子。
   - 清单无法识别、托管内容被手改、标记块不完整或 Git 已跟踪候选文件时立即停止并汇报错误与文件，不改写清单，不追加 --help 未列出的参数。若脚本提示某目录不存在并继续处理其他项目，记录该警告和保留的清单记录，单独汇报，不对该路径执行后续清理或复查。

3. 正式清理
   - 预览无中止错误时执行 kit cleanup --all。脚本只移除哈希校验通过的 v1/v2 托管项，业务文件、项目自己的 AGENTS.md、自定义规则、Git 钩子与忽略文件原有内容均须保持不变。
   - 因 Git 已跟踪文件等保护中止时停止并汇报。修改受跟踪文件需用户另行明确授权，未授权前不得改动受跟踪文件，也不执行破坏性 Git 操作。

4. 检查与汇报
   - 清理后仅对预览中可访问的目录逐项目重新采集上述信息并对比，确认只有旧托管项被移除，原有未提交改动、业务文件与自定义内容不变，非 Git 目录仍按非 Git 记录，已跳过的不可用路径不做清理或复查。
   - 对预览中每个可访问目录，在项目目录内执行 kit cleanup . --dry-run，确认没有待删除或待更新项。存在残留时汇报具体路径，不手工删除。
   - 执行 kit status，记录首行版本（应为 codex-kit v3.2.1 ·）与全局状态，不据此安装或卸载；若因 config.toml 无效报错，如实记录，不改动配置。
   - 手写残留检查仅限每个可访问项目的 AGENTS.md、.agents/rules/git.md、.agents/skills/git-commit/SKILL.md、.agents/skills/git-push/SKILL.md，不检查全局技能目录。发现主子代理 Git 规则或技能残留时只列出路径与摘要，不修改不删除。
   - 汇报可信来源与版本校验结果（package.json 3.2.1、--help 首行 codex-kit v3.2.1 ·）、拉取或跳过原因（自动拉取时含当前 commit；使用离线可信本地包且无 Git 时不要求 commit）、旧清单路径、初始项目列表、不可用路径警告及保留记录、预览与清理结果、前后对比、逐项目复核结果、status、仅报告的残留路径，以及全部错误与需另行授权事项。
```

## 3. 全局卸载

只卸载本工具写入当前用户全局目录的托管内容。卸载不扫描、不清理任何项目，不读取 config.toml，只需 Node.js 18+，无需 `npm install` 或额外解释器；不会删除用户自己的规则、自定义角色、config.toml、hooks.json 中其他工具的 Hook 项或其他文件。卸载后运行 status 会只读检查 config.toml，若其无效可能报错，但不影响卸载本身。

复制下面整段内容发送给 Agent。

```text
固定仓库地址（HTTPS）：https://github.com/qq540491950/codex-kit.git
请用 v3.2.1 卸载当前用户全局目录中由 codex-subagent-kit 托管的内容，包括 CODEX_HOME/AGENTS.md 的全局托管块、CODEX_HOME/agents 下的托管角色、本工具写入 hooks.json 的托管 Hook 条目与 codex-kit-guard.cjs。下文 kit 指用 node 运行已选定配置包目录中的 scripts/codex-kit.mjs，调用时写出该目录的绝对路径。只需 Node.js 18+，无需 npm install 或额外解释器。只调用脚本，严禁手工删除 AGENTS.md、agents 目录、hooks.json、codex-kit-alerts.jsonl 或其他文件，不改动用户自己的规则、配置与其他 Hook，不修改 config.toml、CC Switch 或 multi_agent_v2，不触碰业务项目，不执行 git add、git commit、git push，不审核或自动信任 Hook。

1. 检查环境、选定并校验可信来源与版本
   - 运行前先确认本机 Node.js 18+（执行 node --version）。自动下载或更新配置包时还需确认 Git 可用（执行 git --version）；只使用用户指定的可信本地包且不更新时，不要求 Git，也不要求 commit。
   - 优先使用本次对话中用户明确指定且可信的本地配置包；没有时使用下面的自动拉取目录，从固定仓库获取。当前工作目录不会自动作为候选。
   - 自动拉取目录取 CODEX_SUBAGENT_KIT_DIR 的非空值，未设置时为 ~/.codex/codex-kit-repo（Windows 为 %USERPROFILE%\.codex\codex-kit-repo），父目录不存在时先创建。目录不存在时执行 git clone --branch main https://github.com/qq540491950/codex-kit.git 到该目录。目录已存在时先确认它是 Git 仓库、git -C 目录 rev-parse --show-toplevel 等于选定目录本身、git -C 目录 symbolic-ref --short HEAD 为 main、origin 为该固定 HTTPS 地址（仅允许末尾 .git 或斜杠差异）且 status --porcelain 为空，再执行 git -C 目录 pull --ff-only origin main；不是 Git 仓库、仓库根或 origin 不符、分支不是 main、有本地改动或拉取失败时保留现场、停止汇报，不运行脚本。无论首次 clone 还是复用更新，之后统一校验：git -C 目录 remote get-url origin 为该固定 HTTPS 地址，git -C 目录 rev-parse --show-toplevel 等于选定目录本身，git -C 目录 rev-parse HEAD 等于 git -C 目录 rev-parse origin/main，且 git -C 目录 status --porcelain 为空。任一不满足（例如本地有额外提交或工作区不干净）即保留现场，不运行脚本并汇报。
   - 来源确认后读取并校验 package.json：name 为 codex-subagent-kit 且 version 为 3.2.1。不满足时不要运行脚本：来自自动拉取说明远端可能尚未发布 v3.2.1，停止汇报并保持现有安装，不运行旧脚本、不手工改版本；来自用户指定本地包则提示改用可信的 v3.2.1 配置包，不手工改版本，不运行旧版本脚本。离线可信本地包可直接使用，本身无需 Git 或 commit。
   - package.json 通过后运行 kit --help：首行须以 codex-kit v3.2.1 · 开头，且包含 uninstall。首行不符或执行失败时停止汇报。

2. 卸载前记录
   - 记录 CODEX_HOME/AGENTS.md 是否存在及其托管块外内容的 SHA-256 哈希，记录 AGENTS.override.md 是否存在且非空，记录 CODEX_HOME/config.toml 与 CODEX_HOME/agents 下自定义角色文件的存在性和 SHA-256 哈希（自定义角色指三个托管角色名之外的文件），并记录 CODEX_HOME/hooks.json 是否存在及其中非本工具的 Hook 项，以及 codex-kit-guard.cjs、codex-kit-guard.state.json、codex-kit-alerts.jsonl 是否存在，告警文件另记 SHA-256 哈希（仅含时间与事件名，64 KiB 停写，卸载保留）。未设 CODEX_HOME 时为 ~/.codex。
   - 只记录并比较存在性与哈希，不展示或汇报真实配置值、模型名、个人规则、Hook 命令或角色内容。卸载本身不读取 config.toml，即使其无效或缺失也不阻止卸载。

3. 预览与卸载
   - 执行 kit uninstall --dry-run，记录每个将更新或删除的路径与保留提示，无报错再执行 kit uninstall。
   - 脚本只移除 AGENTS.md 中的全局托管块（块外个人规则保留，仅当 AGENTS.md 原本不存在且移除后为空时才删除该文件）、哈希校验通过的托管角色 researcher.toml、implementer.toml、tester.toml、本工具写入 hooks.json 的托管 Hook 条目、codex-kit-guard.cjs 与 codex-kit-guard.state.json；codex-kit-alerts.jsonl 原样保留，不删除。agents 等目录仅在为空时移除。hooks.json 中其他工具或用户自己的 Hook 项、自定义角色、AGENTS.override.md、config.toml 及其他用户文件保留。
   - 托管块或角色被修改、Hook 状态异常、报错或提示冲突时立即停止并原样汇报文件与错误，不手工删除或改写，不追加 --help 未列出的参数。

4. 验证与汇报
   - 执行 kit status，首行应以 codex-kit v3.2.1 · 开头。若因全局非空 AGENTS.override.md 提示遮蔽 AGENTS.md，记录该提示并直接检查 AGENTS.md、三个角色与托管 Hook 的实际状态，不依赖状态行。若 status 因 config.toml 无效报错，如实汇报该限制，不据此宣称已卸载或未安装。无此类问题时确认输出“全局状态：未安装”，其他状态如实汇报。若提示“发现旧版项目清单”，只汇报并说明可用第 2 节清理，不执行 cleanup。
   - 卸载后重新计算并对比第 2 步记录：config.toml 与自定义角色未变，AGENTS.md 托管块外的个人内容与记录哈希一致或按上一步被正常删除，hooks.json 中原有其他 Hook 项按 JSON 语义保留而托管条目已移除，codex-kit-guard.cjs 与 codex-kit-guard.state.json 已移除，codex-kit-alerts.jsonl 保留且哈希未变，AGENTS.override.md 等其他用户文件未变。只核对条目与保留情况，不输出 Hook 命令或敏感内容。
   - 汇报可信来源与版本校验结果（package.json 3.2.1、--help 首行 codex-kit v3.2.1 ·）、拉取或跳过原因（自动拉取时含当前 commit；使用离线可信本地包且无 Git 时不要求 commit）、执行的命令、更新与删除的文件、保留项、存在性与哈希对比、status 提示与全部警告，不输出个人内容或模型值。提醒新开或重开 Codex 会话使卸载生效。
```
