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
const TEMPLATE_IMPLEMENTER_PATH = path.join(
  KIT_ROOT,
  'templates',
  '.codex',
  'agents',
  'implementer.toml',
);

const KIT_VERSION = '1';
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
  （未执行 npm link 时也可直接运行: node scripts/codex-kit.mjs ...）

命令:
  install    将协作规则与 implementer 角色带入目标项目，并自动记录到本机项目清单
  sync       重新合成同步单个目标项目，或加 --all 一键同步所有已记录项目
  status     只读检查单个目标项目状态，或加 --all 批量检查所有已记录项目
  list       列出本机已记录的所有托管项目及同步状态（加 --prune 清理失效条目）
  uninstall  无痕卸载本脚本托管的文件、本地 Hook 块、.git/info/exclude 条目并移出清单

选项:
  -t, --target <dir>      目标项目目录（也可直接作为位置参数传入）
  -a, --all               [sync/status] 对本机清单中的所有已安装项目批量执行
  --prune                 [list] 清理清单中目录已不存在或已卸载的失效记录
  --with-local            [install] 额外生成可单项目微调的 AGENTS.local.md，并以它作为规则源合成 AGENTS.override.md
  --with-hooks            [install/sync] 挂载本地 Git Hook（post-merge / post-checkout / post-rewrite），拉取或切分支后自动 sync
  --update-local          [sync] 在 local 模式下，用当前配置包模板覆盖刷新 AGENTS.local.md（会覆盖本地微调）
  --keep-local            [uninstall] 卸载时保留 AGENTS.local.md（及其 exclude 条目）
  --no-exclude            跳过写入 .git/info/exclude
  --quiet-if-unchanged    [sync] 无任何变更时静默退出（供 Git Hook 内部调用）
  --dry-run               仅预览将执行的操作，不写入或删除任何文件
  --force                 允许覆盖非托管冲突文件（覆盖前自动备份）、强制写入/删除已被 Git 跟踪的文件，或删除已修改的 AGENTS.local.md
  -h, --help              显示此帮助信息

环境变量:
  CODEX_KIT_REGISTRY      自定义本机项目清单文件路径（默认: ~/.codex/codex-kit-projects.json）

示例:
  codex-kit install . --with-hooks
  codex-kit list
  codex-kit status --all
  codex-kit sync --all
  codex-kit sync --all --with-hooks
  codex-kit list --prune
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

function getRegistryPath() {
  if (process.env.CODEX_KIT_REGISTRY && process.env.CODEX_KIT_REGISTRY.trim()) {
    return path.resolve(process.env.CODEX_KIT_REGISTRY.trim());
  }
  return path.join(os.homedir(), '.codex', 'codex-kit-projects.json');
}

function normalizeRegistryKey(p) {
  const resolved = fs.existsSync(p) ? fs.realpathSync(p) : path.resolve(p);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function loadRegistry() {
  const registryPath = getRegistryPath();
  if (!fs.existsSync(registryPath)) {
    return { registryPath, data: { version: 1, projects: [] } };
  }
  const raw = readNormalizedFile(registryPath);
  if (!raw || !raw.trim()) {
    return { registryPath, data: { version: 1, projects: [] } };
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
      addedAt: typeof item.addedAt === 'string' ? item.addedAt : null,
      lastSyncedAt: typeof item.lastSyncedAt === 'string' ? item.lastSyncedAt : null,
    }));
  return { registryPath, data: { version: 1, projects } };
}

function saveRegistry(registryPath, data) {
  writeUtf8NoBom(registryPath, `${JSON.stringify(data, null, 2)}\n`);
}

function registerProject(targetDir, dryRun) {
  const { registryPath, data } = loadRegistry();
  const displayPath = fs.existsSync(targetDir) ? fs.realpathSync(targetDir) : path.resolve(targetDir);
  const key = normalizeRegistryKey(displayPath);
  const now = new Date().toISOString();

  const existing = data.projects.find((item) => normalizeRegistryKey(item.path) === key);
  if (existing) {
    existing.path = displayPath;
    existing.lastSyncedAt = now;
    if (!existing.addedAt) existing.addedAt = now;
    if (!dryRun) {
      saveRegistry(registryPath, data);
    }
    return { status: 'updated', registryPath };
  }

  data.projects.push({
    path: displayPath,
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

function buildOverrideFile({ mode, baseContent, ruleContent, ruleSourceLabel, templateAgentsHash }) {
  const trimmedBase = baseContent ? baseContent.trim() : '';
  const trimmedRule = ruleContent.trim();
  const hasBase = trimmedBase.length > 0;
  const baseHash = hasBase ? sha256(trimmedBase) : 'none';
  const ruleHash = sha256(trimmedRule);

  const metaParts = [
    `version=${KIT_VERSION}`,
    `mode=${mode}`,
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

function buildImplementerFile(templateTomlText) {
  const body = templateTomlText.trim();
  const templateHash = sha256(body);
  return `# ${MANAGED_TAG} version=${KIT_VERSION} template_sha256=${templateHash}\n\n${body}\n`;
}

function loadTemplates() {
  const agents = readNormalizedFile(TEMPLATE_AGENTS_PATH);
  const implementer = readNormalizedFile(TEMPLATE_IMPLEMENTER_PATH);
  if (agents === null) {
    throw new Error(`找不到模板文件: ${TEMPLATE_AGENTS_PATH}`);
  }
  if (implementer === null) {
    throw new Error(`找不到模板文件: ${TEMPLATE_IMPLEMENTER_PATH}`);
  }
  return { agents, implementer };
}

function getTargetPaths(targetDir) {
  return {
    baseAgents: path.join(targetDir, 'AGENTS.md'),
    overrideAgents: path.join(targetDir, 'AGENTS.override.md'),
    localAgents: path.join(targetDir, 'AGENTS.local.md'),
    implementerToml: path.join(targetDir, '.codex', 'agents', 'implementer.toml'),
    agentsDir: path.join(targetDir, '.codex', 'agents'),
    codexDir: path.join(targetDir, '.codex'),
  };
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
  const target = flags.target || positional[1] || null;
  if (positional.length > (flags.target ? 1 : 2)) {
    throw new Error(`多余的位置参数: ${positional.slice(flags.target ? 1 : 2).join(' ')}`);
  }

  return { command, target, flags };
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

function applyWritePlan({ targetDir, mode, templates, flags, isSync }) {
  const paths = getTargetPaths(targetDir);
  const gitCtx = inspectGitContext(targetDir);
  const prefix = flags.dryRun ? '[预览] ' : '';

  const managedRelFiles = ['AGENTS.override.md', '.codex/agents/implementer.toml'];
  if (mode === 'local') {
    managedRelFiles.push('AGENTS.local.md');
  }

  // 严格 tracked 保护：目标文件若已被该仓库 Git 跟踪，默认拒绝写入以防污染 git diff
  const tracked = checkTrackedFiles(gitCtx, targetDir, managedRelFiles);
  if (tracked.length > 0 && !flags.force) {
    throw new Error(
      `检测到以下目标文件已被该仓库 Git 跟踪，继续写入会污染 git diff（.git/info/exclude 无法忽略已跟踪文件）：\n` +
        tracked.map((f) => `  - ${f}`).join('\n') +
        '\n建议先让团队将其移出 Git 跟踪并加入 .gitignore；如确需强行写入，请追加 --force 重试。',
    );
  }

  const baseRaw = readNormalizedFile(paths.baseAgents);
  const overrideRaw = readNormalizedFile(paths.overrideAgents);
  const localRaw = readNormalizedFile(paths.localAgents);
  const implRaw = readNormalizedFile(paths.implementerToml);

  const overrideInfo = parseManagedOverride(overrideRaw);
  const localInfo = parseManagedLocal(localRaw);
  const implInfo = parseManagedToml(implRaw);

  if (overrideInfo.exists && !overrideInfo.managed && !flags.force) {
    throw new Error(
      '目标目录已存在非本脚本托管的 AGENTS.override.md。\n如确认要覆盖（会自动先备份原文件），请追加 --force 重试。',
    );
  }
  if (implInfo.exists && !implInfo.managed && !flags.force) {
    throw new Error(
      '目标目录已存在非本脚本托管的 .codex/agents/implementer.toml。\n如确认要覆盖（会自动先备份原文件），请追加 --force 重试。',
    );
  }

  let effectiveRuleText = templates.agents.trim();
  let ruleSourceLabel = 'templates/AGENTS.md';
  const actions = [];
  const warnings = [];
  let hasMaterialChange = false;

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
    baseContent: baseRaw,
    ruleContent: effectiveRuleText,
    ruleSourceLabel,
    templateAgentsHash: sha256(templates.agents.trim()),
  });
  const nextImpl = buildImplementerFile(templates.implementer);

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

  if (implInfo.exists && !implInfo.managed && flags.force) {
    const bak = backupFile(paths.implementerToml, flags.dryRun);
    actions.push(`${prefix}备份非托管 .codex/agents/implementer.toml -> ${path.basename(bak)}`);
    hasMaterialChange = true;
  }
  if (implRaw !== nextImpl) {
    if (!flags.dryRun) {
      writeUtf8NoBom(paths.implementerToml, nextImpl);
    }
    actions.push(`${prefix}${implInfo.exists ? '更新' : '写入'} .codex/agents/implementer.toml`);
    hasMaterialChange = true;
  }

  if (!flags.noExclude) {
    const excludeEntries = managedRelFiles.map((rel) =>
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
      `已按 --force 写入被 Git 跟踪的文件（.git/info/exclude 无法隐藏其改动）: ${tracked.join(', ')}`,
    );
  }

  const regRes = registerProject(targetDir, flags.dryRun);
  if (regRes.status === 'added' && !flags.quietIfUnchanged) {
    actions.push(`${prefix}记录到本机项目清单: ${regRes.registryPath}`);
  }

  // 静默模式（供 Git Hook 调用）：若无任何实际变更且无警告，保持零输出
  if (flags.quietIfUnchanged && !hasMaterialChange && warnings.length === 0) {
    return { hasMaterialChange: false, warningsCount: 0 };
  }

  if (flags.quietIfUnchanged) {
    if (hasMaterialChange) {
      console.log(
        `[codex-kit] ${flags._batch ? `[${targetDir}] ` : ''}检测到规则更新，已自动重新同步 AGENTS.override.md / implementer.toml（请在 Codex 中新开会话以加载最新指引）。`,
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

  if (actions.length === 0) {
    console.log('[完成] 所有托管文件、忽略配置与 Hook 均已是最新，无需改动。');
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
      '\n[下一步] 请在 Codex Desktop / IDE 中重新打开或新开会话，使 AGENTS.override.md 与 implementer 角色生效。',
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
  applyWritePlan({ targetDir, mode, templates, flags, isSync: false });
}

function cmdSync(targetDir, flags) {
  const templates = loadTemplates();
  const paths = getTargetPaths(targetDir);
  const overrideInfo = parseManagedOverride(readNormalizedFile(paths.overrideAgents));
  const implInfo = parseManagedToml(readNormalizedFile(paths.implementerToml));

  if (!overrideInfo.managed && !implInfo.managed) {
    if (flags.quietIfUnchanged) {
      return;
    }
    throw new Error('目标项目尚未通过本脚本安装（未检测到托管标记）。请先运行 install 命令。');
  }

  const mode =
    overrideInfo.meta?.mode === 'local' || (flags.withLocal && fs.existsSync(paths.localAgents))
      ? 'local'
      : 'template';

  return applyWritePlan({ targetDir, mode, templates, flags, isSync: true });
}

function cmdStatus(targetDir) {
  const templates = loadTemplates();
  const paths = getTargetPaths(targetDir);
  const gitCtx = inspectGitContext(targetDir);

  const baseRaw = readNormalizedFile(paths.baseAgents);
  const overrideRaw = readNormalizedFile(paths.overrideAgents);
  const localRaw = readNormalizedFile(paths.localAgents);
  const implRaw = readNormalizedFile(paths.implementerToml);

  const overrideInfo = parseManagedOverride(overrideRaw);
  const localInfo = parseManagedLocal(localRaw);
  const implInfo = parseManagedToml(implRaw);

  const currentBaseHash = baseRaw && baseRaw.trim().length > 0 ? sha256(baseRaw.trim()) : 'none';
  const currentTemplateAgentsHash = sha256(templates.agents.trim());
  const currentTemplateImplHash = sha256(templates.implementer.trim());

  console.log(`目标项目: ${targetDir}`);
  console.log(
    `Git 仓库: ${
      gitCtx.isGitRepo
        ? `是 (根目录: ${gitCtx.repoRoot}${gitCtx.isWorktree ? ', Worktree' : ''}${gitCtx.subDirPosix ? `, 子目录: ${gitCtx.subDirPosix}` : ''})`
        : '否'
    }`,
  );

  let installState = '未安装';
  if (overrideInfo.managed && implInfo.managed) {
    installState = '已安装（完整）';
  } else if (overrideInfo.managed || implInfo.managed) {
    installState = '部分安装（建议运行 sync 或 install 修复）';
  } else if (overrideInfo.exists || implInfo.exists) {
    installState = '未安装（但存在非托管同名文件）';
  }
  console.log(`安装状态: ${installState}`);

  const mode = overrideInfo.meta?.mode || (localInfo.managed ? 'local' : 'template');
  if (overrideInfo.managed) {
    console.log(`协作模式: ${mode}`);
  }

  let needsSync = false;

  if (currentBaseHash === 'none') {
    console.log('原 AGENTS.md: 不存在（或为空）');
  } else if (overrideInfo.managed) {
    const baseChanged = overrideInfo.meta?.base_sha256 !== currentBaseHash;
    if (baseChanged) needsSync = true;
    console.log(
      `原 AGENTS.md: 存在 (sha256=${shortSha(currentBaseHash)}) -> ${
        baseChanged ? '已变更，需运行 sync 重新合成' : '已同步'
      }`,
    );
  } else {
    console.log(`原 AGENTS.md: 存在 (sha256=${shortSha(currentBaseHash)})`);
  }

  if (!overrideInfo.exists) {
    console.log('AGENTS.override.md: 不存在');
  } else if (!overrideInfo.managed) {
    console.log('AGENTS.override.md: 存在（非本脚本托管，存在冲突）');
  } else {
    const bytes = Buffer.byteLength(overrideRaw, 'utf8');
    const sizeLabel = bytes > DEFAULT_MAX_BYTES ? `超限 (> ${DEFAULT_MAX_BYTES})` : '正常';
    console.log(`AGENTS.override.md: 已托管 (${bytes} / ${DEFAULT_MAX_BYTES} bytes, ${sizeLabel})`);

    if (mode === 'local') {
      if (!localInfo.exists) {
        needsSync = true;
        console.log('AGENTS.local.md: 缺失（local 模式需要该文件，运行 install --with-local 可恢复）');
      } else {
        const localBodyHash = sha256(localInfo.body);
        const localChanged = overrideInfo.meta?.rule_sha256 !== localBodyHash;
        if (localChanged) needsSync = true;
        const tplDiff =
          localInfo.managed && localInfo.meta?.template_sha256 !== currentTemplateAgentsHash;
        console.log(
          `AGENTS.local.md: ${localInfo.managed ? '已托管' : '用户自建'} -> ${
            localChanged
              ? '已修改，需运行 sync 同步到 AGENTS.override.md'
              : '已同步到 AGENTS.override.md'
          }${tplDiff ? '（配置包模板有新版，可按需 sync --update-local）' : ''}`,
        );
      }
    } else {
      const ruleChanged = overrideInfo.meta?.rule_sha256 !== currentTemplateAgentsHash;
      if (ruleChanged) needsSync = true;
      console.log(
        `规则模板 (templates/AGENTS.md): ${ruleChanged ? '配置包模板已更新，需运行 sync' : '已是最新'}`,
      );
    }
  }

  if (!implInfo.exists) {
    console.log('.codex/agents/implementer.toml: 不存在');
  } else if (!implInfo.managed) {
    console.log('.codex/agents/implementer.toml: 存在（非本脚本托管，存在冲突）');
  } else {
    const implChanged = implInfo.meta?.template_sha256 !== currentTemplateImplHash;
    if (implChanged) needsSync = true;
    console.log(
      `.codex/agents/implementer.toml: 已托管 -> ${implChanged ? '配置包模板已更新，需运行 sync' : '已是最新'}`,
    );
  }

  if (gitCtx.isGitRepo) {
    const excludeRaw = readNormalizedFile(gitCtx.excludePath);
    const block = parseExcludeBlock(excludeRaw, gitCtx.subDirPosix);
    const expectedRel = ['AGENTS.override.md', '.codex/agents/implementer.toml'];
    if (mode === 'local' && localInfo.exists) {
      expectedRel.push('AGENTS.local.md');
    }
    const expectedEntries = expectedRel.map((rel) => toGitExcludeEntry(gitCtx.subDirPosix, rel));
    const missing = expectedEntries.filter((e) => !block.entries.includes(e));

    if (!block.found) {
      console.log(`Git 本地忽略 (${gitCtx.excludePath}): 未配置本脚本忽略块`);
    } else if (missing.length > 0 && overrideInfo.managed) {
      console.log(`Git 本地忽略 (${gitCtx.excludePath}): 缺少条目 ${missing.join(', ')}`);
    } else {
      console.log(`Git 本地忽略 (${gitCtx.excludePath}): 已配置 (${block.entries.join(', ')})`);
    }

    const hookStatus = inspectHooksStatus(gitCtx, targetDir);
    if (!hookStatus.supported) {
      console.log(
        `Git 自动同步 Hook: 未启用（${hookStatus.reason}，为避免污染仓库 Hook 不会自动写入）`,
      );
    } else if (hookStatus.installed.length === 0) {
      console.log('Git 自动同步 Hook: 未挂载（可运行 install/sync --with-hooks 启用）');
    } else if (hookStatus.missing.length > 0) {
      console.log(
        `Git 自动同步 Hook: 部分挂载 (已挂载: ${hookStatus.installed.join(', ')}; 缺少: ${hookStatus.missing.join(', ')})`,
      );
    } else if (hookStatus.outdated.length > 0) {
      console.log(
        `Git 自动同步 Hook: 已挂载但配置已过期 (${hookStatus.outdated.join(', ')})，建议运行 sync --with-hooks 刷新`,
      );
    } else {
      console.log(`Git 自动同步 Hook: 已挂载且最新 (${hookStatus.installed.join(', ')})`);
    }

    const tracked = checkTrackedFiles(gitCtx, targetDir, expectedRel);
    if (tracked.length > 0) {
      console.warn(
        `[警告] 以下目标文件已被 Git 跟踪（默认写入会被严格保护拦截，需清理跟踪或使用 --force）: ${tracked.join(', ')}`,
      );
    }
  }

  if (needsSync) {
    console.log('\n[建议] 检测到内容变化，请运行 sync 命令重新同步。');
  }

  const healthy = overrideInfo.managed && implInfo.managed;
  return { healthy, needsSync };
}

function cmdUninstall(targetDir, flags) {
  const paths = getTargetPaths(targetDir);
  const gitCtx = inspectGitContext(targetDir);
  const prefix = flags.dryRun ? '[预览] ' : '';

  const overrideInfo = parseManagedOverride(readNormalizedFile(paths.overrideAgents));
  const localInfo = parseManagedLocal(readNormalizedFile(paths.localAgents));
  const implInfo = parseManagedToml(readNormalizedFile(paths.implementerToml));

  const trackedSet = new Set(
    checkTrackedFiles(gitCtx, targetDir, [
      'AGENTS.override.md',
      'AGENTS.local.md',
      '.codex/agents/implementer.toml',
    ]),
  );

  const actions = [];
  let keepLocalInExclude = false;

  if (overrideInfo.exists) {
    if (!overrideInfo.managed) {
      actions.push('[跳过] AGENTS.override.md 非本脚本托管，未删除');
    } else if (trackedSet.has('AGENTS.override.md') && !flags.force) {
      actions.push(
        '[跳过] AGENTS.override.md 已被 Git 跟踪，默认不删除以免污染工作区（如需删除请追加 --force）',
      );
    } else {
      if (!flags.dryRun) fs.unlinkSync(paths.overrideAgents);
      actions.push(`${prefix}删除受托管的 AGENTS.override.md`);
    }
  }

  if (implInfo.exists) {
    if (!implInfo.managed) {
      actions.push('[跳过] .codex/agents/implementer.toml 非本脚本托管，未删除');
    } else if (trackedSet.has('.codex/agents/implementer.toml') && !flags.force) {
      actions.push(
        '[跳过] .codex/agents/implementer.toml 已被 Git 跟踪，默认不删除以免污染工作区（如需删除请追加 --force）',
      );
    } else {
      if (!flags.dryRun) fs.unlinkSync(paths.implementerToml);
      actions.push(`${prefix}删除受托管的 .codex/agents/implementer.toml`);
      if (removeDirIfEmpty(paths.agentsDir, flags.dryRun)) {
        actions.push(`${prefix}清理空目录 .codex/agents/`);
      }
      if (removeDirIfEmpty(paths.codexDir, flags.dryRun)) {
        actions.push(`${prefix}清理空目录 .codex/`);
      }
    }
  }

  if (localInfo.exists) {
    if (flags.keepLocal) {
      keepLocalInExclude = true;
      actions.push('[保留] 已按 --keep-local 保留 AGENTS.local.md');
    } else if (!localInfo.managed) {
      actions.push('[跳过] AGENTS.local.md 非本脚本托管，未删除');
    } else if (trackedSet.has('AGENTS.local.md') && !flags.force) {
      actions.push(
        '[跳过] AGENTS.local.md 已被 Git 跟踪，默认不删除以免污染工作区（如需删除请追加 --force）',
      );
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
  const implRaw = readNormalizedFile(paths.implementerToml);

  const overrideInfo = parseManagedOverride(overrideRaw);
  const localInfo = parseManagedLocal(localRaw);
  const implInfo = parseManagedToml(implRaw);

  if (!overrideInfo.managed && !implInfo.managed) {
    return { state: 'uninstalled', label: '未安装', pruneable: true };
  }

  const mode = overrideInfo.meta?.mode || (localInfo.managed ? 'local' : 'template');
  const currentBaseHash = baseRaw && baseRaw.trim().length > 0 ? sha256(baseRaw.trim()) : 'none';
  const currentTemplateAgentsHash = sha256(templates.agents.trim());
  const currentTemplateImplHash = sha256(templates.implementer.trim());

  let needsSync = false;
  if (!overrideInfo.managed || !implInfo.managed) {
    needsSync = true;
  } else {
    if (overrideInfo.meta?.base_sha256 !== currentBaseHash) needsSync = true;
    if (implInfo.meta?.template_sha256 !== currentTemplateImplHash) needsSync = true;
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

  const state = !overrideInfo.managed || !implInfo.managed
    ? 'partial'
    : needsSync
      ? 'outdated'
      : 'up_to_date';
  const label = state === 'partial' ? '部分安装' : needsSync ? '需同步' : '最新';
  return { state, label, mode, hookLabel, pruneable: false };
}

function cmdList(flags) {
  const templates = loadTemplates();
  const { registryPath, data } = loadRegistry();
  const prefix = flags.dryRun ? '[预览] ' : '';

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
    if (flags.prune && info.pruneable) {
      pruned.push({ item, info });
    } else {
      kept.push(item);
    }
    const extra = info.pruneable ? '' : ` | mode=${info.mode} | ${info.hookLabel}`;
    console.log(`${i + 1}. [${info.label}] ${item.path}${extra}`);
  }

  if (flags.prune) {
    if (pruned.length === 0) {
      console.log('\n[清理] 未发现需要清理的失效条目。');
    } else {
      if (!flags.dryRun) {
        saveRegistry(registryPath, { version: 1, projects: kept });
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

  for (let i = 0; i < data.projects.length; i += 1) {
    const targetPath = data.projects[i].path;
    console.log(`\n[${i + 1}/${data.projects.length}] ${targetPath}`);
    try {
      const targetDir = validateTargetDir(targetPath);
      const res = cmdSync(targetDir, { ...flags, _batch: true });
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
  const { command, target, flags } = parseArgs(process.argv.slice(2));
  if (flags.help || !command || command === 'help') {
    console.log(USAGE);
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
