# codex-kit v3.5.0 操作提示词

选择一个场景，只复制该节的文本框。每段均可单独使用。命令中的 `kit` 是提示词内约定的脚本调用方式。完整背景见[图文手册](../docs/guide.md)。

| 场景 | 写入范围与用量 |
| --- | --- |
| [1. 全局安装或更新](#1-全局安装或更新) | 获取配置包，更新当前用户的规则、角色和 Hook |
| [2. 按旧版项目清单清理](#2-按旧版项目清单清理) | 获取配置包，仅处理清单内 v1/v2 旧项目和对应清单记录 |
| [3. 全局卸载](#3-全局卸载) | 获取配置包，移除全局托管内容 |
| [4. 只读检查全局安装](#4-只读检查全局安装) | 使用本地包，不联网、不写文件、不派单 |
| [5. 新会话运行验证](#5-新会话运行验证) | 仅派一个只读角色。会发起模型请求并可能产生用量 |

## 1. 全局安装或更新

适用于首次安装或从 v3.0、v3.1、v3.2.x、v3.3.0、v3.3.1、v3.4.0 原地升级。使用已解压的 [v3.5.0 源码包](https://github.com/qq540491950/codex-kit/releases/tag/v3.5.0) 时，请在提示词中指定可信本地包路径。只修改默认模型或推理强度无需同步。

```text
请安装或更新 codex-kit v3.5.0 的全局协作规则、researcher、implementer、tester 和两条 Codex Hook。只处理安装与磁盘验证，不执行旧项目清理、卸载或运行验证，不派子代理。不修改 config.toml、供应商、CC Switch、multi_agent_v2 或业务项目，不执行 git add、git commit、git push，不代替用户信任 Hook。

1. 选择可信配置包
先确认 Node.js 18+（node --version）。优先使用本次对话中用户明确指定的可信本地包，可离线使用，无需 Git 或 commit 来验证本地包本身。不得仅凭当前目录存在同名脚本就信任它。
没有指定本地包时先检查 git --version。固定来源为 https://github.com/qq540491950/codex-kit.git，下载目录取非空的 CODEX_SUBAGENT_KIT_DIR，默认 ~/.codex/codex-kit-repo。目录不存在时创建必要的父目录，用 git clone --branch main 从固定来源克隆到该目录。复用已有目录时先在该目录核对 git rev-parse --show-toplevel 就是该目录、git symbolic-ref --short HEAD 为 main、git remote get-url origin 为固定 HTTPS 地址（仅允许末尾 .git 或斜杠差异）、git status --porcelain 为空。
仅在更新已有克隆时，拉取前还要在配置包根目录执行 git status --porcelain --ignored -- AGENTS.md。若显示 !! AGENTS.md，保留现场并停止，提醒用户将该个人文件移到仓库外妥善保存。仅当检查成功且无输出时执行 git pull --ff-only origin main。
克隆或更新后重新核对仓库根目录、分支、来源和工作区状态，并确认 git rev-parse HEAD 与 git rev-parse origin/main 相同。任一步失败或有额外本地提交，保留现场并停止，不重置或覆盖本地改动。不要回显含凭据的远端地址。
核对 package.json 的 name 为 codex-subagent-kit、version 为 3.5.0 后才可运行脚本。下文 kit 表示用 node 调用该包 scripts/codex-kit.mjs 的绝对路径。kit --help 必须返回 0，首行以 codex-kit v3.5.0 · 开头，且列出 install、sync、status、uninstall。任何核验不符立即停止，不能手改版本或运行其他版本脚本。

2. 记录现状
全局目录为 CODEX_HOME，未设置时用 ~/.codex。路径先解析为绝对路径。记录 AGENTS.md 是否存在及托管块外个人内容的 SHA-256，按脚本边界排除完整托管块和其结束标记后的一个换行，保留 BOM 与原换行。记录 AGENTS.override.md 是否非空、config.toml 和 agents/ 下自定义角色（含同名非托管文件）的存在性与哈希。记录 hooks.json 是否存在及非本工具 Hook 项以便按 JSON 语义比较。记录 codex-kit-guard.cjs、codex-kit-guard.state.json 和 codex-kit-alerts.jsonl 的存在性，已有告警文件另记哈希。

3. 预览和安装
执行 kit install --dry-run。只有退出码 0 且变更仅涉及全局 AGENTS.md 托管块、agents/ 下三个托管角色、hooks.json 托管条目、codex-kit-guard.cjs 和 codex-kit-guard.state.json 时才执行 kit install。无需修改文件时也可继续核验。发现冲突、目标异常或非零退出码则停止，不手改文件。配置无效时仅说明错误类型。
仅提示未配置默认模型、主子默认模型相同、[features].hooks = false、已有内联 Hook 或旧版清单时，记录警告，不擅自修改配置。不要执行 cleanup。

4. 核验
执行 kit status，要求退出码 0、首行以 codex-kit v3.5.0 · 开头、目录正确且显示“全局状态：已安装（完整且最新）”。再执行 kit install --dry-run，要求退出码 0 且显示“无需修改文件”。任一失败均不得宣称安装完成。
核对 AGENTS.md 只有一组 begin-global version=3 和 end-global 标记。三个角色均为已托管且最新，头部含 codex-subagent-kit:managed version=3，均无 model 和 model_reasoning_effort 字段。researcher.toml 应含只读职责和 sandbox_mode = "read-only"。核对 PreToolUse、PreModelRequest、守卫脚本及状态文件的托管完整性，确认未出现重复条目。
对比第 2 步，确认个人内容、配置、自定义角色和其他 Hook 保留。告警文件仅在发生事件时创建或追加，遇到变化要区分运行中的守卫写入与安装器改动。三个角色继承 [agents] 默认模型与推理强度。仅调整这两项无需 sync。确认磁盘安装后提醒用户本人到 Codex 设置 → Hooks 或 CLI /hooks 审核并信任，更新后可能需复审。建议新开会话验证。不要以 status 或文件存在证明 Hook 已生效。
汇报来源、版本、执行的命令和退出码、差异、全部警告、错误与未验证项。自动下载时附提交号，本地包说明跳过下载的原因。仅报告检查结果，隐藏凭据、个人内容、模型值、Hook 命令和文件正文。
```

## 2. 按旧版项目清单清理

仅在曾安装项目级 v1/v2 时使用。若缺少清单，见[单目录预览与清理](../docs/guide.md#预览和执行)。从 v3.3.0 等全局版升级时无需此操作。

```text
请用 codex-kit v3.5.0 按旧版清单清理 v1/v2 的项目级托管内容。只处理已登记项目及对应清单记录，不扫描其他项目，不修改全局安装、config.toml、个人规则、项目 AGENTS.md、业务文件或自定义 Hook。不要手工删文件或执行 git add、git commit、git push。

1. 检查来源和运行环境
先确认 Node.js 18+（node --version）。优先使用本次对话中用户明确指定的可信本地包，可离线使用，无需 Git 或 commit 来验证本地包本身。不得仅凭当前目录存在同名脚本就信任它。
没有指定本地包时先检查 git --version。固定来源为 https://github.com/qq540491950/codex-kit.git，下载目录取非空的 CODEX_SUBAGENT_KIT_DIR，默认 ~/.codex/codex-kit-repo。目录不存在时创建必要的父目录，用 git clone --branch main 从固定来源克隆到该目录。复用已有目录时先在该目录核对 git rev-parse --show-toplevel 就是该目录、git symbolic-ref --short HEAD 为 main、git remote get-url origin 为固定 HTTPS 地址（仅允许末尾 .git 或斜杠差异）、git status --porcelain 为空。
仅在更新已有克隆时，拉取前还要在配置包根目录执行 git status --porcelain --ignored -- AGENTS.md。若显示 !! AGENTS.md，保留现场并停止，提醒用户将该个人文件移到仓库外妥善保存。仅当检查成功且无输出时执行 git pull --ff-only origin main。
克隆或更新后重新核对仓库根目录、分支、来源和工作区状态，并确认 git rev-parse HEAD 与 git rev-parse origin/main 相同。任一步失败或有额外本地提交，保留现场并停止，不重置或覆盖本地改动。不要回显含凭据的远端地址。
核对 package.json 的 name 为 codex-subagent-kit、version 为 3.5.0 后才可运行脚本。下文 kit 表示用 node 调用该包 scripts/codex-kit.mjs 的绝对路径。kit --help 必须返回 0，首行以 codex-kit v3.5.0 · 开头，且列出 cleanup --all。不符则停止，不能改版本号。清理任何可访问的目录都需要 Git，即使目标为非 Git 目录，脚本也会调用 Git 判断仓库归属。正式预览前检查 git --version。

2. 预览与记录
全局目录为 CODEX_HOME，未设置时用 ~/.codex。路径先解析为绝对路径。清单优先取 CODEX_KIT_REGISTRY，默认是全局目录下的 codex-kit-projects.json。先记录清单路径和初始目标，再执行 kit cleanup --all --dry-run。不存在清单或没有项目时不要自行寻找项目。空清单可能会被脚本移除。
记录预览的变更、保留项及跳过的缺失目录。缺失目录保留清单记录，勿创建或复查。非零退出码、无效清单、已被 Git 跟踪的候选文件、手改的托管内容、标记残缺、链接或非目录目标均须停止，保留现场并汇报。
逐一记录可访问项目的 AGENTS.md、AGENTS.override.md、AGENTS.local.md、.codex/agents 的存在性和哈希。用 git rev-parse --show-toplevel 判断仓库归属。确认是非 Git 目录后跳过其余 Git 检查。其他 Git 错误不可当作非仓库。
Git 项目先记录 git status --porcelain，再用 git rev-parse --git-common-dir 和 git rev-parse --git-dir 定位，返回的相对路径从项目目录解析。记录公共目录的 info/exclude 和 hooks/ 下 post-merge、post-checkout、post-rewrite。不要沿 core.hooksPath 检查或修改自定义钩子。Worktree 注意区分 worktree:<工作树根目录名> 和子目录后缀，保留其他目标的标记。

3. 正式清理
只在预览成功、清单和目标未变且变更范围符合预期时执行 kit cleanup --all。脚本只移除通过校验的旧托管文件、对应旧标记块和由此变空的目录，并更新清单。不要强制删除、替换项目业务文件或改动暂存区。失败时记录退出码并停止。

4. 复查
对已处理的每个项目，在其目录用同一个绝对脚本路径执行 kit cleanup . --dry-run，要求退出码 0 且显示“无需修改文件”。对照第 2 步检查实际隐藏文件、标记块、Git 状态及个人内容。批量成功后清单应已移除或仅余跳过的缺失目录，清单原本不存在也属正常。
仅在已处理项目中检查 AGENTS.md、.agents/rules/git.md、.agents/skills/git-commit/SKILL.md、.agents/skills/git-push/SKILL.md 的手写残留。只报告候选路径和摘要，不删除。
另行执行 kit status，记录版本和全局状态。cleanup 不解析 config.toml，status 会读取它，后者因无效配置中止时单独报告，不据此重新清理或更改全局安装。
汇报来源、版本、执行的命令和退出码、差异、全部警告、错误与未验证项。自动下载时附提交号，本地包说明跳过下载的原因。仅报告检查结果，隐藏凭据、个人内容、模型值、Hook 命令和文件正文。
```

## 3. 全局卸载

移除当前用户的全局托管内容。保留配置包和可选的 npm 命令链接。

```text
请用 codex-kit v3.5.0 卸载全局托管内容。只通过脚本卸载，不手工删除文件，不清理旧项目或 npm 链接，不改动个人规则和其他 Hook。不修改 config.toml、供应商、CC Switch、multi_agent_v2 或业务项目，不执行 git add、git commit、git push，不代替用户信任 Hook。

1. 选择可信配置包
先确认 Node.js 18+（node --version）。优先使用本次对话中用户明确指定的可信本地包，可离线使用，无需 Git 或 commit 来验证本地包本身。不得仅凭当前目录存在同名脚本就信任它。
没有指定本地包时先检查 git --version。固定来源为 https://github.com/qq540491950/codex-kit.git，下载目录取非空的 CODEX_SUBAGENT_KIT_DIR，默认 ~/.codex/codex-kit-repo。目录不存在时创建必要的父目录，用 git clone --branch main 从固定来源克隆到该目录。复用已有目录时先在该目录核对 git rev-parse --show-toplevel 就是该目录、git symbolic-ref --short HEAD 为 main、git remote get-url origin 为固定 HTTPS 地址（仅允许末尾 .git 或斜杠差异）、git status --porcelain 为空。
仅在更新已有克隆时，拉取前还要在配置包根目录执行 git status --porcelain --ignored -- AGENTS.md。若显示 !! AGENTS.md，保留现场并停止，提醒用户将该个人文件移到仓库外妥善保存。仅当检查成功且无输出时执行 git pull --ff-only origin main。
克隆或更新后重新核对仓库根目录、分支、来源和工作区状态，并确认 git rev-parse HEAD 与 git rev-parse origin/main 相同。任一步失败或有额外本地提交，保留现场并停止，不重置或覆盖本地改动。不要回显含凭据的远端地址。
核对 package.json 的 name 为 codex-subagent-kit、version 为 3.5.0 后才可运行脚本。下文 kit 表示用 node 调用该包 scripts/codex-kit.mjs 的绝对路径。kit --help 必须返回 0，首行以 codex-kit v3.5.0 · 开头，且列出 uninstall 和 status。任何核验不符则停止，不能改版本号。

2. 卸载前记录
全局目录为 CODEX_HOME，未设置时用 ~/.codex。路径先解析为绝对路径。记录 AGENTS.md 是否存在及托管块外个人内容的 SHA-256，按脚本边界排除完整托管块和其结束标记后的一个换行，保留 BOM 与原换行。记录 AGENTS.override.md 是否非空、config.toml 和 agents/ 下自定义角色（含同名非托管文件）的存在性与哈希。记录 hooks.json 是否存在及非本工具 Hook 项以便按 JSON 语义比较。记录 codex-kit-guard.cjs、codex-kit-guard.state.json 和 codex-kit-alerts.jsonl 的存在性，已有告警文件另记哈希。
记录时只做本地比对，不输出文件内容。uninstall 本身不解析 config.toml。非空 AGENTS.override.md、无效配置和同名非托管角色不阻止卸载。

3. 预览与卸载
执行 kit uninstall --dry-run，检查退出码、预览与保留项。仅当退出码为 0 且变更限于托管内容时执行 kit uninstall。遇到手改的托管文件、Hook 冲突或错误时停止并如实汇报，不强制删除。

4. 验证
检查 AGENTS.md 托管块、三个托管角色、本工具的 PreToolUse 和 PreModelRequest 条目、codex-kit-guard.cjs、codex-kit-guard.state.json 已移除。只移除由此变空的角色目录。仅当规则文件原本不存在且删块后为空时才删除它。
对比第 2 步的个人内容哈希和存在性。config.toml、AGENTS.override.md、自定义及同名非托管角色、已有 codex-kit-alerts.jsonl 应保留，hooks.json 中非托管条目按 JSON 语义保留。
执行 kit status，正常时要求退出码 0、首行以 codex-kit v3.5.0 · 开头、目录正确且显示“全局状态：未安装”。若非空 AGENTS.override.md 遮蔽规则或 config.toml 无效使 status 失败，分别汇报卸载命令、文件核验和状态检查受阻的情况。不能只凭状态检查报错判定卸载成败。发现旧清单只记录，不执行 cleanup。提醒用户新开会话。
汇报来源、版本、执行的命令和退出码、差异、全部警告、错误与未验证项。自动下载时附提交号，本地包说明跳过下载的原因。仅报告检查结果，隐藏凭据、个人内容、模型值、Hook 命令和文件正文。
```

## 4. 只读检查全局安装

适合日常巡检、升级前确认版本或排查命令路径。无需联网或授权写入。

```text
请只读检查本机 codex-kit v3.5.0 全局安装。不联网、不下载、不更新、不写任何文件，不安装、不同步、不清理、不卸载、不派子代理、不触发验证请求、不执行 Git 写操作、不审核或信任 Hook。

1. 全局目录为 CODEX_HOME，未设置时用 ~/.codex。路径先解析为绝对路径。先执行 node --version 确认 Node.js 18+。优先使用用户指定的可信本地配置包。否则只检查 CODEX_SUBAGENT_KIT_DIR、默认 ~/.codex/codex-kit-repo 或全局 codex-kit 命令实际指向的已知可信包。若存在多个版本，说明各自来源与路径，不能仅因当前目录有同名文件就信任它。没有可信包时只核对可见文件，标明版本或完整性无法确认，禁止自动拉取。
2. 核对 package.json 的 name 为 codex-subagent-kit、version 为 3.5.0 后才可运行脚本。下文 kit 表示用 node 调用该包 scripts/codex-kit.mjs 的绝对路径。kit --help 必须返回 0，首行以 codex-kit v3.5.0 · 开头并列出 status。来源或版本不符时停止脚本检查，仅报告差异，不执行未知版本。
3. 来源和版本核验通过后，只执行 kit status 作为安装检查。记录退出码、首行版本、全局目录、规则块、researcher、implementer、tester、hooks.json、codex-kit-guard.cjs、codex-kit-guard.state.json、默认设置是否配置及警告。检查非空 AGENTS.override.md、同名非托管角色、PreToolUse 和 PreModelRequest 条目。仅核对存在性、托管标记与状态，告警文件可不存在。若配置无效或检查报错，保留原始退出码，禁止手工解析或输出配置内容。
4. 只有退出码 0 且显示“全局状态：已安装（完整且最新）”才报告磁盘完整。“全局状态：未安装”也可能返回 0。“不完整或需要同步”或配置错误应逐项说明，缺少状态行时报告检查受阻。旧清单提示仅代表路径存在。不要从文件推断 Hook 已信任、已生效或模型路由正确。
5. 汇报版本、检查结果、警告和建议，不执行修复。不得输出真实模型名、供应商、配置内容、Hook 命令、凭据或个人规则。
```

## 5. 新会话运行验证

在新开的 Codex 会话内使用。只验证一个只读角色的实际运行。可配合用户已经完成的 Hook 审核检查运行证据。

```text
请在当前新会话中验证 codex-kit v3.5.0 的协作规则和角色。仅做只读验证，不修改文件、配置或 Git 状态，不安装、不卸载、不运行清理、不审核或信任 Hook。不得输出具体模型值、个人规则原文、凭据、配置或日志正文。

1. 先确认当前项目允许派单，再检查 researcher、implementer、tester 和派单接口。若明确要求单代理、缺少 researcher 或没有独立派单能力，报告受阻，禁止更换角色、修改配置或假装验证成功。
2. 只新建一个独立上下文的 researcher。按实际接口二选一设置 fork_context: false 或 fork_turns: "none"，不传不支持字段，省略 model 和 reasoning_effort。不得恢复旧线程，不派其他角色。
3. 请 researcher 只读当前生效的全局规则和项目指引，不递归派单。用不超过 6 行说明纯问答是否派单、S 级和明确单代理要求如何处理、M 级何时由主代理直接处理及何时派单、L 级谁独立回归、等待在途结果时能否验收、谁负责终审。附必要的文件名和行号，不复制规则正文。
4. 主代理核对回答、独立上下文及实际派单参数，结束后关闭该子代理。分别报告角色可发现性、researcher 实际执行结果、规则理解和未验证项。未运行的 implementer、tester 不宣称执行成功。
5. 仅引用已有可见证据说明 Hook 信任、事件触发和模型路由，无法确认时标为未验证。不得故意尝试 resume_agent 或显式指定模型来测试拦截。只凭回答、磁盘状态或界面标签无法确认路由，必要时提醒用户核对实际请求和用量。
```
