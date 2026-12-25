// One-way cleanup of v1/v2. No project install, hook creation or registration.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { checkDirectory, hash, normalize, Plan, read, roles, roleVersion } from './files.mjs';

export function registryPath(home) {
  return path.resolve(process.env.CODEX_KIT_REGISTRY?.trim() || path.join(home, 'codex-kit-projects.json'));
}

function loadRegistry(raw, file) {
  if (raw === null) return null;
  let data;
  try {
    data = JSON.parse(normalize(raw));
  } catch {
    throw new Error('旧版清单不是有效的 JSON，已保留 ' + file);
  }
  if (![1, 2].includes(data?.version) || !Array.isArray(data.projects) ||
      data.projects.some(item => typeof item?.path !== 'string' || !path.isAbsolute(item.path)) ||
      Object.keys(data).some(key => !['version', 'projects'].includes(key))) {
    throw new Error('无法识别旧版清单，已保留 ' + file);
  }
  return data;
}

// Verify both sections using the hashes of the old rendered file. The project's
// own AGENTS.md may have changed after the last sync and is never rewritten.
function managedMarkdown(file, raw, local) {
  const text = normalize(raw ?? '');
  if (!text.startsWith('<!-- codex-subagent-kit:managed')) return false;
  if (local) {
    const match = text.match(/^<!-- codex-subagent-kit:managed-local version=[12] template_sha256=([a-f0-9]{64}) -->\n\n([\s\S]+)$/);
    if (match && hash(match[2].trim()) === match[1]) return true;
  } else {
    const header = text.match(/^<!-- codex-subagent-kit:managed version=[12] mode=(?:template|local) [^>\n]*?base_sha256=(none|[a-f0-9]{64}) rule_sha256=([a-f0-9]{64})(?: template_sha256=[a-f0-9]{64})? -->\n\n/);
    if (header) {
      const sections = text.slice(header[0].length).match(/^(?:<!-- codex-subagent-kit:begin-base source="AGENTS\.md" -->\n([\s\S]+?)\n<!-- codex-subagent-kit:end-base -->\n\n---\n\n)?<!-- codex-subagent-kit:begin-kit source="(?:templates\/AGENTS\.md|AGENTS\.local\.md)" -->\n([\s\S]+)\n<!-- codex-subagent-kit:end-kit -->\n?$/);
      if (sections && (sections[1] ? hash(sections[1]) : 'none') === header[1] &&
          hash(sections[2]) === header[2]) return true;
    }
  }
  throw new Error('旧规则内容或标记已改变，已保留 ' + file);
}

function git(dir, ...args) {
  const env = { ...process.env, LC_ALL: 'C' };
  for (const key of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_COMMON_DIR', 'GIT_INDEX_FILE']) delete env[key];
  const result = spawnSync('git', ['-C', dir, ...args], { env, encoding: 'utf8', windowsHide: true });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    if (args[1] === '--show-toplevel' && result.stderr.includes('not a git repository')) return null;
    throw new Error(dir + ' ' + result.stderr.trim());
  }
  return result.stdout.trim();
}

function stripBlock(plan, file, suffix, hook) {
  const text = plan.current(file);
  if (!text) return;
  const tag = 'codex-subagent-kit' + (suffix ? ' (' + suffix + ')' : '');
  const begin = '# >>> ' + tag + ' >>>';
  const end = '# <<< ' + tag + ' <<<';
  const lines = text.match(/[^\n]*\n|[^\n]+$/g);
  const marks = lines.flatMap((line, i) => {
    const value = line.replace(/\r?\n$/, '');
    return value === begin || value === end ? [{ i, value }] : [];
  });
  if (!marks.length) return;
  if (marks.length !== 2 || marks[0].value !== begin || marks[1].value !== end ||
      lines.slice(marks[0].i + 1, marks[1].i).some(line => /^# (>>>|<<<) codex-subagent-kit/.test(line))) {
    throw new Error('旧版标记块不完整或重复，已保留 ' + file);
  }
  const before = lines.slice(0, marks[0].i);
  if (before.length && /^\r?\n$/.test(before.at(-1))) before.pop();
  const next = before.join('') + lines.slice(marks[1].i + 1).join('');
  plan.set(file, text, hook && (!next.trim() || next.trim() === '#!/bin/sh') ? null : next);
}

function cleanGit(plan, dir, candidates) {
  const top = git(dir, 'rev-parse', '--show-toplevel');
  if (!top) return;
  if (candidates.length) {
    const tracked = git(dir, 'ls-files', '--', ...candidates);
    if (tracked) throw new Error('Git 已跟踪以下配置，停止清理 ' + dir + '\n' + tracked);
  }
  const root = fs.realpathSync(top);
  const sub = path.relative(root, dir).split(path.sep).join('/');
  const common = fs.realpathSync(path.resolve(dir, git(dir, 'rev-parse', '--git-common-dir')));
  const gitDir = fs.realpathSync(path.resolve(dir, git(dir, 'rev-parse', '--git-dir')));
  const worktree = common === gitDir ? '' : 'worktree:' + path.basename(root);
  const suffix = [worktree, sub].filter(Boolean).join('/');
  // Old installs skipped custom core.hooksPath. Only inspect the original Git directory.
  const hooks = path.join(common, 'hooks');
  const info = path.join(common, 'info');
  checkDirectory(hooks);
  checkDirectory(info);
  stripBlock(plan, path.join(info, 'exclude'), sub, false);
  for (const name of ['post-merge', 'post-checkout', 'post-rewrite']) {
    stripBlock(plan, path.join(hooks, name), suffix, true);
  }
}

function cleanProject(plan, dir, home) {
  if (dir === home || path.dirname(dir) === dir) throw new Error('无效的旧项目目录 ' + dir);
  console.log('检查旧项目 ' + dir);
  const candidates = [];
  for (const name of ['AGENTS.override.md', 'AGENTS.local.md']) {
    const file = path.join(dir, name);
    const raw = read(file);
    if (managedMarkdown(file, raw, name === 'AGENTS.local.md')) {
      candidates.push(name);
      plan.set(file, raw, null);
    } else if (raw !== null) console.log('保留自定义文件 ' + file);
  }
  const codex = path.join(dir, '.codex');
  const agents = path.join(codex, 'agents');
  checkDirectory(codex);
  checkDirectory(agents);
  for (const name of roles) {
    const file = path.join(agents, name + '.toml');
    const raw = read(file);
    const version = roleVersion(file, name, raw);
    if (version === '1' || version === '2') {
      candidates.push('.codex/agents/' + name + '.toml');
      plan.set(file, raw, null);
      plan.directories.add(agents);
      plan.directories.add(codex);
    } else if (raw !== null) console.log('保留其他角色 ' + file);
  }
  cleanGit(plan, dir, candidates);
}

export function cleanup(home, target, dryRun) {
  const plan = new Plan();
  const file = registryPath(home);
  const raw = read(file);
  const registry = loadRegistry(raw, file);
  const projects = registry?.projects ?? [];
  const all = target === '--all';
  const targets = all ? projects.map(item => item.path) : [target];
  const accessible = new Set();
  const handled = new Set();
  const missing = [];
  const key = dir => process.platform === 'win32' ? dir.toLowerCase() : dir;
  for (const targetDir of targets) {
    checkDirectory(targetDir);
    let dir;
    try {
      dir = fs.realpathSync(targetDir);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      // Only a directory that is really gone, such as one on a disconnected
      // drive, may be skipped during --all. Its entry and metadata are kept.
      if (!all) throw new Error('旧项目目录不存在 ' + targetDir);
      missing.push(targetDir);
      console.warn('警告：旧项目目录不存在，已跳过并保留清单条目 ' + targetDir);
      continue;
    }
    const dirKey = key(dir);
    handled.add(dirKey);
    handled.add(key(path.resolve(targetDir)));
    if (accessible.has(dirKey)) continue;
    cleanProject(plan, dir, fs.existsSync(home) ? fs.realpathSync(home) : home);
    accessible.add(dirKey);
  }
  const kept = projects.filter(item => !handled.has(key(path.resolve(item.path))));
  // An empty v1/v2 registry has nothing left to recover, so --all retires it.
  // Entries skipped for a missing directory stay untouched unless another entry changed.
  if (raw !== null && (kept.length !== projects.length || (all && !projects.length))) {
    const next = kept.length ? JSON.stringify({ version: registry.version, projects: kept }, null, 2) + '\n' : null;
    plan.set(file, raw, next);
  }
  plan.apply(dryRun);
  console.log((dryRun ? '预览结束，未写入文件。' : '清理检查完成。') +
    '已检查 ' + targets.length + ' 个旧项目，可访问 ' + accessible.size + ' 个，跳过缺失目录 ' + missing.length + ' 个。');
}
