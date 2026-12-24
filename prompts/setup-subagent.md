# 自动拉取配置包并配置子代理提示词（团队通用）

无需安装全局 Skill，也无需配置 SSH 密钥或手动执行 `git clone`、`npm link`。任何成员只要具备本机 Node.js 18+、Git，且能访问 GitHub 仓库 `https://github.com/qq540491950/codex-kit.git`，就可以直接复制下方提示词发给任意能执行终端命令的 Agent（如 Codex、Claude Code、Cursor）。

## 使用方式

1. 打开目标项目的 Agent 会话（或在任意会话中直接填好目标项目路径）。
2. 复制下方整段提示词，按需修改前两行的 `目标项目` 与 `执行动作`（留空则默认给当前工作目录执行 `install --with-hooks`）。
3. 发送给 Agent，等待它自动拉取或更新 `~/.codex/codex-kit-repo`、预览并执行配置脚本，最后输出完整的状态与 Git 洁净度验证结果。
4. 首次安装或更新规则后，在目标项目重新打开或新开 Codex 会话，使 `AGENTS.override.md` 与 `implementer` 角色生效。

> 固定使用本机 `~/.codex/codex-kit-repo`（可通过环境变量 `CODEX_SUBAGENT_KIT_DIR` 覆盖）保存自动拉取的配置包副本，既能让 `--with-hooks` 生成的本地 Hook 长期指向稳定路径，也避免与配置包维护者自己的开发工作目录互相干扰。

## 可复制提示词

```text
目标项目：<留空则默认当前工作目录，或填目标项目绝对路径>
执行动作：<默认 install --with-hooks，可按需改为 install --with-local --with-hooks / sync / sync --all / status / status --all / list / uninstall>

请按以下步骤自动拉取或更新 codex-kit 配置包，并为目标项目完成配置与验证（始终调用脚本执行，不要手工拼接托管文件）。

1. 确定目标目录
   - 若“目标项目”留空（或仍为占位说明），默认使用当前工作目录；若填写了具体路径，使用填写的路径。
   - 若“执行动作”为 sync --all、status --all 或 list，则按对应全局命令执行，不额外传入目标目录。
   - 禁止把 codex-kit 配置包仓库本身（目录内同时存在 scripts/codex-kit.mjs 与 templates/.codex/agents/implementer.toml）当作安装目标。遇到时停止并询问真正要配置的项目路径。

2. 自动拉取或更新配置包（无需 npm link，无需配置 SSH）
   - 优先使用环境变量 CODEX_SUBAGENT_KIT_DIR；未设置时统一使用当前用户目录下的 .codex/codex-kit-repo（Windows 为 %USERPROFILE%\.codex\codex-kit-repo，macOS/Linux 为 ~/.codex/codex-kit-repo）。
   - 远程仓库地址为 https://github.com/qq540491950/codex-kit.git。
   - 若该目录不存在，创建父目录并执行 git clone https://github.com/qq540491950/codex-kit.git "<kitDir>"。
   - 若该目录已存在，先检查 git -C "<kitDir>" status --porcelain。工作区干净时执行 git -C "<kitDir>" pull --ff-only 更新到最新提交；若有未提交修改，跳过 pull 并在结果中提醒，严禁执行 git reset --hard 或丢弃本地改动。
   - 若网络或拉取失败但本地已有可用的 scripts/codex-kit.mjs，明确报告更新失败原因后可继续使用现有本地版本；若本地不存在脚本，直接停止并报告网络或拉取错误。

3. 预览并执行脚本
   - 统一通过 node "<kitDir>/scripts/codex-kit.mjs" 调用命令。
   - 对 install、sync、uninstall 先用相同参数追加 --dry-run 预览。预览无错误时直接执行正式命令，无需中途停顿确认。
   - 严禁自动追加 --force。遇到非托管同名文件冲突、目标文件已被 Git 跟踪或卸载时存在已修改的 AGENTS.local.md 导致中止时，立即停止，报告具体冲突文件与追加 --force 的影响，等待人工确认。
   - 不修改目标项目原 AGENTS.md、.gitignore、~/.codex/config.toml 或任何全局模型与供应商设置，不执行 git add、git commit 或 git push。

4. 自动完成验证
   - 安装或同步后运行 node "<kitDir>/scripts/codex-kit.mjs" status "<目标目录>"（批量同步后运行 status --all），核对安装状态是否为“已安装（完整）”，确认 AGENTS.override.md 与 .codex/agents/implementer.toml 均为已托管且最新，核对原 AGENTS.md（如存在）已同步，并记录 .git/info/exclude、Hook 状态及是否存在已跟踪文件告警。
   - 检查 AGENTS.override.md 体积是否超过 32768 bytes，超限时提醒在 ~/.codex/config.toml 中调大 project_doc_max_bytes。
   - 校验 AGENTS.override.md 非空且保留了原 AGENTS.md 内容（如有），校验 .codex/agents/implementer.toml 包含 name = "implementer" 与 developer_instructions 且未硬编码 model。
   - 若目标位于 Git 仓库中，运行 git status --porcelain，确认受托管文件未出现在未跟踪或已修改列表中，且原 AGENTS.md 与 .gitignore 保持零改动。
   - 卸载操作后通过 status 与 git status --porcelain 确认受托管文件、Hook 标记块和 exclude 块已无痕清理。

5. 汇报结果
   - 仅汇报实际观察到的仓库同步状态（当前 commit 或跳过原因）、执行命令、验证结果、文件体积、Git 洁净度及任何警告项。
   - 明确提示首次安装或更新后需在目标项目中重新打开或新开会话，使 AGENTS.override.md 与 implementer 角色在 Codex 运行时生效。
```
