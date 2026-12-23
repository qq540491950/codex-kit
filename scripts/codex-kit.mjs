#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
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

const MD_HEADER_RE = /^<!--\s*codex-subagent-kit:managed\b([^>]*)-->\r?\n?/;
const LOCAL_HEADER_RE = /^<!--\s*codex-subagent-kit:managed-local\b([^>]*)-->\r?\n?/;
const TOML_HEADER_RE = /^#\s*codex-subagent-kit:managed\b([^\r\n]*)\r?\n?/;

const USAGE = `Codex 主代理与子代理配置包管理工具（Node.js 零依赖）

用法:
  node scripts/codex-kit.mjs <command> <target-dir> [options]
  node scripts/codex-kit.mjs <command> --target <target-dir> [options]

命令:
  install    将协作规则与 implementer 角色带入目标项目（不修改原 AGENTS.md）
  sync       当原项目 AGENTS.md、AGENTS.local.md 或本模板更新后重新合成同步
  status     只读检查目标项目的安装状态、同步状态、文件体积与 Git 忽略状态
  uninstall  无痕卸载本脚本托管的文件与 .git/info/exclude 条目

选项:
  -t, --target <dir>   目标项目目录（也可直接作为位置参数传入）
  --with-local         [install] 额外生成可单项目微调的 AGENTS.local.md，并以它作为规则源合成 AGENTS.override.md
  --update-local       [sync] 在 local 模式下，用当前配置包模板覆盖刷新 AGENTS.local.md（会覆盖本地微调）
  --keep-local         [uninstall] 卸载时保留 AGENTS.local.md（及其 exclude 条目）
  --no-exclude         跳过写入 .git/info/exclude
  --dry-run            仅预览将执行的操作，不写入或删除任何文件
  --force              覆盖非本脚本托管的冲突文件（覆盖前自动备份），或在 uninstall 时强制删除已修改的托管 AGENTS.local.md
  -h, --help           显示此帮助信息

示例:
  node scripts/codex-kit.mjs install "D:\\repos\\my-project"
  node scripts/codex-kit.mjs install "D:\\repos\\my-project" --with-local
  node scripts/codex-kit.mjs status "D:\\repos\\my-project"
  node scripts/codex-kit.mjs sync "D:\\repos\\my-project"
  node scripts/codex-kit.mjs uninstall "D:\\repos\\my-project"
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

function writeUtf8NoBom(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, { encoding: 'utf8' });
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
    return { isGitRepo: false, repoRoot: null, excludePath: null, subDirPosix: '' };
  }
  const repoRoot = path.resolve(topRes.stdout);
  const excludeRes = runGit(targetDir, ['rev-parse', '--git-path', 'info/exclude']);
  const excludePath =
    excludeRes.ok && excludeRes.stdout
      ? path.resolve(targetDir, excludeRes.stdout)
      : path.join(repoRoot, '.git', 'info', 'exclude');

  const rel = path.relative(
    fs.existsSync(repoRoot) ? fs.realpathSync(repoRoot) : repoRoot,
    fs.existsSync(targetDir) ? fs.realpathSync(targetDir) : path.resolve(targetDir),
  );
  const subDirPosix =
    rel && rel !== '.' ? rel.split(path.sep).join('/') : '';

  return { isGitRepo: true, repoRoot, excludePath, subDirPosix };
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

function parseExcludeBlock(excludeContent, subDirPosix) {
  if (excludeContent === null) {
    return { found: false, entries: [] };
  }
  const { start, end } = getExcludeMarkers(subDirPosix);
  const lines = excludeContent.split('\n');
  const startIdx = lines.indexOf(start);
  const endIdx = startIdx >= 0 ? lines.indexOf(end, startIdx + 1) : -1;
  if (startIdx < 0 || endIdx < 0) {
    return { found: false, entries: [] };
  }
  const entries = lines
    .slice(startIdx + 1, endIdx)
    .map((line) => line.trim())
    .filter(Boolean);
  return { found: true, entries };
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
    withLocal: false,
    updateLocal: false,
    keepLocal: false,
    noExclude: false,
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
      case '--with-local':
        flags.withLocal = true;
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

function printSizeNotice(overrideContent) {
  const bytes = Buffer.byteLength(overrideContent, 'utf8');
  if (bytes > DEFAULT_MAX_BYTES) {
    console.warn(
      `[警告] AGENTS.override.md 大小为 ${bytes} bytes，超过 Codex 默认上限 ${DEFAULT_MAX_BYTES} bytes (32 KiB)。`,
    );
    console.warn(
      '       请在 ~/.codex/config.toml 中调大 project_doc_max_bytes（例如 project_doc_max_bytes = 65536），否则尾部规则可能被截断。',
    );
  } else {
    console.log(`[体积] AGENTS.override.md: ${bytes} / ${DEFAULT_MAX_BYTES} bytes (正常)`);
  }
}

function applyWritePlan({ targetDir, mode, templates, flags, isSync }) {
  const paths = getTargetPaths(targetDir);
  const gitCtx = inspectGitContext(targetDir);
  const prefix = flags.dryRun ? '[预览] ' : '';

  const baseRaw = readNormalizedFile(paths.baseAgents);
  const overrideRaw = readNormalizedFile(paths.overrideAgents);
  const localRaw = readNormalizedFile(paths.localAgents);
  const implRaw = readNormalizedFile(paths.implementerToml);

  const overrideInfo = parseManagedOverride(overrideRaw);
  const localInfo = parseManagedLocal(localRaw);
  const implInfo = parseManagedToml(implRaw);

  if (overrideInfo.exists && !overrideInfo.managed && !flags.force) {
    throw new Error(
      `目标目录已存在非本脚本托管的 AGENTS.override.md。\n如确认要覆盖（会自动先备份原文件），请追加 --force 重试。`,
    );
  }
  if (implInfo.exists && !implInfo.managed && !flags.force) {
    throw new Error(
      `目标目录已存在非本脚本托管的 .codex/agents/implementer.toml。\n如确认要覆盖（会自动先备份原文件），请追加 --force 重试。`,
    );
  }

  let effectiveRuleText = templates.agents.trim();
  let ruleSourceLabel = 'templates/AGENTS.md';
  let localManagedForExclude = false;
  const actions = [];

  if (mode === 'local') {
    localManagedForExclude = true;
    const expectedLocal = buildLocalFile(templates.agents);

    if (!localInfo.exists) {
      if (!flags.dryRun) {
        writeUtf8NoBom(paths.localAgents, expectedLocal);
      }
      actions.push(`${prefix}写入 AGENTS.local.md（来自模板，可在此项目内自由微调）`);
      effectiveRuleText = templates.agents.trim();
    } else if (isSync && flags.updateLocal) {
      if (!localInfo.managed && !flags.force) {
        throw new Error(
          '目标目录的 AGENTS.local.md 非本脚本托管；使用 --update-local 覆盖它需要同时传入 --force（会自动备份）。',
        );
      }
      if (localRaw !== expectedLocal) {
        if (flags.force || (localInfo.managed && sha256(localInfo.body) !== localInfo.meta?.template_sha256)) {
          const bak = backupFile(paths.localAgents, flags.dryRun);
          actions.push(`${prefix}备份原 AGENTS.local.md -> ${path.basename(bak)}`);
        }
        if (!flags.dryRun) {
          writeUtf8NoBom(paths.localAgents, expectedLocal);
        }
        actions.push(`${prefix}已用最新模板刷新 AGENTS.local.md`);
      }
      effectiveRuleText = templates.agents.trim();
    } else if (!isSync && !localInfo.managed && flags.force) {
      const bak = backupFile(paths.localAgents, flags.dryRun);
      actions.push(`${prefix}备份非托管 AGENTS.local.md -> ${path.basename(bak)}`);
      if (!flags.dryRun) {
        writeUtf8NoBom(paths.localAgents, expectedLocal);
      }
      actions.push(`${prefix}覆盖写入 AGENTS.local.md`);
      effectiveRuleText = templates.agents.trim();
    } else {
      effectiveRuleText = localInfo.body;
      actions.push(`${prefix}复用目标项目现有的 AGENTS.local.md 作为本地规则源`);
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
  }

  if (implInfo.exists && !implInfo.managed && flags.force) {
    const bak = backupFile(paths.implementerToml, flags.dryRun);
    actions.push(`${prefix}备份非托管 .codex/agents/implementer.toml -> ${path.basename(bak)}`);
  }
  if (implRaw !== nextImpl) {
    if (!flags.dryRun) {
      writeUtf8NoBom(paths.implementerToml, nextImpl);
    }
    actions.push(`${prefix}${implInfo.exists ? '更新' : '写入'} .codex/agents/implementer.toml`);
  }

  const managedRelFiles = ['AGENTS.override.md', '.codex/agents/implementer.toml'];
  if (localManagedForExclude) {
    managedRelFiles.push('AGENTS.local.md');
  }

  if (!flags.noExclude) {
    const excludeEntries = managedRelFiles.map((rel) =>
      toGitExcludeEntry(gitCtx.subDirPosix, rel),
    );
    const excludeRes = updateGitExclude(gitCtx, excludeEntries, flags.dryRun);
    if (excludeRes.skipped) {
      actions.push(`[提示] ${excludeRes.reason}，已跳过更新 .git/info/exclude`);
    } else if (excludeRes.changed) {
      actions.push(`${prefix}更新 Git 本地忽略文件: ${excludeRes.path}`);
    }
  } else {
    actions.push('[提示] 已按 --no-exclude 跳过更新 .git/info/exclude');
  }

  const tracked = checkTrackedFiles(gitCtx, targetDir, managedRelFiles);

  console.log(`目标项目: ${targetDir}`);
  console.log(`协作模式: ${mode === 'local' ? 'local (AGENTS.md + AGENTS.local.md -> AGENTS.override.md)' : 'template (AGENTS.md + 模板 -> AGENTS.override.md)'}`);

  if (actions.length === 0) {
    console.log('[完成] 所有托管文件与忽略配置均已是最新，无需改动。');
  } else {
    for (const act of actions) {
      console.log(`- ${act}`);
    }
  }

  printSizeNotice(nextOverride);

  if (tracked.length > 0) {
    console.warn(
      `[警告] 以下文件已被该仓库 Git 跟踪，.git/info/exclude 不会隐藏它们的变更: ${tracked.join(', ')}`,
    );
  }

  if (!flags.dryRun) {
    console.log('\n[下一步] 请在 Codex Desktop / IDE 中重新打开或新开会话，使 AGENTS.override.md 与 implementer 角色生效。');
  }
}

function cmdInstall(targetDir, flags) {
  const templates = loadTemplates();
  const overrideInfo = parseManagedOverride(readNormalizedFile(getTargetPaths(targetDir).overrideAgents));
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
    throw new Error(
      '目标项目尚未通过本脚本安装（未检测到托管标记）。请先运行 install 命令。',
    );
  }

  const mode =
    overrideInfo.meta?.mode === 'local' || (flags.withLocal && fs.existsSync(paths.localAgents))
      ? 'local'
      : 'template';

  applyWritePlan({ targetDir, mode, templates, flags, isSync: true });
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
    `Git 仓库: ${gitCtx.isGitRepo ? `是 (根目录: ${gitCtx.repoRoot}${gitCtx.subDirPosix ? `, 子目录: ${gitCtx.subDirPosix}` : ''})` : '否'}`,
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

  // 原 AGENTS.md 状态
  if (currentBaseHash === 'none') {
    console.log('原 AGENTS.md: 不存在（或为空）');
  } else if (overrideInfo.managed) {
    const baseChanged = overrideInfo.meta?.base_sha256 !== currentBaseHash;
    if (baseChanged) needsSync = true;
    console.log(
      `原 AGENTS.md: 存在 (sha256=${shortSha(currentBaseHash)}) -> ${baseChanged ? '已变更，需运行 sync 重新合成' : '已同步'}`,
    );
  } else {
    console.log(`原 AGENTS.md: 存在 (sha256=${shortSha(currentBaseHash)})`);
  }

  // AGENTS.override.md 状态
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
        const tplDiff = localInfo.managed && localInfo.meta?.template_sha256 !== currentTemplateAgentsHash;
        console.log(
          `AGENTS.local.md: ${localInfo.managed ? '已托管' : '用户自建'} -> ${localChanged ? '已修改，需运行 sync 同步到 AGENTS.override.md' : '已同步到 AGENTS.override.md'}${tplDiff ? '（配置包模板有新版，可按需 sync --update-local）' : ''}`,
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

  // implementer.toml 状态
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

  // Git exclude 状态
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

    const tracked = checkTrackedFiles(gitCtx, targetDir, expectedRel);
    if (tracked.length > 0) {
      console.warn(`[警告] 以下目标文件已被 Git 跟踪: ${tracked.join(', ')}`);
    }
  }

  if (needsSync) {
    console.log('\n[建议] 检测到内容变化，请运行 sync 命令重新同步。');
  }
}

function cmdUninstall(targetDir, flags) {
  const paths = getTargetPaths(targetDir);
  const gitCtx = inspectGitContext(targetDir);
  const prefix = flags.dryRun ? '[预览] ' : '';

  const overrideInfo = parseManagedOverride(readNormalizedFile(paths.overrideAgents));
  const localInfo = parseManagedLocal(readNormalizedFile(paths.localAgents));
  const implInfo = parseManagedToml(readNormalizedFile(paths.implementerToml));

  const actions = [];
  let keepLocalInExclude = false;

  if (overrideInfo.exists) {
    if (overrideInfo.managed) {
      if (!flags.dryRun) fs.unlinkSync(paths.overrideAgents);
      actions.push(`${prefix}删除受托管的 AGENTS.override.md`);
    } else {
      actions.push('[跳过] AGENTS.override.md 非本脚本托管，未删除');
    }
  }

  if (implInfo.exists) {
    if (implInfo.managed) {
      if (!flags.dryRun) fs.unlinkSync(paths.implementerToml);
      actions.push(`${prefix}删除受托管的 .codex/agents/implementer.toml`);
      if (removeDirIfEmpty(paths.agentsDir, flags.dryRun)) {
        actions.push(`${prefix}清理空目录 .codex/agents/`);
      }
      if (removeDirIfEmpty(paths.codexDir, flags.dryRun)) {
        actions.push(`${prefix}清理空目录 .codex/`);
      }
    } else {
      actions.push('[跳过] .codex/agents/implementer.toml 非本脚本托管，未删除');
    }
  }

  if (localInfo.exists) {
    if (flags.keepLocal) {
      keepLocalInExclude = true;
      actions.push('[保留] 已按 --keep-local 保留 AGENTS.local.md');
    } else if (!localInfo.managed) {
      actions.push('[跳过] AGENTS.local.md 非本脚本托管，未删除');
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

  console.log(`目标项目: ${targetDir}`);
  if (actions.length === 0) {
    console.log('[完成] 目标项目没有本脚本托管的残留文件或忽略配置。');
  } else {
    for (const act of actions) {
      console.log(`- ${act}`);
    }
  }
}

function main() {
  const { command, target, flags } = parseArgs(process.argv.slice(2));
  if (flags.help || !command || command === 'help') {
    console.log(USAGE);
    return;
  }

  const validCommands = new Set(['install', 'sync', 'status', 'uninstall']);
  if (!validCommands.has(command)) {
    throw new Error(`未知命令: ${command}\n使用 --help 查看支持的命令。`);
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