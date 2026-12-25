# Codex 子代理协作包 v3.1 提示词

本配置包 v3.1 采用完全全局安装，沿用 v3 托管格式（`version=3`），只更新模板与哈希，可从 v3.0 原地 `sync` 或 `install`，不新增命令。协作规则写入用户全局 `~/.codex/AGENTS.md` 的托管块，三个子代理角色 `researcher`、`implementer`、`tester` 写入 `~/.codex/agents/`。脚本遵循环境变量 `CODEX_HOME`，未设置时使用 `~/.codex`。日常安装与卸载只处理全局目录，不改动任何业务项目。

下面三节提示词各自独立，按需整段复制给能执行终端命令的 Agent，无需填写路径或参数。本机需有 Node.js 18+ 与 Git，并能访问固定仓库 `https://github.com/qq540491950/codex-kit.git`。每段都会先选定配置包：优先使用本次对话中用户明确指定且可信的本地配置包，否则使用自动拉取目录。当前业务目录里出现同名脚本不构成来源凭证，不会自动采用。来源确认后先校验 `package.json`（name 为 `codex-subagent-kit`、version 为 `3.1.x`），再运行脚本确认 `--help` 与 `status` 首行均以 `codex-kit v3.1 · ` 开头。自动拉取后仍为 3.0，说明 3.1 尚未发布：停止并汇报，保持现有安装，可改用用户明确指定的可信本地 3.1 配置包重发对应提示词。

第 1 节用于一键全局安装或更新。第 2 节用于按旧版项目清单清理 v1/v2 项目级配置，与日常安装分开。第 3 节用于全局卸载。从 v3.0 升级到 v3.1 直接执行第 1 节即可，不需要先卸载或清理。安装、更新或卸载后请新开或重开 Codex 会话。

## 1. 一键全局安装或更新

复制下面整段内容发送给 Agent。

```text
请用 v3.1 全局安装或更新 codex-kit 的协作规则与 researcher、implementer、tester 三个角色。下文 kit 指用 node 运行已选定配置包目录中的 scripts/codex-kit.mjs，调用时写出该目录的绝对路径。可以 clone 或 pull 获取配置包，禁止改动任何业务项目，禁止 git add、git commit、git push，不手工编辑或删除托管内容。

1. 选定并校验配置包
   - 优先使用本次对话中用户明确指定且可信的本地配置包；没有时使用下面的自动拉取目录。当前工作目录不会自动作为候选。
   - 自动拉取目录取 CODEX_SUBAGENT_KIT_DIR 的非空值，未设置时为 ~/.codex/codex-kit-repo（Windows 为 %USERPROFILE%\.codex\codex-kit-repo）。目录不存在时执行 git clone https://github.com/qq540491950/codex-kit.git 到该目录。已存在时先执行 git -C 目录 remote get-url origin，地址须为 https://github.com/qq540491950/codex-kit.git（仅允许末尾 .git 或斜杠差异），不一致或不是 Git 仓库时停止汇报。地址一致时执行 git -C 目录 status --porcelain：干净才执行 git -C 目录 pull --ff-only；有本地改动时保护现场、跳过拉取并汇报，不直接运行未确认的本地改动脚本，待用户确认后再继续。
   - 来源确认后先读取并校验 package.json：name 为 codex-subagent-kit 且 version 为 3.1.x。不满足时不要运行脚本：来自自动拉取说明远端可能尚未发布 3.1，停止汇报并保持现有全局安装；来自用户指定的本地配置包则提示用户更新或改用可信的 3.1 配置包。
   - package.json 通过后再运行 kit --help：首行须以 codex-kit v3.1 · 开头，且帮助包含 install、sync、status、uninstall。首行不符（例如仍为 codex-kit v3）或执行失败时停止汇报，不得运行 3.0 或其他版本，并按上一条方式提示改用用户明确指定的可信本地 3.1 配置包或等待发布。

2. 安装前记录
   - 写入前记录 CODEX_HOME/AGENTS.md 是否存在及其托管块外内容的 SHA-256 哈希，并记录 CODEX_HOME/config.toml 与 CODEX_HOME/agents 下自定义角色文件的存在性和 SHA-256 哈希，未设 CODEX_HOME 时为 ~/.codex。自定义角色指 CODEX_HOME/agents 下三个托管角色名之外的文件。
   - 只记录并比较存在性与哈希，不展示或汇报真实配置值、个人规则或角色内容。

3. 预览并安装
   - 执行 kit install --dry-run，记录预览中的全部路径与动作。
   - 无报错与冲突时执行 kit install。v3.1 沿用 version=3 托管标记，只更新模板与哈希，可从 v3.0 直接原地升级，无需先卸载，也没有新增命令。脚本只写 CODEX_HOME 指向的全局目录，更新 AGENTS.md 的 begin-global version=3 到 end-global 托管块，并维护 agents 下的 researcher.toml、implementer.toml、tester.toml。
   - 不修改 CODEX_HOME/config.toml、模型与供应商设置、[agents] 并发与默认子代理模型设置、自定义角色及其他用户文件，不安装 Git Hook，保留 AGENTS.md 托管块外的原有内容。
   - 预览或执行报错、提示冲突时立即停止并汇报错误与文件，不删除或改写 AGENTS.override.md 及同名冲突文件，不追加 --help 未列出的参数。
   - 执行 kit status，确认首行以 codex-kit v3.1 · 开头。若为“全局状态：不完整或需要同步”，执行 kit sync --dry-run 后 kit sync，再执行 kit status。仍异常则停止汇报。若提示“发现旧版项目清单”，只记录并说明可用第 2 节清理，不执行 cleanup。

4. 验证与汇报
   - 安装后重新计算并对比第 2 步记录的存在性与哈希，确认 config.toml 与自定义角色未变，AGENTS.md 托管块外的个人内容哈希一致，仅新增或更新全局托管块与三个托管角色。
   - 确认 kit status 首行以 codex-kit v3.1 · 开头，AGENTS.md 与三个角色“已托管且最新”，全局状态为“已安装（完整且最新）”。检查 AGENTS.md 只有一组 begin-global version=3 与 end-global 标记，三个角色文件含 codex-subagent-kit:managed version=3 头部、对应 name、developer_instructions，未硬编码 model，researcher.toml 声明只读职责并含 sandbox_mode = "read-only"（仅作角色约束，不代表改变宿主沙箱权限）。
   - 确认未改动任何业务项目，未新增 Git Hook。汇报配置包来源（用户指定本地或自动拉取）与版本校验结果（package.json 3.1.x 与 --help 首行以 codex-kit v3.1 · 开头）、拉取或跳过原因（含当前 commit）、存在性与哈希对比结果、执行的命令、status 与全部警告，不输出个人内容。提醒新开或重开 Codex 会话使规则与角色生效。
```

## 2. 按旧版项目清单清理

用于清理 v1/v2 旧版安装登记在旧清单里的项目级配置，与日常全局安装分开。v3.0 升级到 v3.1 不产生项目残留，无需执行本节。清理只依据旧清单，不扫描其他项目。

复制下面整段内容发送给 Agent。

```text
请用 v3.1 的 cleanup --all 按旧版项目清单清理 v1/v2 曾安装在项目中的托管配置。这与日常安装分开，不安装、不更新、不卸载全局规则与角色。下文 kit 指用 node 运行已选定配置包目录中的 scripts/codex-kit.mjs，调用时写出该目录的绝对路径。只调用脚本，不手工删除文件或目录，不改业务文件与项目 AGENTS.md，不执行 git add、git commit、git push。

1. 选定并校验配置包
   - 优先使用本次对话中用户明确指定且可信的本地配置包；没有时使用下面的自动拉取目录。当前工作目录不会自动作为候选。
   - 自动拉取目录取 CODEX_SUBAGENT_KIT_DIR 的非空值，未设置时为 ~/.codex/codex-kit-repo（Windows 为 %USERPROFILE%\.codex\codex-kit-repo）。目录不存在时执行 git clone https://github.com/qq540491950/codex-kit.git 到该目录。已存在时先执行 git -C 目录 remote get-url origin，地址须为 https://github.com/qq540491950/codex-kit.git（仅允许末尾 .git 或斜杠差异），不一致或不是 Git 仓库时停止汇报。地址一致时执行 git -C 目录 status --porcelain：干净才执行 git -C 目录 pull --ff-only；有本地改动时保护现场、跳过拉取并汇报，不直接运行未确认的本地改动脚本，待用户确认后再继续。
   - 来源确认后先读取并校验 package.json：name 为 codex-subagent-kit 且 version 为 3.1.x。不满足时不要运行脚本：来自自动拉取说明远端可能尚未发布 3.1，停止汇报；来自用户指定的本地配置包则提示用户更新或改用可信的 3.1 配置包。
   - package.json 通过后再运行 kit --help：首行须以 codex-kit v3.1 · 开头，且帮助包含 cleanup --all。首行不符（例如仍为 codex-kit v3）或执行失败时停止汇报，不得运行 3.0 或其他版本，并按上一条方式提示改用用户明确指定的可信本地 3.1 配置包或等待发布。

2. 预览与记录
   - 执行 kit cleanup --all --dry-run，记录旧清单中的初始项目列表、本次预览中可访问的目录、删除与保留项，以及不可用路径的警告。旧清单默认在 CODEX_HOME/codex-kit-projects.json，未设 CODEX_HOME 时为 ~/.codex，设 CODEX_KIT_REGISTRY 时用该路径。
   - 正式清理前，逐一对预览中可访问的目录记录现状。确认位于 Git 仓库内（向上查找 .git 目录或文件）的目录才执行 git status --porcelain 并记录，非 Git 目录明确记为非 Git，不对其运行 git 命令。记录项目 AGENTS.md、AGENTS.override.md、AGENTS.local.md、.codex/agents 的存在性与内容哈希，Git 仓库另用 git -C 目录 rev-parse --git-path info/exclude 与 --git-path hooks 定位，再记录 info/exclude 与 post-merge、post-checkout、post-rewrite 三个钩子。
   - 清单无法识别、托管内容被手改、标记块不完整或 Git 已跟踪候选文件时立即停止并汇报错误与文件，不改写清单，不追加 --help 未列出的参数。若脚本提示某目录不存在并继续处理其他项目，记录该警告和保留的清单记录，单独汇报，不对该路径执行后续清理或复查。

3. 正式清理
   - 预览无中止错误时执行 kit cleanup --all。脚本只移除哈希校验通过的 v1/v2 托管项，业务文件、项目自己的 AGENTS.md、自定义规则、钩子与忽略文件原有内容均须保持不变。
   - 因 Git 已跟踪文件等保护中止时停止并汇报。修改受跟踪文件需用户另行明确授权，未授权前不得改动受跟踪文件，也不执行破坏性 Git 操作。

4. 检查与汇报
   - 清理后仅对预览中可访问的目录逐项目重新采集上述信息并对比，确认只有旧托管项被移除，原有未提交改动、业务文件与自定义内容不变，非 Git 目录仍按非 Git 记录，已跳过的不可用路径不做清理或复查。
   - 对预览中每个可访问目录，在项目目录内执行 kit cleanup . --dry-run，确认没有待删除或待更新项。存在残留时汇报具体路径，不手工删除。
   - 执行 kit status，记录首行的版本与全局状态，不据此安装或卸载。
   - 手写残留检查仅限每个可访问项目的 AGENTS.md、.agents/rules/git.md、.agents/skills/git-commit/SKILL.md、.agents/skills/git-push/SKILL.md，不检查全局技能目录。发现主子代理 Git 规则或技能残留时只列出路径与摘要，不修改不删除。
   - 汇报配置包来源与版本校验结果、旧清单路径、初始项目列表、不可用路径警告及保留记录、预览与清理结果、前后对比、逐项目复核结果、status、仅报告的残留路径，以及全部错误与需另行授权事项。
```

## 3. 全局卸载

只卸载本工具写入当前用户全局目录的托管内容。卸载不扫描、不清理任何项目，也不会删除用户自己的规则、自定义角色、config.toml 或其他文件。

复制下面整段内容发送给 Agent。

```text
请用 v3.1 卸载当前用户全局目录中由 codex-subagent-kit 托管的内容，包括 CODEX_HOME/AGENTS.md 的全局托管块与 CODEX_HOME/agents 下的托管角色。下文 kit 指用 node 运行已选定配置包目录中的 scripts/codex-kit.mjs，调用时写出该目录的绝对路径。只调用脚本，严禁手工删除 AGENTS.md、agents 目录或其他文件，不改动用户自己的规则与配置，不触碰业务项目，不执行 git add、git commit、git push。

1. 选定并校验配置包
   - 优先使用本次对话中用户明确指定且可信的本地配置包；没有时使用下面的自动拉取目录。当前工作目录不会自动作为候选。
   - 自动拉取目录取 CODEX_SUBAGENT_KIT_DIR 的非空值，未设置时为 ~/.codex/codex-kit-repo（Windows 为 %USERPROFILE%\.codex\codex-kit-repo）。目录不存在时执行 git clone https://github.com/qq540491950/codex-kit.git 到该目录。已存在时先执行 git -C 目录 remote get-url origin，地址须为 https://github.com/qq540491950/codex-kit.git（仅允许末尾 .git 或斜杠差异），不一致或不是 Git 仓库时停止汇报。地址一致时执行 git -C 目录 status --porcelain：干净才执行 git -C 目录 pull --ff-only；有本地改动时保护现场、跳过拉取并汇报，不直接运行未确认的本地改动脚本，待用户确认后再继续。
   - 来源确认后先读取并校验 package.json：name 为 codex-subagent-kit 且 version 为 3.1.x。不满足时不要运行脚本：来自自动拉取说明远端可能尚未发布 3.1，停止汇报；来自用户指定的本地配置包则提示用户更新或改用可信的 3.1 配置包。
   - package.json 通过后再运行 kit --help：首行须以 codex-kit v3.1 · 开头，且帮助包含 uninstall。首行不符（例如仍为 codex-kit v3）或执行失败时停止汇报，不得运行 3.0 或其他版本，并按上一条方式提示改用用户明确指定的可信本地 3.1 配置包或等待发布。

2. 卸载前记录
   - 写入前记录 CODEX_HOME/AGENTS.md 是否存在及其托管块外内容的 SHA-256 哈希，记录 CODEX_HOME/AGENTS.override.md 是否存在且非空，并记录 CODEX_HOME/config.toml 与 CODEX_HOME/agents 下自定义角色文件的存在性和 SHA-256 哈希，未设 CODEX_HOME 时为 ~/.codex。自定义角色指 CODEX_HOME/agents 下三个托管角色名之外的文件。
   - 只记录并比较存在性与哈希，不展示或汇报真实配置值、个人规则或角色内容。

3. 预览与卸载
   - 执行 kit uninstall --dry-run，记录每个将更新或删除的路径与保留提示，无报错再执行 kit uninstall。
   - 脚本只移除 AGENTS.md 中的全局托管块，托管块外的个人规则保留，仅当 AGENTS.md 原本不存在且移除托管块后为空时才删除该文件。脚本会删除哈希校验通过的 v1、v2、v3 托管角色 researcher.toml、implementer.toml、tester.toml，自定义角色保留，AGENTS.override.md 等遮蔽文件及其他用户文件不动，agents 目录仅在为空时移除。
   - 托管块或角色被修改、标记异常、报错或提示冲突时立即停止并原样汇报文件与错误，不手工删除或改写，不追加 --help 未列出的参数。

4. 验证与汇报
   - 执行 kit status，首行应以 codex-kit v3.1 · 开头。若因全局非空 AGENTS.override.md 提示遮蔽 AGENTS.md，记录该提示，并直接检查 AGENTS.md 的托管块与三个角色文件的实际状态来核对卸载结果，不依赖状态行。无此提示时确认输出“全局状态：未安装”，其他状态如实汇报。若提示“发现旧版项目清单”，只汇报并说明可用第 2 节清理，不执行 cleanup。
   - 卸载后重新计算并对比第 2 步记录的存在性与哈希，确认 config.toml 与自定义角色未变，AGENTS.md 托管块外的个人内容与记录哈希一致或按上一步被正常删除，托管内容已移除，AGENTS.override.md 等其他用户文件未变。
   - 汇报配置包来源与版本校验结果、拉取或跳过原因（含当前 commit）、执行的命令、更新与删除的文件、保留项、存在性与哈希对比、status 提示与全部警告，不输出个人内容。提醒新开或重开 Codex 会话使卸载生效。
```
