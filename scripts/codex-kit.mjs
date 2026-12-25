#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fs.realpathSync(fileURLToPath(import.meta.url));
const __dirname = path.dirname(__filename);
const KIT_ROOT = path.resolve(__dirname, '..');
const TEMPLATE_AGENTS_PATH = path.join(KIT_ROOT, 'templates', 'AGENTS.md');
const TEMPLATE_ROLES_DIR = path.join(KIT_ROOT, 'templates', '.codex', 'agents');

const KIT_VERSION = '2';
const DEFAULT_ROLES = ['researcher', 'implementer', 'tester'];
const MANAGED_TAG = 'codex-subagent-kit:managed';
const MANAGED_LOCAL_TAG = 'codex-subagent-kit:managed-local';
const DEFAULT_MAX_BYTES = 32768;
const HOOK_NAMES = ['post-merge', 'post-checkout', 'post-rewrite'];

const MD_HEADER_RE = /^<!--\s*codex-subagent-kit:managed\b([^>]*)-->\r?\n?/;
const LOCAL_HEADER_RE = /^<!--\s*codex-subagent-kit:managed-local\b([^>]*)-->\r?\n?/;
const TOML_HEADER_RE = /^#\s*codex-subagent-kit:managed\b([^\r\n]*)\r?\n?/;
const SHELL_SHEBANG_RE = /^#!\s*\/(?:usr\/bin\/env\s+(?:-S\s+)?|bin\/|usr\/bin\/)(?:sh|bash)\b/;

const USAGE = `Codex 主代理与子代理配置包管理工具（Node.js 零依赖）

用法:
  codex-kit <command> <target-dir> [options]
  codex-kit <command> --target <target-dir> [options]
  codex-kit <sync|status> --all [options]
  codex-kit list [--prune] [--dry-run]
  codex-kit agents <install|sync|status|uninstall> [options]
  （未执行 npm link 时也可直接运行: node scripts/codex-kit.mjs ...）

命令:
  install    将协作规则带入目标项目，并默认将 3 个角色（researcher/implementer/tester）装到全局 ~/.codex/agents/
  sync       重新合成同步单个目标项目，或加 --all 一键同步所有已记录项目（并同步托管角色）
  status     只读检查单个项目或全部已记录项目的规则与角色状态
  list       列出全局角色状态与本机已记录的所有托管项目（加 --prune 清理失效条目）
  uninstall  无痕卸载目标项目的托管规则、项目级托管角色、本地 Hook 与 .git/info/exclude 块（不删除全局角色）
  agents     单独管理用户全局角色目录（~/.codex/agents/）的 install / sync / status / uninstall

选项:
  -t, --target <dir>              目标项目目录（也可直接作为位置参数传入）
  -a, --all                       [sync/status] 对本机清单中的所有已安装项目批量执行
  --agents-scope <global|project> [install/sync] 角色安装作用域，默认 global（~/.codex/agents/）；project 为写入目标项目 .codex/agents/
  --roles <list>                  指定要安装的角色子集，逗号分隔（默认: researcher,implementer,tester）
  --prune                         [list] 清理清单中目录已不存在或已卸载的失效记录
  --with-local                    [install] 额外生成可单项目微调的 AGENTS.local.md，并以它作为规则源合成 AGENTS.override.md
  --with-hooks                    [install/sync] 挂载本地 Git Hook（post-merge / post-checkout / post-rewrite），拉取或切分支后自动 sync
  --update-local                  [sync] 在 local 模式下，用当前配置包模板覆盖刷新 AGENTS.local.md（会覆盖本地微调）
  --keep-local                    [uninstall] 卸载时保留 AGENTS.local.md（及其 exclude 条目）
  --no-exclude                    跳过写入 .git/info/exclude
  --quiet-if-unchanged            [sync] 无任何变更时静默退出（供 Git Hook 内部调用）
  --dry-run                       仅预览将执行的操作，不写入或删除任何文件
  --force                         允许覆盖非托管冲突文件（覆盖前自动备份）、强制写入/删除已被 Git 跟踪的文件，或删除已修改的 AGENTS.local.md
  -h, --help                      显示此帮助信息

环境变量:
  CODEX_HOME                      自定义 Codex 全局目录（默认: ~/.codex，全局角色在 $CODEX_HOME/agents/）
  CODEX_KIT_REGISTRY              自定义本机项目清单文件路径（默认: $CODEX_HOME/codex-kit-projects.json）

示例:
  codex-kit install . --with-hooks
  codex-kit install . --agents-scope project --with-hooks
  codex-kit agents status
  codex-kit agents install
  codex-kit agents uninstall
  codex-kit list
  codex-kit status --all
  codex-kit sync --all
  codex-kit uninstall .
`;

function normalizeText(raw) {
  return raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

function sha256(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

function shortSha(hash) {
  return !hash || hash === 'none' ? 'none' : hash.slice(0, 12);
}

function readNormalizedFile(filePath) {
  if (!fs.existsSync(filePath)) return null;
  return normalizeText(fs.readFileSync(filePath, 'utf8'));
}

function writeUtf8NoBom(filePath, content, mode = null) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, { encoding: 'utf8' });
  if (mode !== null && process.platform !== 'win32') {
    fs.chmodSync(filePath, mode);
  }
}

function toPosixPath(p) {
  return p.replace(/\\/g, '/');
}

function shSingleQuote(value) {
  return `'${value.replace(/'/g, "'\\''")}'`;
}

function parseMetaAttrs(attrText) {
  const attrs = {};
  const re = /([a-zA-Z0-9_-]+)=([^\s]+)/g;
  let match;
  while ((match = re.exec(attrText)) !== null) {
    attrs[match[1]] = match[2];
  }
  return attrs;
}

function parseManagedOverride(content) {
  if (content === null) return { exists: false, managed: false, meta: null };
  const match = content.match(MD_HEADER_RE);
  if (!match) return { exists: true, managed: false, meta: null };
  return { exists: true, managed: true, meta: parseMetaAttrs(match[1]) };
}

function parseManagedLocal(content) {
  if (content === null) return { exists: false, managed: false, meta: null, body: '' };
  const match = content.match(LOCAL_HEADER_RE);
  if (!match) {
    return { exists: true, managed: false, meta: null, body: content.trim() };
  }
  const body = content.slice(match[0].length).trim();
  return { exists: true, managed: true, meta: parseMetaAttrs(match[1]), body };
}

function parseManagedToml(content) {
  if (content === null) return { exists: false, managed: false, meta: null };
  const match = content.match(TOML_HEADER_RE);
  if (!match) return { exists: true, managed: false, meta: null };
  return { exists: true, managed: true, meta: parseMetaAttrs(match[1]) };
}

function timestampForBackup() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return [
    now.getFullYear(),
    pad(now.getMonth() + 1),
    pad(now.getDate()),
    '-',
    pad(now.getHours()),
    pad(now.getMinutes()),
    pad(now.getSeconds()),
  ].join('');
}

function backupFile(filePath, dryRun) {
  const backupPath = `${filePath}.bak.${timestampForBackup()}`;
  if (!dryRun) {
    fs.copyFileSync(filePath, backupPath);
  }
  return backupPath;
}

function canonicalPath(p) {
  const resolved = fs.existsSync(p) ? fs.realpathSync(p) : path.resolve(p);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function isSameOrInside(candidate, root) {
  const rel = path.relative(canonicalPath(root), canonicalPath(candidate));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function getCodexHome() {
  if (process.env.CODEX_HOME && process.env.CODEX_HOME.trim()) {
    return path.resolve(process.env.CODEX_HOME.trim());
  }
  return path.join(os.homedir(), '.codex');
}

function getGlobalAgentsDir() {
  return path.join(getCodexHome(), 'agents');
}

function getRegistryPath() {
  if (process.env.CODEX_KIT_REGISTRY && process.env.CODEX_KIT_REGISTRY.trim()) {
    return path.resolve(process.env.CODEX_KIT_REGISTRY.trim());
  }
  return path.join(getCodexHome(), 'codex-kit-projects.json');
}

function normalizeRegistryKey(p) {
  const resolved = fs.existsSync(p) ? fs.realpathSync(p) : path.resolve(p);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function loadRegistry() {
  const registryPath = getRegistryPath();
  if (!fs.existsSync(registryPath)) {
    return { registryPath, data: { version: 2, projects: [] } };
  }
  const raw = readNormalizedFile(registryPath);
  if (!raw || !raw.trim()) {
    return { registryPath, data: { version: 2, projects: [] } };
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(`项目清单文件 JSON 格式无效 (${registryPath}): ${err.message}`);
  }
  const list = Array.isArray(parsed?.projects) ? parsed.projects : [];
  const projects = list
    .filter((item) => item && typeof item.path === 'string' && item.path.trim().length > 0)
    .map((item) => ({
      path: item.path,
      agentsScope:
        item.agentsScope === 'global' || item.agentsScope === 'project'
          ? item.agentsScope
          : null,
      addedAt: typeof item.addedAt === 'string' ? item.addedAt : null,
      lastSyncedAt: typeof item.lastSyncedAt === 'string' ? item.lastSyncedAt : null,
    }));
  return { registryPath, data: { version: 2, projects } };
}

function saveRegistry(registryPath, data) {
  writeUtf8NoBom(
    registryPath,
    `${JSON.stringify({ version: 2, projects: data.projects }, null, 2)}\n`,
  );
}

function registerProject(targetDir, agentsScope, dryRun) {
  const { registryPath, data } = loadRegistry();
  const displayPath = fs.existsSync(targetDir) ? fs.realpathSync(targetDir) : path.resolve(targetDir);
  const key = normalizeRegistryKey(displayPath);
  const now = new Date().toISOString();

  const existing = data.projects.find((item) => normalizeRegistryKey(item.path) === key);
  if (existing) {
    existing.path = displayPath;
    existing.agentsScope = agentsScope;
    existing.lastSyncedAt = now;
    if (!existing.addedAt) existing.addedAt = now;
    if (!dryRun) {
      saveRegistry(registryPath, data);
    }
    return { status: 'updated', registryPath };
  }

  data.projects.push({
    path: displayPath,
    agentsScope,
    addedAt: now,
    lastSyncedAt: now,
  });
  if (!dryRun) {
    saveRegistry(registryPath, data);
  }
  return { status: 'added', registryPath };
}

function unregisterProject(targetDir, dryRun) {
  const { registryPath, data } = loadRegistry();
  const key = normalizeRegistryKey(targetDir);
  const before = data.projects.length;
  data.projects = data.projects.filter((item) => normalizeRegistryKey(item.path) !== key);
  const removed = data.projects.length !== before;
  if (removed && !dryRun) {
    saveRegistry(registryPath, data);
  }
  return { removed, registryPath };
}

function runGit(cwd, args) {
  const res = spawnSync('git', ['-C', cwd, ...args], {
    encoding: 'utf8',
    windowsHide: true,
  });
  if (res.error) {
    return { ok: false, stdout: '', stderr: res.error.message, status: -1 };
  }
  return {
    ok: res.status === 0,
    stdout: (res.stdout || '').trim(),
    stderr: (res.stderr || '').trim(),
    status: res.status,
  };
}

function inspectGitContext(targetDir) {
  const topRes = runGit(targetDir, ['rev-parse', '--show-toplevel']);
  if (!topRes.ok || !topRes.stdout) {
    return {
      isGitRepo: false,
      repoRoot: null,
      excludePath: null,
      hooksDir: null,
      hooksPathConfig: null,
      isWorktree: false,
      subDirPosix: '',
    };
  }

  const repoRoot = path.resolve(topRes.stdout);
  const excludeRes = runGit(targetDir, ['rev-parse', '--git-path', 'info/exclude']);
  const excludePath =
    excludeRes.ok && excludeRes.stdout
      ? path.resolve(targetDir, excludeRes.stdout)
      : path.join(repoRoot, '.git', 'info', 'exclude');

  const gitDirRes = runGit(targetDir, ['rev-parse', '--git-dir']);
  const commonDirRes = runGit(targetDir, ['rev-parse', '--git-common-dir']);
  const gitDir =
    gitDirRes.ok && gitDirRes.stdout
      ? path.resolve(targetDir, gitDirRes.stdout)
      : path.join(repoRoot, '.git');
  const commonDir =
    commonDirRes.ok && commonDirRes.stdout
      ? path.resolve(targetDir, commonDirRes.stdout)
      : gitDir;
  const isWorktree = canonicalPath(gitDir) !== canonicalPath(commonDir);

  const hooksPathCfgRes = runGit(targetDir, ['config', '--get', 'core.hooksPath']);
  const hooksPathConfig =
    hooksPathCfgRes.ok && hooksPathCfgRes.stdout ? hooksPathCfgRes.stdout : null;

  const hooksDirRes = runGit(targetDir, ['rev-parse', '--git-path', 'hooks']);
  const hooksDir = hooksPathConfig
    ? null
    : hooksDirRes.ok && hooksDirRes.stdout
      ? path.resolve(targetDir, hooksDirRes.stdout)
      : path.join(commonDir, 'hooks');

  const rel = path.relative(
    fs.existsSync(repoRoot) ? fs.realpathSync(repoRoot) : repoRoot,
    fs.existsSync(targetDir) ? fs.realpathSync(targetDir) : path.resolve(targetDir),
  );
  const subDirPosix = rel && rel !== '.' ? rel.split(path.sep).join('/') : '';

  return {
    isGitRepo: true,
    repoRoot,
    excludePath,
    hooksDir,
    hooksPathConfig,
    isWorktree,
    subDirPosix,
  };
}

function toGitExcludeEntry(subDirPosix, relPosix) {
  const cleanRel = relPosix.replace(/^\/+/, '');
  return subDirPosix ? `/${subDirPosix}/${cleanRel}` : `/${cleanRel}`;
}

function getExcludeMarkers(subDirPosix) {
  const suffix = subDirPosix ? ` (${subDirPosix})` : '';
  return {
    start: `# >>> codex-subagent-kit${suffix} >>>`,
    end: `# <<< codex-subagent-kit${suffix} <<<`,
  };
}

function getHookMarkers(gitCtx) {
  const parts = [];
  if (gitCtx.isWorktree && gitCtx.repoRoot) {
    parts.push(`worktree:${path.basename(gitCtx.repoRoot)}`);
  }
  if (gitCtx.subDirPosix) {
    parts.push(gitCtx.subDirPosix);
  }
  const suffix = parts.length > 0 ? ` (${parts.join('/')})` : '';
  return {
    start: `# >>> codex-subagent-kit${suffix} >>>`,
    end: `# <<< codex-subagent-kit${suffix} <<<`,
  };
}

function parseMarkedBlock(content, markers) {
  if (content === null) {
    return { found: false, lines: [], blockText: '' };
  }
  const allLines = content.split('\n');
  const startIdx = allLines.indexOf(markers.start);
  const endIdx = startIdx >= 0 ? allLines.indexOf(markers.end, startIdx + 1) : -1;
  if (startIdx < 0 || endIdx < 0) {
    return { found: false, lines: [], blockText: '' };
  }
  const innerLines = allLines.slice(startIdx + 1, endIdx);
  return {
    found: true,
    lines: innerLines,
    blockText: allLines.slice(startIdx, endIdx + 1).join('\n'),
  };
}

function parseExcludeBlock(excludeContent, subDirPosix) {
  const block = parseMarkedBlock(excludeContent, getExcludeMarkers(subDirPosix));
  return {
    found: block.found,
    entries: block.lines.map((line) => line.trim()).filter(Boolean),
  };
}

function updateGitExclude(gitCtx, entries, dryRun) {
  if (!gitCtx.isGitRepo || !gitCtx.excludePath) {
    return { changed: false, skipped: true, reason: '目标目录不是 Git 仓库' };
  }
  const existing = readNormalizedFile(gitCtx.excludePath);
  const originalContent = existing ?? '';
  const { start, end } = getExcludeMarkers(gitCtx.subDirPosix);
  const lines = originalContent.length > 0 ? originalContent.split('\n') : [];

  const startIdx = lines.indexOf(start);
  const endIdx = startIdx >= 0 ? lines.indexOf(end, startIdx + 1) : -1;

  const uniqueEntries = [...new Set(entries)];
  let nextLines;

  if (uniqueEntries.length === 0) {
    if (startIdx < 0 || endIdx < 0) {
      return { changed: false, skipped: false };
    }
    nextLines = [...lines.slice(0, startIdx), ...lines.slice(endIdx + 1)];
  } else {
    const block = [start, ...uniqueEntries, end];
    if (startIdx >= 0 && endIdx >= 0) {
      nextLines = [...lines.slice(0, startIdx), ...block, ...lines.slice(endIdx + 1)];
    } else {
      const trimmed = [...lines];
      while (trimmed.length > 0 && trimmed[trimmed.length - 1] === '') {
        trimmed.pop();
      }
      if (trimmed.length > 0) {
        trimmed.push('');
      }
      nextLines = [...trimmed, ...block];
    }
  }

  while (nextLines.length > 0 && nextLines[nextLines.length - 1] === '') {
    nextLines.pop();
  }
  const nextContent = nextLines.length > 0 ? `${nextLines.join('\n')}\n` : '';
  const changed = nextContent !== originalContent;

  if (changed && !dryRun) {
    writeUtf8NoBom(gitCtx.excludePath, nextContent);
  }
  return { changed, skipped: false, path: gitCtx.excludePath };
}

function isCompatibleShellHook(content) {
  const firstLine = content.split('\n')[0] || '';
  if (!firstLine.startsWith('#!')) {
    return true;
  }
  return SHELL_SHEBANG_RE.test(firstLine);
}

function buildHookBlockLines(hookName, targetDir, gitCtx) {
  const { start, end } = getHookMarkers(gitCtx);
  const scriptPosix = toPosixPath(__filename);
  const targetPosix = toPosixPath(targetDir);
  const nodePosix = toPosixPath(process.execPath);

  const coreLines = [
    `codex_kit_script=${shSingleQuote(scriptPosix)}`,
    `codex_kit_target=${shSingleQuote(targetPosix)}`,
    'if [ -f "$codex_kit_script" ] && [ -f "$codex_kit_target/AGENTS.override.md" ]; then',
    '  codex_kit_node="$(command -v node 2>/dev/null || true)"',
    `  if [ -z "$codex_kit_node" ] && [ -x ${shSingleQuote(nodePosix)} ]; then`,
    `    codex_kit_node=${shSingleQuote(nodePosix)}`,
    '  fi',
    '  if [ -n "$codex_kit_node" ]; then',
    '    "$codex_kit_node" "$codex_kit_script" sync "$codex_kit_target" --quiet-if-unchanged || true',
    '  fi',
    'fi',
  ];

  if (hookName === 'post-checkout') {
    const indented = coreLines.map((l) => `  ${l}`);
    return [start, 'if [ "${3:-1}" = "1" ]; then', ...indented, 'fi', end];
  }
  return [start, ...coreLines, end];
}

function installOrUpdateHooks(gitCtx, targetDir, dryRun) {
  if (!gitCtx.isGitRepo) {
    return {
      skipped: true,
      reason: '目标目录不是 Git 仓库，已跳过挂载本地 Git Hook',
      results: [],
    };
  }
  if (gitCtx.hooksPathConfig) {
    return {
      skipped: true,
      reason: `检测到自定义 core.hooksPath=${gitCtx.hooksPathConfig}（可能由 Husky / lefthook 或团队仓库托管），为避免污染仓库 Hook 已跳过挂载`,
      results: [],
    };
  }

  const markers = getHookMarkers(gitCtx);
  const results = [];

  for (const hookName of HOOK_NAMES) {
    const hookPath = path.join(gitCtx.hooksDir, hookName);
    const existing = readNormalizedFile(hookPath);
    const blockLines = buildHookBlockLines(hookName, targetDir, gitCtx);

    if (existing === null) {
      const nextContent = `#!/bin/sh\n\n${blockLines.join('\n')}\n`;
      if (!dryRun) {
        writeUtf8NoBom(hookPath, nextContent, 0o755);
      }
      results.push({ hookName, status: 'created', path: hookPath });
      continue;
    }

    if (!isCompatibleShellHook(existing)) {
      results.push({
        hookName,
        status: 'skipped_incompatible',
        path: hookPath,
        reason: `现有 ${hookName} 非 sh/bash 脚本，已跳过以免破坏原有逻辑`,
      });
      continue;
    }

    const lines = existing.length > 0 ? existing.split('\n') : [];
    const startIdx = lines.indexOf(markers.start);
    const endIdx = startIdx >= 0 ? lines.indexOf(markers.end, startIdx + 1) : -1;

    let nextLines;
    if (startIdx >= 0 && endIdx >= 0) {
      nextLines = [...lines.slice(0, startIdx), ...blockLines, ...lines.slice(endIdx + 1)];
    } else {
      const trimmed = [...lines];
      while (trimmed.length > 0 && trimmed[trimmed.length - 1] === '') {
        trimmed.pop();
      }
      if (trimmed.length === 0) {
        nextLines = ['#!/bin/sh', '', ...blockLines];
      } else {
        nextLines = [...trimmed, '', ...blockLines];
      }
    }

    while (nextLines.length > 0 && nextLines[nextLines.length - 1] === '') {
      nextLines.pop();
    }
    const nextContent = `${nextLines.join('\n')}\n`;
    const changed = nextContent !== existing;

    if (changed) {
      if (!dryRun) {
        writeUtf8NoBom(hookPath, nextContent, 0o755);
      }
      results.push({ hookName, status: 'updated', path: hookPath });
    } else {
      results.push({ hookName, status: 'unchanged', path: hookPath });
    }
  }

  return { skipped: false, results };
}

function removeHooks(gitCtx, dryRun) {
  if (!gitCtx.isGitRepo || gitCtx.hooksPathConfig || !gitCtx.hooksDir) {
    return [];
  }
  const markers = getHookMarkers(gitCtx);
  const results = [];

  for (const hookName of HOOK_NAMES) {
    const hookPath = path.join(gitCtx.hooksDir, hookName);
    const existing = readNormalizedFile(hookPath);
    if (existing === null) continue;

    const lines = existing.split('\n');
    const startIdx = lines.indexOf(markers.start);
    const endIdx = startIdx >= 0 ? lines.indexOf(markers.end, startIdx + 1) : -1;
    if (startIdx < 0 || endIdx < 0) continue;

    const remaining = [...lines.slice(0, startIdx), ...lines.slice(endIdx + 1)];
    const meaningful = remaining.map((l) => l.trim()).filter(Boolean);
    const onlyShebang =
      meaningful.length === 0 ||
      (meaningful.length === 1 && meaningful[0].startsWith('#!'));

    if (onlyShebang) {
      if (!dryRun) {
        fs.unlinkSync(hookPath);
      }
      results.push({ hookName, status: 'deleted', path: hookPath });
    } else {
      while (remaining.length > 0 && remaining[remaining.length - 1] === '') {
        remaining.pop();
      }
      const nextContent = `${remaining.join('\n')}\n`;
      if (!dryRun) {
        writeUtf8NoBom(hookPath, nextContent, 0o755);
      }
      results.push({ hookName, status: 'cleaned', path: hookPath });
    }
  }

  return results;
}

function inspectHooksStatus(gitCtx, targetDir) {
  if (!gitCtx.isGitRepo) {
    return { supported: false, reason: '非 Git 仓库' };
  }
  if (gitCtx.hooksPathConfig) {
    return {
      supported: false,
      customHooksPath: gitCtx.hooksPathConfig,
      reason: `自定义 core.hooksPath=${gitCtx.hooksPathConfig}`,
    };
  }
  const markers = getHookMarkers(gitCtx);
  const installed = [];
  const outdated = [];
  const missing = [];

  for (const hookName of HOOK_NAMES) {
    const hookPath = path.join(gitCtx.hooksDir, hookName);
    const existing = readNormalizedFile(hookPath);
    const parsed = parseMarkedBlock(existing, markers);
    if (!parsed.found) {
      missing.push(hookName);
    } else {
      installed.push(hookName);
      const expectedBlock = buildHookBlockLines(hookName, targetDir, gitCtx).join('\n');
      if (parsed.blockText !== expectedBlock) {
        outdated.push(hookName);
      }
    }
  }

  return {
    supported: true,
    hooksDir: gitCtx.hooksDir,
    installed,
    outdated,
    missing,
  };
}

function checkTrackedFiles(gitCtx, targetDir, relPaths) {
  if (!gitCtx.isGitRepo) return [];
  const tracked = [];
  for (const rel of relPaths) {
    const res = runGit(targetDir, ['ls-files', '--error-unmatch', '--', rel]);
    if (res.ok) tracked.push(rel);
  }
  return tracked;
}

function buildLocalFile(templateAgentsText) {
  const body = templateAgentsText.trim();
  const templateHash = sha256(body);
  return [
    `<!-- ${MANAGED_LOCAL_TAG} version=${KIT_VERSION} template_sha256=${templateHash} -->`,
    '',
    body,
    '',
  ].join('\n');
}

function buildOverrideFile({
  mode,
  agentsScope,
  roles,
  baseContent,
  ruleContent,
  ruleSourceLabel,
  templateAgentsHash,
}) {
  const trimmedBase = baseContent ? baseContent.trim() : '';
  const trimmedRule = ruleContent.trim();
  const hasBase = trimmedBase.length > 0;
  const baseHash = hasBase ? sha256(trimmedBase) : 'none';
  const ruleHash = sha256(trimmedRule);

  const metaParts = [
    `version=${KIT_VERSION}`,
    `mode=${mode}`,
    `agents_scope=${agentsScope}`,
    `roles=${roles.join(',')}`,
    `base_sha256=${baseHash}`,
    `rule_sha256=${ruleHash}`,
  ];
  if (templateAgentsHash) {
    metaParts.push(`template_sha256=${templateAgentsHash}`);
  }

  const sections = [`<!-- ${MANAGED_TAG} ${metaParts.join(' ')} -->`];

  if (hasBase) {
    sections.push(
      [
        '<!-- codex-subagent-kit:begin-base source="AGENTS.md" -->',
        trimmedBase,
        '<!-- codex-subagent-kit:end-base -->',
      ].join('\n'),
    );
    sections.push('---');
  }

  sections.push(
    [
      `<!-- codex-subagent-kit:begin-kit source="${ruleSourceLabel}" -->`,
      trimmedRule,
      '<!-- codex-subagent-kit:end-kit -->',
    ].join('\n'),
  );

  return `${sections.join('\n\n')}\n`;
}

function buildRoleFile(roleName, templateTomlText) {
  const body = templateTomlText.trim();
  const templateHash = sha256(body);
  return `# ${MANAGED_TAG} version=${KIT_VERSION} role=${roleName} template_sha256=${templateHash}\n\n${body}\n`;
}

function loadTemplates() {
  const agents = readNormalizedFile(TEMPLATE_AGENTS_PATH);
  if (agents === null) {
    throw new Error(`找不到模板文件: ${TEMPLATE_AGENTS_PATH}`);
  }
  const roles = {};
  for (const roleName of DEFAULT_ROLES) {
    const rolePath = path.join(TEMPLATE_ROLES_DIR, `${roleName}.toml`);
    const content = readNormalizedFile(rolePath);
    if (content === null) {
      throw new Error(`找不到角色模板文件: ${rolePath}`);
    }
    roles[roleName] = content;
  }
  return { agents, roles };
}

function parseRolesList(rawRoles) {
  if (!rawRoles) return [...DEFAULT_ROLES];
  const parts = String(rawRoles)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length === 0) {
    throw new Error('--roles 不能为空，可选值: ' + DEFAULT_ROLES.join(', '));
  }
  const unknown = parts.filter((r) => !DEFAULT_ROLES.includes(r));
  if (unknown.length > 0) {
    throw new Error(
      `未知角色: ${unknown.join(', ')}。支持的角色: ${DEFAULT_ROLES.join(', ')}`,
    );
  }
  const selectedSet = new Set(parts);
  return DEFAULT_ROLES.filter((r) => selectedSet.has(r));
}

function parseMetaRoles(meta) {
  if (!meta?.roles) return [...DEFAULT_ROLES];
  try {
    return parseRolesList(meta.roles);
  } catch {
    return [...DEFAULT_ROLES];
  }
}

function getTargetPaths(targetDir) {
  return {
    baseAgents: path.join(targetDir, 'AGENTS.md'),
    overrideAgents: path.join(targetDir, 'AGENTS.override.md'),
    localAgents: path.join(targetDir, 'AGENTS.local.md'),
    agentsDir: path.join(targetDir, '.codex', 'agents'),
    codexDir: path.join(targetDir, '.codex'),
  };
}

function scanManagedRoleFiles(dirPath) {
  if (!fs.existsSync(dirPath) || !fs.statSync(dirPath).isDirectory()) {
    return { managed: [], unmanaged: [] };
  }
  const managed = [];
  const unmanaged = [];
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.toml')) continue;
    const fullPath = path.join(dirPath, entry.name);
    const raw = readNormalizedFile(fullPath);
    const info = parseManagedToml(raw);
    const roleName = entry.name.slice(0, -'.toml'.length);
    if (info.managed) {
      managed.push({ fileName: entry.name, roleName, fullPath, raw, info });
    } else {
      unmanaged.push({ fileName: entry.name, roleName, fullPath, raw, info });
    }
  }
  return { managed, unmanaged };
}

function inspectRolesInDir(dirPath, expectedRoles, templates) {
  const details = [];
  let allManaged = true;
  let anyManaged = false;
  let anyExists = false;
  let needsSync = false;

  for (const roleName of expectedRoles) {
    const fileName = `${roleName}.toml`;
    const fullPath = path.join(dirPath, fileName);
    const raw = readNormalizedFile(fullPath);
    const info = parseManagedToml(raw);
    const expectedHash = sha256(templates.roles[roleName].trim());

    if (info.exists) anyExists = true;
    if (info.managed) {
      anyManaged = true;
      const upToDate = info.meta?.template_sha256 === expectedHash;
      if (!upToDate) needsSync = true;
      details.push({
        roleName,
        fileName,
        fullPath,
        state: upToDate ? 'up_to_date' : 'outdated',
        managed: true,
        exists: true,
        currentHash: info.meta?.template_sha256 || null,
        expectedHash,
      });
    } else {
      allManaged = false;
      needsSync = true;
      details.push({
        roleName,
        fileName,
        fullPath,
        state: info.exists ? 'unmanaged' : 'missing',
        managed: false,
        exists: info.exists,
        currentHash: null,
        expectedHash,
      });
    }
  }

  const scan = scanManagedRoleFiles(dirPath);
  const extraManaged = scan.managed.filter((item) => !expectedRoles.includes(item.roleName));
  const extraUnmanaged = scan.unmanaged.filter((item) => !expectedRoles.includes(item.roleName));

  return {
    dirPath,
    details,
    allManaged,
    anyManaged,
    anyExists,
    needsSync,
    extraManaged,
    extraUnmanaged,
  };
}

function syncRolesToDir({
  dirPath,
  displayPrefix,
  roles,
  templates,
  flags,
  pruneExtraManaged = false,
}) {
  const prefix = flags.dryRun ? '[预览] ' : '';
  const actions = [];
  const warnings = [];
  let hasMaterialChange = false;

  const conflicts = [];
  for (const roleName of roles) {
    const filePath = path.join(dirPath, `${roleName}.toml`);
    const info = parseManagedToml(readNormalizedFile(filePath));
    if (info.exists && !info.managed) {
      conflicts.push(`${displayPrefix}${roleName}.toml`);
    }
  }
  if (conflicts.length > 0 && !flags.force) {
    throw new Error(
      `检测到以下角色文件非本脚本托管，为避免误覆盖已中止: ${conflicts.join(', ')}\n` +
        '如确认覆盖，请追加 --force（脚本会先生成 .bak.<时间戳> 备份）。',
    );
  }

  for (const roleName of roles) {
    const fileName = `${roleName}.toml`;
    const filePath = path.join(dirPath, fileName);
    const raw = readNormalizedFile(filePath);
    const info = parseManagedToml(raw);
    const nextContent = buildRoleFile(roleName, templates.roles[roleName]);

    if (info.exists && !info.managed && flags.force) {
      const bak = backupFile(filePath, flags.dryRun);
      actions.push(`${prefix}备份非托管 ${displayPrefix}${fileName} -> ${path.basename(bak)}`);
      hasMaterialChange = true;
    }

    if (raw !== nextContent) {
      if (!flags.dryRun) {
        writeUtf8NoBom(filePath, nextContent);
      }
      actions.push(`${prefix}${info.exists ? '更新' : '写入'} ${displayPrefix}${fileName}`);
      hasMaterialChange = true;
    }
  }

  if (pruneExtraManaged) {
    const scan = scanManagedRoleFiles(dirPath);
    for (const item of scan.managed) {
      if (!roles.includes(item.roleName)) {
        if (!flags.dryRun) {
          fs.unlinkSync(item.fullPath);
        }
        actions.push(`${prefix}清理未选中的受托管角色 ${displayPrefix}${item.fileName}`);
        hasMaterialChange = true;
      }
    }
  }

  return { actions, warnings, hasMaterialChange };
}

function parseArgs(argv) {
  const flags = {
    all: false,
    prune: false,
    withLocal: false,
    withHooks: false,
    updateLocal: false,
    keepLocal: false,
    noExclude: false,
    quietIfUnchanged: false,
    dryRun: false,
    force: false,
    help: false,
    target: null,
    agentsScope: null,
    roles: null,
  };
  const positional = [];

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    switch (arg) {
      case '-h':
      case '--help':
        flags.help = true;
        break;
      case '-t':
      case '--target':
        if (i + 1 >= argv.length) {
          throw new Error(`参数 ${arg} 缺少目录值`);
        }
        flags.target = argv[i + 1];
        i += 1;
        break;
      case '--agents-scope':
        if (i + 1 >= argv.length) {
          throw new Error('参数 --agents-scope 缺少值（可选: global / project）');
        }
        {
          const val = argv[i + 1].trim();
          if (val !== 'global' && val !== 'project') {
            throw new Error(`无效的 --agents-scope 值: ${val}（仅支持 global 或 project）`);
          }
          flags.agentsScope = val;
        }
        i += 1;
        break;
      case '--roles':
        if (i + 1 >= argv.length) {
          throw new Error(`参数 --roles 缺少角色列表（可选: ${DEFAULT_ROLES.join(',')}）`);
        }
        flags.roles = parseRolesList(argv[i + 1]);
        i += 1;
        break;
      case '-a':
      case '--all':
        flags.all = true;
        break;
      case '--prune':
        flags.prune = true;
        break;
      case '--with-local':
        flags.withLocal = true;
        break;
      case '--with-hooks':
        flags.withHooks = true;
        break;
      case '--update-local':
        flags.updateLocal = true;
        break;
      case '--keep-local':
        flags.keepLocal = true;
        break;
      case '--no-exclude':
        flags.noExclude = true;
        break;
      case '--quiet-if-unchanged':
        flags.quietIfUnchanged = true;
        break;
      case '--dry-run':
        flags.dryRun = true;
        break;
      case '--force':
        flags.force = true;
        break;
      default:
        if (arg.startsWith('-')) {
          throw new Error(`未知参数: ${arg}`);
        }
        positional.push(arg);
        break;
    }
  }

  const command = positional[0] || null;
  if (command === 'agents') {
    const subcommand = positional[1] || null;
    if (positional.length > 2) {
      throw new Error(`多余的位置参数: ${positional.slice(2).join(' ')}`);
    }
    return { command, subcommand, target: flags.target, flags };
  }

  const target = flags.target || positional[1] || null;
  if (positional.length > (flags.target ? 1 : 2)) {
    throw new Error(`多余的位置参数: ${positional.slice(flags.target ? 1 : 2).join(' ')}`);
  }

  return { command, subcommand: null, target, flags };
}

function validateTargetDir(rawTarget) {
  if (!rawTarget) {
    throw new Error('缺少目标项目目录，请传入 <target-dir> 或 --target <dir>');
  }
  const targetDir = path.resolve(rawTarget);
  if (!fs.existsSync(targetDir)) {
    throw new Error(`目标目录不存在: ${targetDir}`);
  }
  if (!fs.statSync(targetDir).isDirectory()) {
    throw new Error(`目标路径不是目录: ${targetDir}`);
  }
  if (isSameOrInside(targetDir, KIT_ROOT)) {
    throw new Error(`目标目录不能是当前配置包自身或其子目录: ${targetDir}`);
  }
  return targetDir;
}

function removeDirIfEmpty(dirPath, dryRun) {
  if (!fs.existsSync(dirPath)) return false;
  const entries = fs.readdirSync(dirPath);
  if (entries.length > 0) return false;
  if (!dryRun) {
    fs.rmdirSync(dirPath);
  }
  return true;
}

function printSizeNotice(overrideContent, quiet = false) {
  const bytes = Buffer.byteLength(overrideContent, 'utf8');
  if (bytes > DEFAULT_MAX_BYTES) {
    console.warn(
      `[警告] AGENTS.override.md 大小为 ${bytes} bytes，超过 Codex 默认上限 ${DEFAULT_MAX_BYTES} bytes (32 KiB)。`,
    );
    console.warn(
      '       请在 ~/.codex/config.toml 中调大 project_doc_max_bytes（例如 project_doc_max_bytes = 65536），否则尾部规则可能被截断。',
    );
  } else if (!quiet) {
    console.log(`[体积] AGENTS.override.md: ${bytes} / ${DEFAULT_MAX_BYTES} bytes (正常)`);
  }
}

function cmdAgentsInstall(flags) {
  const templates = loadTemplates();
  const globalDir = getGlobalAgentsDir();
  const roles = flags.roles || [...DEFAULT_ROLES];
  const res = syncRolesToDir({
    dirPath: globalDir,
    displayPrefix: `${globalDir}${path.sep}`,
    roles,
    templates,
    flags,
    pruneExtraManaged: Boolean(flags.roles),
  });

  console.log(`全局角色目录: ${globalDir}`);
  console.log(`目标角色集合: ${roles.join(', ')}`);
  if (res.actions.length === 0) {
    console.log('[完成] 所有全局托管角色均已是最新，无需改动。');
  } else {
    for (const act of res.actions) {
      console.log(`- ${act}`);
    }
  }
  if (!flags.dryRun) {
    console.log('\n[下一步] 请在 Codex Desktop / IDE 中重新打开或新开会话，使全局子代理角色生效。');
  }
}

function cmdAgentsSync(flags) {
  const templates = loadTemplates();
  const globalDir = getGlobalAgentsDir();
  const scan = scanManagedRoleFiles(globalDir);
  if (scan.managed.length === 0) {
    throw new Error(
      `全局角色目录 (${globalDir}) 尚未检测到本脚本托管的角色。请先运行 codex-kit agents install。`,
    );
  }
  const roles = flags.roles || [...DEFAULT_ROLES];
  const res = syncRolesToDir({
    dirPath: globalDir,
    displayPrefix: `${globalDir}${path.sep}`,
    roles,
    templates,
    flags,
    pruneExtraManaged: Boolean(flags.roles),
  });

  console.log(`全局角色目录: ${globalDir}`);
  console.log(`同步角色集合: ${roles.join(', ')}`);
  if (res.actions.length === 0) {
    console.log('[完成] 所有全局托管角色均已是最新，无需改动。');
  } else {
    for (const act of res.actions) {
      console.log(`- ${act}`);
    }
  }
  if (!flags.dryRun && res.hasMaterialChange) {
    console.log('\n[下一步] 请在 Codex Desktop / IDE 中重新打开或新开会话以加载最新角色定义。');
  }
}

function formatRoleStateLine(detail) {
  switch (detail.state) {
    case 'up_to_date':
      return `已托管且最新 (${shortSha(detail.currentHash)})`;
    case 'outdated':
      return `已托管但已过时（当前=${shortSha(detail.currentHash)}，最新=${shortSha(detail.expectedHash)}）`;
    case 'unmanaged':
      return '存在，但非本脚本托管';
    case 'missing':
    default:
      return '不存在';
  }
}

function cmdAgentsStatus() {
  const templates = loadTemplates();
  const globalDir = getGlobalAgentsDir();
  const check = inspectRolesInDir(globalDir, DEFAULT_ROLES, templates);

  console.log(`全局角色目录: ${globalDir}`);
  let stateLabel = '未安装';
  if (check.allManaged && !check.needsSync) {
    stateLabel = '已安装（完整且最新）';
  } else if (check.allManaged) {
    stateLabel = '已安装（需同步）';
  } else if (check.anyManaged) {
    stateLabel = '部分安装（建议运行 codex-kit agents install 修复）';
  } else if (check.anyExists) {
    stateLabel = '未安装（但存在非托管同名角色文件）';
  }
  console.log(`全局角色状态: ${stateLabel}`);
  for (const d of check.details) {
    console.log(`  - ${d.fileName}: ${formatRoleStateLine(d)}`);
  }
  if (check.extraUnmanaged.length > 0) {
    console.log(
      `其他自定义角色（不受本脚本管理）: ${check.extraUnmanaged.map((i) => i.fileName).join(', ')}`,
    );
  }
  return check;
}

function cmdAgentsUninstall(flags) {
  const globalDir = getGlobalAgentsDir();
  const prefix = flags.dryRun ? '[预览] ' : '';
  const actions = [];
  const scan = scanManagedRoleFiles(globalDir);

  for (const item of scan.managed) {
    if (!flags.dryRun) {
      fs.unlinkSync(item.fullPath);
    }
    actions.push(`${prefix}删除受托管全局角色: ${item.fullPath}`);
  }

  if (scan.unmanaged.length > 0) {
    actions.push(
      `[保留] 未触碰用户自定义角色: ${scan.unmanaged.map((i) => i.fileName).join(', ')}`,
    );
  }

  if (actions.length > 0 && scan.unmanaged.length === 0) {
    const emptyAfter = flags.dryRun
      ? fs.existsSync(globalDir) &&
        fs
          .readdirSync(globalDir)
          .every((name) => scan.managed.some((m) => m.fileName === name))
      : removeDirIfEmpty(globalDir, false);
    if (emptyAfter && fs.existsSync(globalDir)) {
      actions.push(`${prefix}清理空目录: ${globalDir}`);
    }
  }

  console.log(`全局角色目录: ${globalDir}`);
  if (actions.length === 0) {
    console.log('[完成] 全局角色目录中没有本脚本托管的残留文件。');
  } else {
    for (const act of actions) {
      console.log(`- ${act}`);
    }
  }
}

function applyWritePlan({ targetDir, mode, agentsScope, roles, templates, flags, isSync }) {
  const paths = getTargetPaths(targetDir);
  const gitCtx = inspectGitContext(targetDir);
  const prefix = flags.dryRun ? '[预览] ' : '';
  const globalAgentsDir = getGlobalAgentsDir();

  const projectManagedRelFiles = ['AGENTS.override.md'];
  if (mode === 'local') {
    projectManagedRelFiles.push('AGENTS.local.md');
  }
  if (agentsScope === 'project') {
    for (const roleName of roles) {
      projectManagedRelFiles.push(`.codex/agents/${roleName}.toml`);
    }
  }

  const legacyProjectScan = scanManagedRoleFiles(paths.agentsDir);
  const legacyToRemove =
    agentsScope === 'global'
      ? legacyProjectScan.managed
      : legacyProjectScan.managed.filter((item) => !roles.includes(item.roleName));

  const trackedCheckPaths = [
    ...projectManagedRelFiles,
    ...legacyToRemove.map((item) => `.codex/agents/${item.fileName}`),
  ];

  const tracked = checkTrackedFiles(gitCtx, targetDir, trackedCheckPaths);
  if (tracked.length > 0 && !flags.force) {
    throw new Error(
      `检测到以下目标文件已被该仓库 Git 跟踪，为避免污染 git diff 已中止: ${tracked.join(', ')}\n` +
        '建议先确认是否应从 Git 跟踪移除并加入 .gitignore；如确定接受改动，请追加 --force。',
    );
  }

  const baseRaw = readNormalizedFile(paths.baseAgents);
  const overrideRaw = readNormalizedFile(paths.overrideAgents);
  const localRaw = readNormalizedFile(paths.localAgents);

  const overrideInfo = parseManagedOverride(overrideRaw);
  const localInfo = parseManagedLocal(localRaw);

  const conflicts = [];
  if (overrideInfo.exists && !overrideInfo.managed) {
    conflicts.push('AGENTS.override.md');
  }
  if (mode === 'local' && !isSync && localInfo.exists && !localInfo.managed) {
    conflicts.push('AGENTS.local.md');
  }
  if (conflicts.length > 0 && !flags.force) {
    throw new Error(
      `检测到以下文件已存在且非本脚本托管，为避免误覆盖已中止: ${conflicts.join(', ')}\n` +
        '如确认覆盖，请追加 --force（脚本会先生成 .bak.<时间戳> 备份）。',
    );
  }

  const actions = [];
  const warnings = [];
  let hasMaterialChange = false;

  if (agentsScope === 'global') {
    if (!flags._skipGlobalAgentsSync) {
      const globalRes = syncRolesToDir({
        dirPath: globalAgentsDir,
        displayPrefix: `${globalAgentsDir}${path.sep}`,
        roles,
        templates,
        flags,
        pruneExtraManaged: Boolean(flags.roles),
      });
      actions.push(...globalRes.actions);
      warnings.push(...globalRes.warnings);
      if (globalRes.hasMaterialChange) hasMaterialChange = true;
    }

    if (legacyToRemove.length > 0) {
      for (const item of legacyToRemove) {
        if (!flags.dryRun) {
          fs.unlinkSync(item.fullPath);
        }
        actions.push(
          `${prefix}迁移清理项目级旧托管角色: .codex/agents/${item.fileName}（已统一由全局 ${globalAgentsDir} 管理）`,
        );
        hasMaterialChange = true;
      }
      if (!flags.dryRun) {
        if (removeDirIfEmpty(paths.agentsDir, false)) {
          actions.push(`${prefix}清理空目录 .codex/agents`);
        }
        if (removeDirIfEmpty(paths.codexDir, false)) {
          actions.push(`${prefix}清理空目录 .codex`);
        }
      } else if (legacyProjectScan.unmanaged.length === 0) {
        actions.push(`${prefix}若 .codex/agents 与 .codex 为空将一并清理`);
      }
    }
    if (legacyProjectScan.unmanaged.length > 0 && !flags.quietIfUnchanged) {
      warnings.push(
        `项目内存在非托管自定义角色（已保留未动，项目级同名角色会覆盖全局角色）: ${legacyProjectScan.unmanaged
          .map((i) => `.codex/agents/${i.fileName}`)
          .join(', ')}`,
      );
    }
  } else {
    const projectRes = syncRolesToDir({
      dirPath: paths.agentsDir,
      displayPrefix: '.codex/agents/',
      roles,
      templates,
      flags,
      pruneExtraManaged: true,
    });
    actions.push(...projectRes.actions);
    warnings.push(...projectRes.warnings);
    if (projectRes.hasMaterialChange) hasMaterialChange = true;
  }

  let effectiveRuleText = templates.agents.trim();
  let ruleSourceLabel = 'templates/AGENTS.md';

  if (mode === 'local') {
    const expectedLocal = buildLocalFile(templates.agents);
    if (!localInfo.exists) {
      if (!flags.dryRun) {
        writeUtf8NoBom(paths.localAgents, expectedLocal);
      }
      actions.push(`${prefix}写入 AGENTS.local.md（来自模板，可在此项目内自由微调）`);
      hasMaterialChange = true;
      effectiveRuleText = templates.agents.trim();
    } else if (isSync && flags.updateLocal) {
      if (!localInfo.managed && !flags.force) {
        throw new Error(
          '目标目录的 AGENTS.local.md 非本脚本托管；使用 --update-local 覆盖它需要同时传入 --force（会自动备份）。',
        );
      }
      if (localRaw !== expectedLocal) {
        if (
          flags.force ||
          (localInfo.managed && sha256(localInfo.body) !== localInfo.meta?.template_sha256)
        ) {
          const bak = backupFile(paths.localAgents, flags.dryRun);
          actions.push(`${prefix}备份原 AGENTS.local.md -> ${path.basename(bak)}`);
        }
        if (!flags.dryRun) {
          writeUtf8NoBom(paths.localAgents, expectedLocal);
        }
        actions.push(`${prefix}已用最新模板刷新 AGENTS.local.md`);
        hasMaterialChange = true;
      }
      effectiveRuleText = templates.agents.trim();
    } else if (!isSync && !localInfo.managed && flags.force) {
      const bak = backupFile(paths.localAgents, flags.dryRun);
      actions.push(`${prefix}备份非托管 AGENTS.local.md -> ${path.basename(bak)}`);
      if (!flags.dryRun) {
        writeUtf8NoBom(paths.localAgents, expectedLocal);
      }
      actions.push(`${prefix}覆盖写入 AGENTS.local.md`);
      hasMaterialChange = true;
      effectiveRuleText = templates.agents.trim();
    } else {
      effectiveRuleText = localInfo.body;
      if (!flags.quietIfUnchanged) {
        actions.push(`${prefix}复用目标项目现有的 AGENTS.local.md 作为本地规则源`);
      }
    }
    ruleSourceLabel = 'AGENTS.local.md';
  }

  const nextOverride = buildOverrideFile({
    mode,
    agentsScope,
    roles,
    baseContent: baseRaw,
    ruleContent: effectiveRuleText,
    ruleSourceLabel,
    templateAgentsHash: sha256(templates.agents.trim()),
  });

  if (overrideInfo.exists && !overrideInfo.managed && flags.force) {
    const bak = backupFile(paths.overrideAgents, flags.dryRun);
    actions.push(`${prefix}备份非托管 AGENTS.override.md -> ${path.basename(bak)}`);
    hasMaterialChange = true;
  }
  if (overrideRaw !== nextOverride) {
    if (!flags.dryRun) {
      writeUtf8NoBom(paths.overrideAgents, nextOverride);
    }
    const baseNote =
      baseRaw && baseRaw.trim().length > 0
        ? '（已保留原 AGENTS.md 全文 + 合并协作规则，原 AGENTS.md 未修改）'
        : '（原项目无 AGENTS.md，直接使用协作规则生成）';
    actions.push(`${prefix}${overrideInfo.exists ? '更新' : '生成'} AGENTS.override.md ${baseNote}`);
    hasMaterialChange = true;
  }

  if (!flags.noExclude) {
    const excludeEntries = projectManagedRelFiles.map((rel) =>
      toGitExcludeEntry(gitCtx.subDirPosix, rel),
    );
    const excludeRes = updateGitExclude(gitCtx, excludeEntries, flags.dryRun);
    if (excludeRes.skipped) {
      if (!flags.quietIfUnchanged) {
        actions.push(`[提示] ${excludeRes.reason}，已跳过更新 .git/info/exclude`);
      }
    } else if (excludeRes.changed) {
      actions.push(`${prefix}更新 Git 本地忽略文件: ${excludeRes.path}`);
      hasMaterialChange = true;
    }
  } else if (!flags.quietIfUnchanged) {
    actions.push('[提示] 已按 --no-exclude 跳过更新 .git/info/exclude');
  }

  if (flags.withHooks) {
    const hookRes = installOrUpdateHooks(gitCtx, targetDir, flags.dryRun);
    if (hookRes.skipped) {
      warnings.push(hookRes.reason);
    } else {
      for (const item of hookRes.results) {
        if (item.status === 'created') {
          actions.push(`${prefix}创建本地 Git Hook: ${item.hookName} (${item.path})`);
          hasMaterialChange = true;
        } else if (item.status === 'updated') {
          actions.push(`${prefix}更新本地 Git Hook: ${item.hookName} (${item.path})`);
          hasMaterialChange = true;
        } else if (item.status === 'skipped_incompatible') {
          warnings.push(item.reason);
        }
      }
    }
  }

  if (tracked.length > 0) {
    warnings.push(
      `已按 --force 处理被 Git 跟踪的文件（.git/info/exclude 无法隐藏其改动）: ${tracked.join(', ')}`,
    );
  }

  const regRes = registerProject(targetDir, agentsScope, flags.dryRun);
  if (regRes.status === 'added' && !flags.quietIfUnchanged) {
    actions.push(`${prefix}记录到本机项目清单: ${regRes.registryPath}`);
  }

  if (flags.quietIfUnchanged && !hasMaterialChange && warnings.length === 0) {
    return { hasMaterialChange: false, warningsCount: 0 };
  }

  if (flags.quietIfUnchanged) {
    if (hasMaterialChange) {
      console.log(
        `[codex-kit] ${flags._batch ? `[${targetDir}] ` : ''}检测到规则或角色更新，已自动重新同步（请在 Codex 中新开会话以加载最新配置）。`,
      );
    }
    printSizeNotice(nextOverride, true);
    for (const w of warnings) {
      console.warn(`[codex-kit 警告] ${w}`);
    }
    return { hasMaterialChange, warningsCount: warnings.length };
  }

  console.log(`目标项目: ${targetDir}`);
  console.log(
    `协作模式: ${mode === 'local' ? 'local (AGENTS.md + AGENTS.local.md -> AGENTS.override.md)' : 'template (AGENTS.md + 模板 -> AGENTS.override.md)'}`,
  );
  console.log(
    `角色作用域: ${agentsScope === 'global' ? `global (${globalAgentsDir})` : `project (${paths.agentsDir})`} | 角色: ${roles.join(', ')}`,
  );

  if (actions.length === 0) {
    console.log('[完成] 所有托管文件、角色、忽略配置与 Hook 均已是最新，无需改动。');
  } else {
    for (const act of actions) {
      console.log(`- ${act}`);
    }
  }

  printSizeNotice(nextOverride);

  for (const w of warnings) {
    console.warn(`[警告] ${w}`);
  }

  if (!flags.dryRun && !flags._batch) {
    console.log(
      `\n[下一步] 请在 Codex Desktop / IDE 中重新打开或新开会话，使 AGENTS.override.md 与 ${roles.join(' / ')} 角色生效。`,
    );
  }

  return { hasMaterialChange, warningsCount: warnings.length };
}

function cmdInstall(targetDir, flags) {
  const templates = loadTemplates();
  const overrideInfo = parseManagedOverride(
    readNormalizedFile(getTargetPaths(targetDir).overrideAgents),
  );
  const mode = flags.withLocal
    ? 'local'
    : overrideInfo.managed && overrideInfo.meta?.mode === 'local'
      ? 'local'
      : 'template';
  const agentsScope =
    flags.agentsScope ||
    (overrideInfo.managed &&
    (overrideInfo.meta?.agents_scope === 'global' || overrideInfo.meta?.agents_scope === 'project')
      ? overrideInfo.meta.agents_scope
      : 'global');
  const roles =
    flags.roles ||
    (overrideInfo.managed ? parseMetaRoles(overrideInfo.meta) : [...DEFAULT_ROLES]);
  applyWritePlan({ targetDir, mode, agentsScope, roles, templates, flags, isSync: false });
}

function cmdSync(targetDir, flags) {
  const templates = loadTemplates();
  const paths = getTargetPaths(targetDir);
  const overrideInfo = parseManagedOverride(readNormalizedFile(paths.overrideAgents));
  const projectScan = scanManagedRoleFiles(paths.agentsDir);

  if (!overrideInfo.managed && projectScan.managed.length === 0) {
    if (flags.quietIfUnchanged) {
      return { hasMaterialChange: false, warningsCount: 0 };
    }
    throw new Error('目标项目尚未通过本脚本安装（未检测到托管标记）。请先运行 install 命令。');
  }

  const mode =
    overrideInfo.meta?.mode === 'local' || (flags.withLocal && fs.existsSync(paths.localAgents))
      ? 'local'
      : 'template';

  const agentsScope =
    flags.agentsScope ||
    (overrideInfo.meta?.agents_scope === 'project' ? 'project' : 'global');
  const roles = flags.roles || parseMetaRoles(overrideInfo.meta);

  return applyWritePlan({ targetDir, mode, agentsScope, roles, templates, flags, isSync: true });
}

function cmdStatus(targetDir) {
  const templates = loadTemplates();
  const paths = getTargetPaths(targetDir);
  const gitCtx = inspectGitContext(targetDir);
  const globalAgentsDir = getGlobalAgentsDir();

  const baseRaw = readNormalizedFile(paths.baseAgents);
  const overrideRaw = readNormalizedFile(paths.overrideAgents);
  const localRaw = readNormalizedFile(paths.localAgents);

  const overrideInfo = parseManagedOverride(overrideRaw);
  const localInfo = parseManagedLocal(localRaw);
  const projectScan = scanManagedRoleFiles(paths.agentsDir);

  const agentsScope =
    overrideInfo.meta?.agents_scope === 'project'
      ? 'project'
      : overrideInfo.meta?.agents_scope === 'global'
        ? 'global'
        : projectScan.managed.length > 0
          ? 'project'
          : 'global';
  const expectedRoles = parseMetaRoles(overrideInfo.meta);
  const activeRolesDir = agentsScope === 'global' ? globalAgentsDir : paths.agentsDir;
  const roleCheck = inspectRolesInDir(activeRolesDir, expectedRoles, templates);

  const currentBaseHash = baseRaw && baseRaw.trim().length > 0 ? sha256(baseRaw.trim()) : 'none';
  const currentTemplateAgentsHash = sha256(templates.agents.trim());

  console.log(`目标项目: ${targetDir}`);
  console.log(
    `Git 仓库: ${
      gitCtx.isGitRepo
        ? `是 (根目录: ${gitCtx.repoRoot}${gitCtx.isWorktree ? ', Worktree' : ''}${gitCtx.subDirPosix ? `, 子目录: ${gitCtx.subDirPosix}` : ''})`
        : '否'
    }`,
  );

  const hasLegacyProjectRolesInGlobal =
    agentsScope === 'global' && projectScan.managed.length > 0;
  const isV1Override = overrideInfo.managed && overrideInfo.meta?.version !== KIT_VERSION;

  let installState = '未安装';
  let healthy = false;
  if (overrideInfo.managed && roleCheck.allManaged && !hasLegacyProjectRolesInGlobal) {
    installState = '已安装（完整）';
    healthy = true;
  } else if (overrideInfo.managed || projectScan.managed.length > 0) {
    installState = '部分安装或待迁移（建议运行 sync 或 install 修复）';
  } else if (overrideInfo.exists || projectScan.unmanaged.length > 0) {
    installState = '未安装（但存在非托管同名文件）';
  }
  console.log(`安装状态: ${installState}`);

  const mode = overrideInfo.meta?.mode || (localInfo.managed ? 'local' : 'template');
  if (overrideInfo.managed) {
    console.log(`协作模式: ${mode}`);
    console.log(
      `角色作用域: ${agentsScope} (${activeRolesDir}) | 角色: ${expectedRoles.join(', ')}`,
    );
  }

  let needsSync = isV1Override || hasLegacyProjectRolesInGlobal || roleCheck.needsSync;

  if (currentBaseHash === 'none') {
    console.log('原 AGENTS.md: 不存在（或为空）');
  } else if (overrideInfo.managed) {
    const baseChanged = overrideInfo.meta?.base_sha256 !== currentBaseHash;
    if (baseChanged) needsSync = true;
    console.log(
      `原 AGENTS.md: 存在 (${baseChanged ? '已变更，需 sync 重新合成' : '已同步'})`,
    );
  } else {
    console.log('原 AGENTS.md: 存在（未合并）');
  }

  if (overrideInfo.managed) {
    let ruleStatus = '最新';
    if (mode === 'local') {
      if (!localInfo.exists) {
        ruleStatus = '缺少 AGENTS.local.md，需 sync 修复';
        needsSync = true;
      } else if (overrideInfo.meta?.rule_sha256 !== sha256(localInfo.body)) {
        ruleStatus = 'AGENTS.local.md 已变更，需 sync 重新合成';
        needsSync = true;
      } else if (localInfo.managed && localInfo.meta?.template_sha256 !== currentTemplateAgentsHash) {
        ruleStatus = '已同步（配置包模板有更新，可选 sync --update-local 刷新）';
      }
    } else if (overrideInfo.meta?.rule_sha256 !== currentTemplateAgentsHash) {
      ruleStatus = '模板已更新，需 sync 重新合成';
      needsSync = true;
    }
    const bytes = Buffer.byteLength(overrideRaw, 'utf8');
    console.log(
      `AGENTS.override.md: 已托管 (${ruleStatus}，${bytes} / ${DEFAULT_MAX_BYTES} bytes${isV1Override ? '，旧版 v1 头待升级' : ''})`,
    );
    if (bytes > DEFAULT_MAX_BYTES) {
      console.warn(
        `[警告] AGENTS.override.md 超出 ${DEFAULT_MAX_BYTES} bytes (32 KiB)，建议在 ~/.codex/config.toml 中调大 project_doc_max_bytes。`,
      );
    }
  } else if (overrideInfo.exists) {
    console.log('AGENTS.override.md: 存在，但非本脚本托管');
  } else {
    console.log('AGENTS.override.md: 不存在');
  }

  if (mode === 'local' || localInfo.exists) {
    if (!localInfo.exists) {
      console.log('AGENTS.local.md: 不存在');
    } else if (localInfo.managed) {
      const modified = sha256(localInfo.body) !== localInfo.meta?.template_sha256;
      console.log(`AGENTS.local.md: 已托管 (${modified ? '含本地微调' : '与初始模板一致'})`);
    } else {
      console.log('AGENTS.local.md: 存在，但非本脚本托管');
    }
  }

  console.log(
    `子代理角色 (${agentsScope === 'global' ? `全局 ${globalAgentsDir}` : `项目 ${paths.agentsDir}`}):`,
  );
  for (const d of roleCheck.details) {
    console.log(`  - ${d.fileName}: ${formatRoleStateLine(d)}`);
  }

  if (hasLegacyProjectRolesInGlobal) {
    console.warn(
      `[提示] 检测到项目内残留旧版托管角色 (${projectScan.managed.map((i) => `.codex/agents/${i.fileName}`).join(', ')})，运行 sync 可自动迁移清理。`,
    );
  }
  if (agentsScope === 'global' && projectScan.unmanaged.length > 0) {
    console.log(
      `项目内非托管自定义角色（不受管理）: ${projectScan.unmanaged.map((i) => `.codex/agents/${i.fileName}`).join(', ')}`,
    );
  }

  if (gitCtx.isGitRepo) {
    const expectedExcludeRels = ['AGENTS.override.md'];
    if (mode === 'local') expectedExcludeRels.push('AGENTS.local.md');
    if (agentsScope === 'project') {
      for (const roleName of expectedRoles) {
        expectedExcludeRels.push(`.codex/agents/${roleName}.toml`);
      }
    }
    const expectedExcludeEntries = expectedExcludeRels.map((rel) =>
      toGitExcludeEntry(gitCtx.subDirPosix, rel),
    );
    const excludeRaw = readNormalizedFile(gitCtx.excludePath);
    const excludeBlock = parseExcludeBlock(excludeRaw, gitCtx.subDirPosix);
    const excludeAligned =
      excludeBlock.found &&
      expectedExcludeEntries.every((e) => excludeBlock.entries.includes(e)) &&
      excludeBlock.entries.every((e) => expectedExcludeEntries.includes(e));
    if (overrideInfo.managed && !excludeAligned) {
      needsSync = true;
    }
    console.log(
      `Git 本地忽略 (.git/info/exclude): ${
        !excludeBlock.found
          ? '未配置本脚本忽略块'
          : excludeAligned
            ? `已配置且一致 (${gitCtx.excludePath})`
            : '已配置但与当前作用域/文件不一致（建议 sync 更新）'
      }`,
    );

    const hookStatus = inspectHooksStatus(gitCtx, targetDir);
    if (!hookStatus.supported) {
      console.log(`本地自动同步 Hook: 未启用 (${hookStatus.reason})`);
    } else if (hookStatus.installed.length === 0) {
      console.log('本地自动同步 Hook: 未挂载（可选 install/sync --with-hooks 启用）');
    } else if (hookStatus.missing.length > 0 || hookStatus.outdated.length > 0) {
      console.log(
        `本地自动同步 Hook: 已部分挂载/待刷新 (已装: ${hookStatus.installed.join(', ')})`,
      );
    } else {
      console.log(`本地自动同步 Hook: 已挂载且最新 (${hookStatus.installed.join(', ')})`);
    }

    const tracked = checkTrackedFiles(gitCtx, targetDir, expectedExcludeRels);
    if (tracked.length > 0) {
      console.warn(
        `[警告] 以下托管目标已被 Git 跟踪（.git/info/exclude 无法隐藏）: ${tracked.join(', ')}`,
      );
    }
  }

  if (healthy && !needsSync) {
    console.log('同步结论: 已是最新，无需同步。');
  } else if (overrideInfo.managed || projectScan.managed.length > 0) {
    console.log('同步结论: 需要运行 sync（或 install）更新。');
  }

  return { healthy, needsSync };
}

function cmdUninstall(targetDir, flags) {
  const paths = getTargetPaths(targetDir);
  const gitCtx = inspectGitContext(targetDir);
  const prefix = flags.dryRun ? '[预览] ' : '';

  const overrideRaw = readNormalizedFile(paths.overrideAgents);
  const localRaw = readNormalizedFile(paths.localAgents);

  const overrideInfo = parseManagedOverride(overrideRaw);
  const localInfo = parseManagedLocal(localRaw);
  const projectScan = scanManagedRoleFiles(paths.agentsDir);

  const toCheckTracked = [];
  if (overrideInfo.managed) toCheckTracked.push('AGENTS.override.md');
  for (const item of projectScan.managed) {
    toCheckTracked.push(`.codex/agents/${item.fileName}`);
  }
  if (localInfo.managed && !flags.keepLocal) {
    toCheckTracked.push('AGENTS.local.md');
  }

  const tracked = checkTrackedFiles(gitCtx, targetDir, toCheckTracked);
  if (tracked.length > 0 && !flags.force) {
    throw new Error(
      `检测到以下待卸载文件已被该仓库 Git 跟踪，为避免产生删除 diff 已中止: ${tracked.join(', ')}\n` +
        '如确认删除，请追加 --force。',
    );
  }

  const actions = [];

  if (overrideInfo.managed) {
    if (!flags.dryRun) fs.unlinkSync(paths.overrideAgents);
    actions.push(`${prefix}删除受托管的 AGENTS.override.md`);
  } else if (overrideInfo.exists) {
    actions.push('[跳过] AGENTS.override.md 非本脚本托管，已保留');
  }

  for (const item of projectScan.managed) {
    if (!flags.dryRun) fs.unlinkSync(item.fullPath);
    actions.push(`${prefix}删除受托管的项目角色 .codex/agents/${item.fileName}`);
  }
  if (projectScan.unmanaged.length > 0) {
    actions.push(
      `[保留] 未触碰项目内非托管角色: ${projectScan.unmanaged.map((i) => `.codex/agents/${i.fileName}`).join(', ')}`,
    );
  }

  if (projectScan.managed.length > 0) {
    if (!flags.dryRun) {
      if (removeDirIfEmpty(paths.agentsDir, false)) {
        actions.push(`${prefix}清理空目录 .codex/agents`);
      }
      if (removeDirIfEmpty(paths.codexDir, false)) {
        actions.push(`${prefix}清理空目录 .codex`);
      }
    } else if (projectScan.unmanaged.length === 0) {
      actions.push(`${prefix}若 .codex/agents 与 .codex 为空将一并清理`);
    }
  }

  let keepLocalInExclude = false;
  if (localInfo.managed) {
    if (flags.keepLocal) {
      keepLocalInExclude = true;
      actions.push('[保留] 已按 --keep-local 保留 AGENTS.local.md');
    } else {
      const localModified = sha256(localInfo.body) !== localInfo.meta?.template_sha256;
      if (localModified && !flags.force) {
        keepLocalInExclude = true;
        actions.push(
          '[保留] 检测到你修改过 AGENTS.local.md，默认保留以防丢失（如需彻底删除请追加 --force）',
        );
      } else {
        if (!flags.dryRun) fs.unlinkSync(paths.localAgents);
        actions.push(`${prefix}删除受托管的 AGENTS.local.md`);
      }
    }
  } else if (localInfo.exists) {
    actions.push('[跳过] AGENTS.local.md 非本脚本托管，已保留');
  }

  if (gitCtx.isGitRepo) {
    const hookRemovals = removeHooks(gitCtx, flags.dryRun);
    for (const item of hookRemovals) {
      if (item.status === 'deleted') {
        actions.push(`${prefix}删除本脚本创建的本地 Git Hook: ${item.hookName}`);
      } else if (item.status === 'cleaned') {
        actions.push(`${prefix}清理本地 Git Hook 中的本脚本块（保留原有逻辑）: ${item.hookName}`);
      }
    }

    const remainingEntries = keepLocalInExclude
      ? [toGitExcludeEntry(gitCtx.subDirPosix, 'AGENTS.local.md')]
      : [];
    const excludeRes = updateGitExclude(gitCtx, remainingEntries, flags.dryRun);
    if (excludeRes.changed) {
      actions.push(
        keepLocalInExclude
          ? `${prefix}更新 ${excludeRes.path}（仅保留 AGENTS.local.md 忽略项）`
          : `${prefix}清理 ${excludeRes.path} 中的本脚本忽略块`,
      );
    }
  }

  const unregRes = unregisterProject(targetDir, flags.dryRun);
  if (unregRes.removed) {
    actions.push(`${prefix}从本机项目清单移除记录: ${unregRes.registryPath}`);
  }

  console.log(`目标项目: ${targetDir}`);
  if (actions.length === 0) {
    console.log('[完成] 目标项目没有本脚本托管的残留文件、Hook 或忽略配置。');
  } else {
    for (const act of actions) {
      console.log(`- ${act}`);
    }
  }

  const globalScan = scanManagedRoleFiles(getGlobalAgentsDir());
  if (globalScan.managed.length > 0) {
    console.log(
      `[提示] 全局角色（${getGlobalAgentsDir()}）供本机多项目共享，未一并删除；如需卸载全局角色请运行 codex-kit agents uninstall。`,
    );
  }
}

function inspectProjectQuick(targetDir, templates) {
  if (!fs.existsSync(targetDir) || !fs.statSync(targetDir).isDirectory()) {
    return { state: 'missing', label: '目录不存在', pruneable: true };
  }

  const paths = getTargetPaths(targetDir);
  const gitCtx = inspectGitContext(targetDir);
  const baseRaw = readNormalizedFile(paths.baseAgents);
  const overrideRaw = readNormalizedFile(paths.overrideAgents);
  const localRaw = readNormalizedFile(paths.localAgents);

  const overrideInfo = parseManagedOverride(overrideRaw);
  const localInfo = parseManagedLocal(localRaw);
  const projectScan = scanManagedRoleFiles(paths.agentsDir);

  if (!overrideInfo.managed && projectScan.managed.length === 0) {
    return { state: 'uninstalled', label: '未安装', pruneable: true };
  }

  const mode = overrideInfo.meta?.mode || (localInfo.managed ? 'local' : 'template');
  const agentsScope =
    overrideInfo.meta?.agents_scope === 'project'
      ? 'project'
      : overrideInfo.meta?.agents_scope === 'global'
        ? 'global'
        : projectScan.managed.length > 0
          ? 'project'
          : 'global';
  const expectedRoles = parseMetaRoles(overrideInfo.meta);
  const activeRolesDir = agentsScope === 'global' ? getGlobalAgentsDir() : paths.agentsDir;
  const roleCheck = inspectRolesInDir(activeRolesDir, expectedRoles, templates);

  const currentBaseHash = baseRaw && baseRaw.trim().length > 0 ? sha256(baseRaw.trim()) : 'none';
  const currentTemplateAgentsHash = sha256(templates.agents.trim());

  const hasLegacyProjectRoles = agentsScope === 'global' && projectScan.managed.length > 0;
  let needsSync =
    !overrideInfo.managed ||
    overrideInfo.meta?.version !== KIT_VERSION ||
    hasLegacyProjectRoles ||
    !roleCheck.allManaged ||
    roleCheck.needsSync;

  if (overrideInfo.managed) {
    if (overrideInfo.meta?.base_sha256 !== currentBaseHash) needsSync = true;
    if (mode === 'local') {
      if (!localInfo.exists || overrideInfo.meta?.rule_sha256 !== sha256(localInfo.body)) {
        needsSync = true;
      }
    } else if (overrideInfo.meta?.rule_sha256 !== currentTemplateAgentsHash) {
      needsSync = true;
    }
  }

  let hookLabel = '非 Git';
  if (gitCtx.isGitRepo) {
    const hs = inspectHooksStatus(gitCtx, targetDir);
    if (!hs.supported) {
      hookLabel = '自定义hooksPath';
    } else if (hs.installed.length === 0) {
      hookLabel = '未挂载';
    } else if (hs.missing.length > 0 || hs.outdated.length > 0) {
      hookLabel = 'Hook待更新';
    } else {
      hookLabel = 'Hook最新';
    }
  }

  const state =
    !overrideInfo.managed || !roleCheck.allManaged
      ? 'partial'
      : needsSync
        ? 'outdated'
        : 'up_to_date';
  const label = state === 'partial' ? '部分安装' : needsSync ? '需同步' : '最新';
  return { state, label, mode, agentsScope, hookLabel, pruneable: false };
}

function cmdList(flags) {
  const templates = loadTemplates();
  const { registryPath, data } = loadRegistry();
  const prefix = flags.dryRun ? '[预览] ' : '';

  const globalCheck = inspectRolesInDir(getGlobalAgentsDir(), DEFAULT_ROLES, templates);
  const globalSummary =
    globalCheck.allManaged && !globalCheck.needsSync
      ? '完整且最新'
      : globalCheck.allManaged
        ? '需同步'
        : globalCheck.anyManaged
          ? '部分安装'
          : '未安装';
  console.log(`全局角色目录: ${getGlobalAgentsDir()} (${globalSummary})`);
  console.log(`项目清单: ${registryPath}`);
  if (data.projects.length === 0) {
    console.log('（当前没有已记录的项目；运行 install 或 sync 后会自动记录）');
    return;
  }

  const kept = [];
  const pruned = [];

  for (let i = 0; i < data.projects.length; i += 1) {
    const item = data.projects[i];
    const info = inspectProjectQuick(item.path, templates);
    if (info.pruneable) {
      pruned.push({ item, info });
    } else {
      kept.push(item);
    }
    const extra = info.pruneable
      ? ''
      : ` | mode=${info.mode} | scope=${info.agentsScope} | ${info.hookLabel}`;
    console.log(`${i + 1}. [${info.label}] ${item.path}${extra}`);
  }

  if (flags.prune) {
    if (pruned.length === 0) {
      console.log('\n[清理] 未发现需要清理的失效条目。');
    } else {
      if (!flags.dryRun) {
        saveRegistry(registryPath, { version: 2, projects: kept });
      }
      console.log(`\n${prefix}[清理] 已移除 ${pruned.length} 条失效记录:`);
      for (const p of pruned) {
        console.log(`  - ${p.item.path} (${p.info.label})`);
      }
    }
  }
}

function cmdSyncAll(flags) {
  const { registryPath, data } = loadRegistry();
  if (data.projects.length === 0) {
    console.log(`项目清单 (${registryPath}) 为空，没有需要同步的项目。`);
    return;
  }

  let updatedCount = 0;
  let unchangedCount = 0;
  let failedCount = 0;

  console.log(`批量同步已记录的 ${data.projects.length} 个项目（清单: ${registryPath}）`);

  let globalSyncedOnce = false;
  for (let i = 0; i < data.projects.length; i += 1) {
    const targetPath = data.projects[i].path;
    console.log(`\n[${i + 1}/${data.projects.length}] ${targetPath}`);
    try {
      const targetDir = validateTargetDir(targetPath);
      const res = cmdSync(targetDir, {
        ...flags,
        _batch: true,
        _skipGlobalAgentsSync: globalSyncedOnce,
      });
      globalSyncedOnce = true;
      if (res?.hasMaterialChange) {
        updatedCount += 1;
      } else {
        unchangedCount += 1;
      }
    } catch (err) {
      failedCount += 1;
      console.error(`[跳过/失败] ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  console.log(
    `\n[汇总] 共 ${data.projects.length} 个项目：已更新 ${updatedCount}，已是最新 ${unchangedCount}，失败/跳过 ${failedCount}。`,
  );
  if (updatedCount > 0 && !flags.dryRun) {
    console.log('[下一步] 已更新的项目请在 Codex Desktop / IDE 中重新打开或新开会话生效。');
  }
  if (failedCount > 0) {
    console.log('[提示] 若有已删除或已卸载的项目，可运行 codex-kit list --prune 清理失效记录。');
    process.exitCode = 1;
  }
}

function cmdStatusAll() {
  const { registryPath, data } = loadRegistry();
  cmdAgentsStatus();
  console.log('');

  if (data.projects.length === 0) {
    console.log(`项目清单 (${registryPath}) 为空，没有已记录的项目。`);
    return;
  }

  let upToDateCount = 0;
  let needsSyncCount = 0;
  let issueCount = 0;

  console.log(`批量检查已记录的 ${data.projects.length} 个项目（清单: ${registryPath}）`);

  for (let i = 0; i < data.projects.length; i += 1) {
    const targetPath = data.projects[i].path;
    console.log(`\n[${i + 1}/${data.projects.length}] ----------------------------------------`);
    try {
      const targetDir = validateTargetDir(targetPath);
      const res = cmdStatus(targetDir);
      if (!res.healthy) {
        issueCount += 1;
      } else if (res.needsSync) {
        needsSyncCount += 1;
      } else {
        upToDateCount += 1;
      }
    } catch (err) {
      issueCount += 1;
      console.error(`目标项目: ${targetPath}`);
      console.error(`[异常] ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  console.log(
    `\n[汇总] 共 ${data.projects.length} 个项目：已是最新 ${upToDateCount}，需要同步 ${needsSyncCount}，异常/未安装 ${issueCount}。`,
  );
  if (needsSyncCount > 0) {
    console.log('[建议] 运行 codex-kit sync --all 可一键同步全部项目。');
  }
}

function main() {
  const { command, subcommand, target, flags } = parseArgs(process.argv.slice(2));
  if (flags.help || !command || command === 'help') {
    console.log(USAGE);
    return;
  }

  if (command === 'agents') {
    if (!subcommand || subcommand === 'help') {
      console.log(USAGE);
      return;
    }
    switch (subcommand) {
      case 'install':
        cmdAgentsInstall(flags);
        break;
      case 'sync':
        cmdAgentsSync(flags);
        break;
      case 'status':
        cmdAgentsStatus();
        break;
      case 'uninstall':
        cmdAgentsUninstall(flags);
        break;
      default:
        throw new Error(`未知 agents 子命令: ${subcommand}（支持: install / sync / status / uninstall）`);
    }
    return;
  }

  const validCommands = new Set(['install', 'sync', 'status', 'uninstall', 'list']);
  if (!validCommands.has(command)) {
    throw new Error(`未知命令: ${command}\n使用 --help 查看支持的命令。`);
  }

  if (command === 'list') {
    if (target) {
      throw new Error('list 命令不接受目标目录参数。');
    }
    cmdList(flags);
    return;
  }

  if (flags.all) {
    if (target) {
      throw new Error('不能同时传入目标目录和 --all 参数。');
    }
    if (command === 'sync') {
      cmdSyncAll(flags);
      return;
    }
    if (command === 'status') {
      cmdStatusAll();
      return;
    }
    throw new Error(`--all 仅支持 sync 和 status 命令，不支持 ${command}。`);
  }

  const targetDir = validateTargetDir(target);

  switch (command) {
    case 'install':
      cmdInstall(targetDir, flags);
      break;
    case 'sync':
      cmdSync(targetDir, flags);
      break;
    case 'status':
      cmdStatus(targetDir);
      break;
    case 'uninstall':
      cmdUninstall(targetDir, flags);
      break;
    default:
      break;
  }
}

try {
  main();
} catch (err) {
  console.error(`[错误] ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
}
