import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { hash, roles } from '../scripts/files.mjs';
import toml from '../scripts/vendor/smol-toml/dist/index.cjs';

const cli = fileURLToPath(new URL('../scripts/codex-kit.mjs', import.meta.url));
const read = file => fs.readFileSync(file, 'utf8');
const write = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-kit-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const project = path.join(root, '业务 仓库');
  const home = path.join(root, '用户 配置');
  const rules = path.join(home, 'AGENTS.md');
  const registry = path.join(home, 'codex-kit-projects.json');
  const role = name => path.join(home, 'agents', name + '.toml');
  fs.mkdirSync(project);
  const env = { ...process.env, CODEX_HOME: home, CODEX_KIT_REGISTRY: registry };
  for (const key of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_COMMON_DIR', 'GIT_INDEX_FILE']) delete env[key];
  const options = { env, windowsHide: true, cwd: project, encoding: 'utf8' };
  function run(code, ...args) {
    const result = spawnSync(process.execPath, [cli, ...args], options);
    assert.equal(result.status, code, result.stderr + result.stdout);
    return result.stdout + result.stderr;
  }
  const git = (...args) => execFileSync('git', args, options);
  return { root, project, home, rules, role, registry, git,
    ok: (...args) => run(0, ...args), fail: (...args) => run(1, ...args) };
}

test('global lifecycle leaves cwd untouched and repeated sync does not write', t => {
  const { project, home, rules, registry, role, ok, fail } = fixture(t);
  const original = path.join(project, 'AGENTS.md');
  write(original, '项目业务要求');
  assert.match(ok('status'), /未安装/);
  ok('install', '--dry-run');
  fail('install', '.', '--with-hooks');
  fail('uninstall', project);
  fail('sync', '--all');
  assert.ok(!fs.existsSync(home));
  ok('install');
  assert.match(read(rules), /全局代理协作规则/);
  for (const name of roles) {
    assert.ok(read(role(name)).includes('name = "' + name + '"'));
    assert.doesNotMatch(read(role(name)), /^\s*model\w*\s*=/m);
  }
  assert.match(ok('status'), /完整且最新/);
  assert.match(ok('sync'), /无需修改/);
  assert.match(ok('install'), /无需修改/);
  fs.unlinkSync(role('tester'));
  assert.match(fail('status'), /不完整/);
  ok('sync');
  assert.match(ok('status'), /完整且最新/);
  ok('uninstall', '--dry-run');
  assert.ok(fs.existsSync(rules));
  ok('uninstall');
  ok('uninstall');
  assert.ok(!fs.existsSync(rules) && !fs.existsSync(registry));
  assert.deepEqual(fs.readdirSync(project), ['AGENTS.md']);
  assert.equal(read(original), '项目业务要求');
});

test('round-trip personal rules, custom roles and provider config byte for byte', t => {
  const { home, rules, role, ok } = fixture(t);
  const config = path.join(home, 'config.toml');
  write(config, '# keep\r\n');
  write(role('custom'), '# personal');
  for (const text of ['', '\uFEFF# 我的要求\r\n保留尾部空格  ', '规则\n', '无换行']) {
    write(rules, text);
    ok('install');
    ok('sync');
    assert.equal(read(rules).match(/:begin-global/g).length, 1);
    ok('uninstall');
    assert.equal(read(rules), text);
  }
  assert.equal(read(config), '# keep\r\n');
  assert.equal(read(role('custom')), '# personal');
});

test('preflight blocks a global override, role collision or edited managed data', t => {
  const { home, rules, role, ok, fail } = fixture(t);
  const override = path.join(home, 'AGENTS.override.md');
  write(override, '# own override');
  fail('install');
  assert.ok(!fs.existsSync(rules));
  fs.unlinkSync(override);
  write(role('tester'), '# custom tester');
  fail('install');
  assert.ok(!fs.existsSync(role('implementer')) && !fs.existsSync(rules));
  assert.equal(read(role('tester')), '# custom tester');
  fs.unlinkSync(role('tester'));
  ok('install');
  const original = read(rules);
  write(rules, original.replace('全局代理', '我的代理'));
  fail('sync');
  fail('uninstall');
  assert.ok(fs.existsSync(role('researcher')));
  write(rules, original + original);
  fail('install');
  write(rules, original);
  fs.appendFileSync(role('tester'), '# local edit');
  fail('sync');
  fail('uninstall');
  assert.equal(read(rules), original);
});

const block = body => '# >>> codex-subagent-kit >>>\n' + body + '\n# <<< codex-subagent-kit <<<\n';
const oldRole = '# codex-subagent-kit:managed version=1 template_sha256=' + hash('old') + '\n\nold\n';
const oldOverride = '<!-- codex-subagent-kit:managed version=2 mode=template agents_scope=global roles=researcher,implementer,tester base_sha256=' +
  hash('业务') + ' rule_sha256=' + hash('old') + ' -->\n\n' +
  '<!-- codex-subagent-kit:begin-base source="AGENTS.md" -->\n业务\n<!-- codex-subagent-kit:end-base -->\n\n---\n\n' +
  '<!-- codex-subagent-kit:begin-kit source="templates/AGENTS.md" -->\nold\n<!-- codex-subagent-kit:end-kit -->\n';

test('cleanup removes only v1/v2 artifacts, mixed hooks and old registry, preserving global install', t => {
  const { root, project, registry, git, ok } = fixture(t);
  git('init', '-q');
  const second = path.join(root, '非 Git');
  const old = path.join(second, '.codex', 'agents', 'implementer.toml');
  const custom = path.join(second, '.codex', 'agents', 'other.toml');
  const base = path.join(project, 'AGENTS.md');
  const override = path.join(project, 'AGENTS.override.md');
  const hook = path.join(project, '.git', 'hooks', 'post-merge');
  const owned = path.join(project, '.git', 'hooks', 'post-checkout');
  const exclude = path.join(project, '.git', 'info', 'exclude');
  write(override, oldOverride);
  write(base, '业务已更新');
  write(old, oldRole);
  write(custom, '# custom');
  write(hook, '#!/bin/sh\necho keep\n\n' + block('echo old') + 'echo after\n');
  write(owned, '#!/bin/sh\n\n' + block('echo old'));
  write(exclude, '/my-file\n\n' + block('/AGENTS.override.md'));
  write(registry, JSON.stringify({ version: 2, projects: [{ path: project }, { path: second }] }));
  ok('install');
  ok('cleanup', '--all', '--dry-run');
  assert.equal(read(override), oldOverride);
  assert.equal(read(old), oldRole);
  ok('cleanup', '--all');
  assert.equal(read(hook), '#!/bin/sh\necho keep\necho after\n');
  assert.equal(read(exclude), '/my-file\n');
  assert.equal(read(base), '业务已更新');
  assert.equal(read(custom), '# custom');
  for (const file of [registry, override, owned, old]) assert.ok(!fs.existsSync(file));
  assert.match(ok('status'), /完整且最新/);
  assert.match(ok('cleanup', '--all'), /无需修改/);
});

test('cleanup preserves hand edits, tracked files, custom configuration and malformed hook blocks', t => {
  const { project, git, ok, fail } = fixture(t);
  git('init', '-q');
  const override = path.join(project, 'AGENTS.override.md');
  const local = path.join(project, 'AGENTS.local.md');
  const hook = path.join(project, '.git', 'hooks', 'post-merge');
  write(override, oldOverride + '我的改动');
  fail('cleanup', project);
  write(override, oldOverride);
  write(local, '<!-- codex-subagent-kit:managed-local version=1 template_sha256=' + hash('old') + ' -->\n\nedited\n');
  fail('cleanup', project);
  write(local, '私有规则');
  write(hook, '# >>> codex-subagent-kit >>>\n');
  fail('cleanup', project);
  assert.equal(read(override), oldOverride);
  write(hook, 'echo custom\n');
  git('add', '-f', '--', 'AGENTS.override.md');
  fail('cleanup', project);
  assert.equal(read(override), oldOverride);
  write(override, '自定义');
  ok('cleanup', project);
  assert.equal(read(local), '私有规则');
  assert.equal(read(override), '自定义');
  assert.equal(read(hook), 'echo custom\n');
});

const templateText = (...parts) =>
  read(fileURLToPath(new URL('../templates/' + parts.join('/'), import.meta.url))).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
const newRole = (name, body = templateText('.codex', 'agents', name + '.toml')) =>
  '# codex-subagent-kit:managed version=3 role=' + name + ' template_sha256=' + hash(body) + '\n\n' + body + '\n';
const globalBlock = (body, { keep = '1', eol = '\n' } = {}) =>
  ['<!-- codex-subagent-kit:begin-global version=3 keep=' + keep + ' template_sha256=' + hash(body) + ' -->',
    body, '<!-- codex-subagent-kit:end-global -->', ''].join('\n').replaceAll('\n', eol);
const oldV2Role = (name, body) =>
  '# codex-subagent-kit:managed version=2 role=' + name + ' template_sha256=' + hash(body) + '\n\n' + body + '\n';

const assertIncludes = (text, fragments, label) => {
  for (const fragment of fragments) {
    assert.ok(text.includes(fragment), `${label} is missing: ${fragment}`);
  }
};

test('runtime templates stay within explicit UTF-8 byte budgets', () => {
  // These are deliberate maintenance budgets, with room for small rule updates.
  // Measure LF with one trailing newline, independent of checkout settings and managed headers.
  const budgets = {
    'AGENTS.md': 8192,
    '.codex/agents/researcher.toml': 2048,
    '.codex/agents/implementer.toml': 2048,
    '.codex/agents/tester.toml': 2048,
  };
  for (const [file, maxBytes] of Object.entries(budgets)) {
    const actual = Buffer.byteLength(templateText(file) + '\n');
    assert.ok(actual <= maxBytes, `${file}: ${actual} bytes exceeds ${maxBytes}`);
  }
});

test('Git keeps repository guidance and templates visible and ignores only the root handoff file', t => {
  const { project, git } = fixture(t);
  git('init', '-q');
  write(path.join(project, '.gitignore'), read(new URL('../.gitignore', import.meta.url)));
  const visible = ['AGENTS.md', 'templates/AGENTS.md', 'docs/HANDOFF.md',
    ...roles.map(role => 'templates/.codex/agents/' + role + '.toml')];
  const ignored = git('-c', 'core.excludesFile=', 'check-ignore', '--no-index', '--', 'HANDOFF.md', ...visible);
  assert.equal(ignored.trim(), 'HANDOFF.md');
});

test('installed instructions retain review, evidence and role boundaries', t => {
  const { home, rules, role, ok } = fixture(t);
  const config = path.join(home, 'config.toml');
  const customWindow = 'model_context_window = 196608\r\nmodel_auto_compact_token_limit = 160000\r\n';
  write(config, customWindow);
  ok('install');
  assert.equal(read(config), customWindow);
  const globalRules = read(rules);
  assertIncludes(globalRules, [
    '窗口 70%，或连续 2 轮无实质进展',
    '派单写清目标、定位（文件:行号/符号）、契约',
    '有独立工作才继续推进，没有可推进事项时收束当前回合并返回或结束当前子任务',
    '收到新通知再继续，不机械轮询，不做无界等待',
    '再次失败先核对根因和新增证据',
    '没有新证据或重复同一失败时停止盲试',
    '不以固定次数强制继续',
    '复用可见且仍有效的信息',
    '工具调用先限路径、符号或段落',
    '原始退出码及失败/跳过/超时/截断',
    '亲审本次全部实际 diff 与新增文件（含未跟踪）',
    '返工仅复用确认未变的已审部分',
    '不得暂存、提交或推送',
  ], 'global instructions');
  assert.doesNotMatch(globalRules, /阻塞等待|第三次/);

  // Check the effective TOML values, not text that could appear in a comment.
  const agent = name => toml.parse(read(role(name)));
  const researcher = agent('researcher');
  const implementer = agent('implementer');
  const tester = agent('tester');
  assert.equal(researcher.sandbox_mode, 'read-only');
  const roleContracts = {
    researcher: [
      '从已知符号/文件:行号追踪待证问题',
      '区分已有结论与自行核实的证据',
      '精确 文件:行号 与简短要点',
    ],
    implementer: [
      '依据定位和契约定向读实现与关联接口',
      '实际命令与结果摘要（证据及失败/跳过/超时/截断按全局规则保留）',
      '实际 diff 与新增文件',
    ],
    tester: [
      '按被测行为定位用例',
      '优先查看失败上下文',
      '覆盖边界/异常/并发/回归',
      '不 mock 核心逻辑或弱化断言',
      '不修改业务源码',
      '实际命令与通过/失败统计（证据及超时/截断按全局规则保留）',
    ],
  };
  for (const { name, developer_instructions: instructions } of [researcher, implementer, tester]) {
    assertIncludes(instructions, ['不再派发子任务', ...roleContracts[name]], `${name} instructions`);
    assert.doesNotMatch(instructions, /窗口 70%|连续 2 轮/, `${name} repeats global context rule`);
    assert.doesNotMatch(instructions, /git\s+(?:add|commit|push)/i, `${name} repeats global Git prohibition`);
    assert.doesNotMatch(instructions, /暂存/, `${name} repeats global staging rule`);
    assert.doesNotMatch(instructions, /验收/, `${name} repeats global acceptance declaration rule`);
    assert.doesNotMatch(instructions, /原始退出码/, `${name} repeats global exit-code rule`);
  }
  assert.match(implementer.developer_instructions, /按全局规则保留/);
  assert.match(tester.developer_instructions, /按全局规则保留/);
});

test('task routing no longer uses file count as a gate and retains mandatory roles', () => {
  const rules = templateText('AGENTS.md');
  const lines = rules.split('\n');
  const tier = level => {
    const entries = lines.filter(line => line.startsWith(`- **${level}`));
    assert.equal(entries.length, 1, `expected one routing rule for ${level}`);
    return entries[0];
  };
  const small = tier('S');
  const medium = tier('M');
  const large = tier('L');
  assertIncludes(small, ['风险低', '多文件机械修改', '主代理默认不派单'], 'S routing');
  assertIncludes(medium, ['1–2 个活跃子代理', '`researcher`', '`tester`'], 'M routing');
  const mediumLarge = lines.find(line => line.includes('M/L'));
  assert.ok(mediumLarge, 'missing M/L routing rule');
  assertIncludes(mediumLarge, ['M/L', '`implementer`', '返工', '主代理不接管'], 'M/L routing');
  assertIncludes(large, ['单文件涉及底层内存或并发风险', '`researcher`', '`implementer`', '`tester`', '独立回归'], 'L routing');
  const sources = {
    'templates/AGENTS.md': rules,
    'README.md': read(new URL('../README.md', import.meta.url)),
    'docs/guide.md': read(new URL('../docs/guide.md', import.meta.url)),
  };
  for (const [file, text] of Object.entries(sources)) {
    const stale = text.match(/S[^\n（]*（1[–-]2\s*个?文件/);
    assert.ok(!stale, `${file}: stale S file cap: ${stale?.[0]}`);
    assert.match(text, /文件数仅供参考/);
  }
});

test('coordination, evidence reuse and repeated defects have separate safeguards', () => {
  const lines = templateText('AGENTS.md').split('\n');
  const rule = pattern => lines.find(line => pattern.test(line));
  const coordination = rule(/在途任务/);
  assert.match(coordination, /合并.*在途任务.*不重复派发/);
  assert.match(coordination, /有独立工作才继续推进/);
  assert.match(coordination, /没有可推进事项时收束当前回合并返回或结束当前子任务/);
  assert.match(coordination, /收到新通知再继续/);
  assert.match(coordination, /不机械轮询.*不做无界等待/);
  assert.match(rule(/在线/), /在线.*复验.*关闭/);
  assert.match(rule(/失联/), /不恢复.*在途写入/);

  const reuse = rule(/复用测试结果/);
  assert.match(reuse, /代码.*依赖.*环境.*参数.*覆盖.*成功.*证据/);
  assert.match(reuse, /超时.*不复用.*强制.*高风险.*独立回归/);
  assert.match(rule(/连接失败/), /最多重试 1 次/);

  const failure = rule(/首次按证据修复/);
  assert.ok(failure, 'missing evidence-triggered failure rule');
  assert.match(failure, /再次失败先核对根因.*新增证据/);
  assert.match(failure, /没有新证据或重复同一失败时停止盲试/);
  assert.match(failure, /由主代理收束或调整方案/);
  assert.match(failure, /有新证据时再决定返工或拆分/);
  assert.match(failure, /不以固定次数强制继续/);
  assert.doesNotMatch(failure, /第三次|不因次数放弃/);

  const guide = read(new URL('../docs/guide.md', import.meta.url));
  const readme = read(new URL('../README.md', import.meta.url));
  assert.match(guide, /有独立工作才继续推进，没有可推进事项时收束当前回合并返回或结束当前子任务/);
  assert.match(guide, /没有新证据或重复同一失败时停止盲试/);
  assert.match(guide, /不以固定次数强制继续/);
  assert.match(readme, /有独立工作才继续推进，没有可推进事项时收束当前回合并返回或结束当前子任务/);
  assert.match(readme, /收到新通知再继续，不机械轮询，不做无界等待/);
  assert.match(readme, /同一业务缺陷首次按证据修复/);
  assert.match(readme, /再次失败先核对根因和新增证据/);
  assert.match(readme, /没有新证据或重复同一失败时停止盲试/);
  assert.match(readme, /不以固定次数强制继续/);
  for (const [file, text] of Object.entries({
    'templates/AGENTS.md': lines.join('\n'),
    'docs/guide.md': guide,
    'README.md': readme,
  })) {
    assert.doesNotMatch(text, /阻塞等待/, `${file}: unbounded blocking wait remains`);
    assert.doesNotMatch(text, /第三次/, `${file}: fixed third-attempt rule remains`);
  }
});

test('global install upgrades existing v2 and v1 roles to v3 and refuses edited legacy roles', t => {
  const { rules, role, ok, fail } = fixture(t);
  const v1 = '# codex-subagent-kit:managed version=1 template_sha256=' + hash('旧 v1 implementer') + '\n\n旧 v1 implementer\n';
  write(role('researcher'), oldV2Role('researcher', '旧 researcher 规则'));
  write(role('implementer'), v1);
  write(role('tester'), oldV2Role('tester', '旧 tester 规则'));
  const status = fail('status');
  assert.match(status, /researcher\.toml\s+需要同步/);
  assert.match(status, /implementer\.toml\s+需要同步/);
  assert.match(status, /tester\.toml\s+需要同步/);
  ok('install', '--dry-run');
  assert.equal(read(role('researcher')), oldV2Role('researcher', '旧 researcher 规则'));
  assert.equal(read(role('implementer')), v1);
  assert.ok(!fs.existsSync(rules));
  ok('install');
  for (const name of roles) assert.equal(read(role(name)), newRole(name));
  assert.match(ok('status'), /完整且最新/);

  fs.unlinkSync(rules);
  write(role('researcher'), oldV2Role('researcher', '旧 researcher 规则').replace('旧 researcher 规则', '已被手动改动'));
  assert.match(fail('install'), /角色已被修改或标记异常/);
  assert.ok(!fs.existsSync(rules));
  assert.equal(read(role('implementer')), newRole('implementer'));
  assert.equal(read(role('tester')), newRole('tester'));
});

test('install replaces a stale managed block while preserving fragments, BOM and CRLF', t => {
  const { rules, ok, fail } = fixture(t);
  const prefix = '\uFEFF前置用户片段\r\n\r\n';
  const suffix = '后置用户片段\r\n';
  const oldBlock = globalBlock('旧版 v3 规则\n第二行', { eol: '\r\n' });
  write(rules, prefix + oldBlock + suffix);
  const before = read(rules);
  assert.match(fail('status'), /AGENTS\.md\s+需要同步/);
  ok('install', '--dry-run');
  assert.equal(read(rules), before);
  ok('install');
  const next = read(rules);
  assert.ok(next.startsWith(prefix));
  assert.ok(next.endsWith(suffix));
  assert.equal(next.match(/:begin-global/g).length, 1);
  assert.equal(next.match(/:end-global/g).length, 1);
  assert.ok(next.includes(globalBlock(templateText('AGENTS.md'), { keep: '1', eol: '\r\n' })));
  assert.doesNotMatch(next.replaceAll('\r\n', ''), /\n/);
  assert.match(ok('status'), /完整且最新/);
  ok('uninstall');
  assert.equal(read(rules), prefix + suffix);
});

test('personal rules appended after an installed-empty file survive reinstall and uninstall', t => {
  const { rules, ok } = fixture(t);
  ok('install');
  const installed = globalBlock(templateText('AGENTS.md'), { keep: '0' });
  assert.equal(read(rules), installed);
  fs.appendFileSync(rules, '我的补充规则\n');
  ok('install');
  assert.equal(read(rules), installed + '我的补充规则\n');
  assert.match(ok('status'), /完整且最新/);
  ok('uninstall');
  assert.equal(read(rules), '我的补充规则\n');
});

test('single-project cleanup updates only its registry entry and leaves other projects alone', t => {
  const { root, project, registry, git, ok } = fixture(t);
  git('init', '-q');
  const second = path.join(root, '另一个 旧项目');
  const stranger = path.join(root, '不在 清单');
  const override = path.join(project, 'AGENTS.override.md');
  const hook = path.join(project, '.git', 'hooks', 'post-merge');
  const secondOverride = path.join(second, 'AGENTS.override.md');
  const strangerOverride = path.join(stranger, 'AGENTS.override.md');
  write(override, oldOverride);
  write(hook, '#!/bin/sh\n' + block('echo old') + 'echo keep\n');
  write(secondOverride, oldOverride);
  write(strangerOverride, oldOverride);
  write(registry, JSON.stringify({ version: 2, projects: [{ path: project }, { path: second, label: '保留' }] }, null, 2));
  ok('cleanup', '.');
  assert.ok(!fs.existsSync(override));
  assert.equal(read(hook), '#!/bin/sh\necho keep\n');
  assert.deepEqual(JSON.parse(read(registry)), { version: 2, projects: [{ path: second, label: '保留' }] });
  assert.equal(read(secondOverride), oldOverride);
  assert.equal(read(strangerOverride), oldOverride);

  const keptRegistry = read(registry);
  ok('cleanup', stranger);
  assert.ok(!fs.existsSync(strangerOverride));
  assert.equal(read(registry), keptRegistry);
  assert.equal(read(secondOverride), oldOverride);
  ok('cleanup', second);
  assert.ok(!fs.existsSync(secondOverride));
  assert.ok(!fs.existsSync(registry));
});

test('cleanup --all stops without touching any project when one entry conflicts', t => {
  const { root, project, registry, git, ok, fail } = fixture(t);
  git('init', '-q');
  const second = path.join(root, '冲突 项目');
  const override = path.join(project, 'AGENTS.override.md');
  const role = path.join(project, '.codex', 'agents', 'tester.toml');
  const hook = path.join(project, '.git', 'hooks', 'post-merge');
  const conflictOverride = path.join(second, 'AGENTS.override.md');
  write(override, oldOverride);
  write(role, oldV2Role('tester', 'old'));
  write(hook, '#!/bin/sh\n' + block('echo old'));
  write(conflictOverride, oldOverride + '我的改动');
  const entries = JSON.stringify({ version: 2, projects: [{ path: project }, { path: second }] }, null, 2) + '\n';
  write(registry, entries);
  const files = [override, role, hook, conflictOverride, registry];
  const before = files.map(read);
  assert.match(fail('cleanup', '--all'), /旧规则内容或标记已改变/);
  for (const file of files) assert.equal(read(file), before[files.indexOf(file)]);
  write(registry, '{ 不是 JSON');
  assert.match(fail('cleanup', '--all'), /\[错误\]/);
  for (const file of [override, role, hook, conflictOverride]) assert.equal(read(file), before[files.indexOf(file)]);
  write(registry, entries);
  write(conflictOverride, oldOverride);
  ok('cleanup', '--all');
  for (const file of files) assert.ok(!fs.existsSync(file));
});

test('cleanup --all skips only missing registry directories, keeps their entries and cleans the rest', t => {
  const { root, project, registry, git, ok } = fixture(t);
  git('init', '-q');
  const gone = path.join(root, '外接盘 已断开', '旧项目');
  const override = path.join(project, 'AGENTS.override.md');
  const tone = path.join(project, '.codex', 'agents', 'tester.toml');
  const hook = path.join(project, '.git', 'hooks', 'post-merge');
  write(override, oldOverride);
  write(tone, oldV2Role('tester', 'old'));
  write(hook, '#!/bin/sh\necho keep\n\n' + block('echo old') + 'echo after\n');
  const entries = { version: 2, projects: [{ path: gone, label: '外接盘', lastSynced: '2025-11-01' }, { path: project }] };
  const text = JSON.stringify(entries, null, 2) + '\n';
  write(registry, text);

  const preview = ok('cleanup', '--all', '--dry-run');
  assert.ok(preview.includes('警告') && preview.includes(gone));
  assert.match(preview, /已检查 2 个旧项目，可访问 1 个，跳过缺失目录 1 个/);
  assert.match(preview, /\[预览\] 删除/);
  assert.equal(read(registry), text);
  assert.equal(read(override), oldOverride);
  assert.equal(read(tone), oldV2Role('tester', 'old'));
  assert.equal(read(hook), '#!/bin/sh\necho keep\n\n' + block('echo old') + 'echo after\n');

  const done = ok('cleanup', '--all');
  assert.ok(done.includes('警告') && done.includes(gone));
  assert.match(done, /已检查 2 个旧项目，可访问 1 个，跳过缺失目录 1 个/);
  for (const file of [override, tone]) assert.ok(!fs.existsSync(file));
  assert.equal(read(hook), '#!/bin/sh\necho keep\necho after\n');
  assert.deepEqual(JSON.parse(read(registry)), { version: 2, projects: [{ path: gone, label: '外接盘', lastSynced: '2025-11-01' }] });

  const afterFirst = read(registry);
  const quiet = ok('cleanup', '--all', '--dry-run');
  assert.match(quiet, /无需修改/);
  assert.match(quiet, /已检查 1 个旧项目，可访问 0 个，跳过缺失目录 1 个/);
  assert.equal(read(registry), afterFirst);
  const again = ok('cleanup', '--all');
  assert.match(again, /无需修改/);
  assert.match(again, /可访问 0 个，跳过缺失目录 1 个/);
  assert.equal(read(registry), afterFirst);

  const recovered = path.join(gone, 'AGENTS.override.md');
  write(recovered, oldOverride);
  const back = ok('cleanup', '--all');
  assert.match(back, /已检查 1 个旧项目，可访问 1 个，跳过缺失目录 0 个/);
  assert.ok(!fs.existsSync(recovered));
  assert.ok(!fs.existsSync(registry));
});

test('cleanup rejects a missing single directory and aborts --all on non-directory, link and edited entries', t => {
  const { root, project, registry, git, ok, fail } = fixture(t);
  git('init', '-q');
  const gone = path.join(root, '不存在 的目录');
  const fileEntry = path.join(root, '普通 文件');
  const override = path.join(project, 'AGENTS.override.md');
  write(fileEntry, 'not a directory');
  write(override, oldOverride);
  const entries = JSON.stringify({ version: 2, projects: [{ path: project }, { path: gone }] }, null, 2) + '\n';
  write(registry, entries);

  const missing = fail('cleanup', gone);
  assert.match(missing, /旧项目目录不存在/);
  assert.ok(missing.includes(gone));
  assert.equal(missing.split('[错误]').length - 1, 1);
  assert.equal(read(override), oldOverride);
  assert.equal(read(registry), entries);

  const badEntry = JSON.stringify({ version: 2, projects: [{ path: gone }, { path: fileEntry }, { path: project }] }, null, 2) + '\n';
  write(registry, badEntry);
  assert.match(fail('cleanup', '--all'), /拒绝操作链接或非目录路径/);
  assert.equal(read(override), oldOverride);
  assert.equal(read(registry), badEntry);

  const link = path.join(root, '链接 项目');
  try {
    fs.symlinkSync(project, link, 'junction');
  } catch (error) {
    if (!['EPERM', 'EACCES', 'ENOSYS', 'EINVAL'].includes(error.code)) throw error;
  }
  if (fs.existsSync(link) && fs.lstatSync(link).isSymbolicLink()) {
    const linked = JSON.stringify({ version: 2, projects: [{ path: link }, { path: project }] }, null, 2) + '\n';
    write(registry, linked);
    assert.match(fail('cleanup', '--all'), /拒绝操作链接或非目录路径/);
    assert.equal(read(override), oldOverride);
    assert.equal(read(registry), linked);
  }

  const conflicted = JSON.stringify({ version: 2, projects: [{ path: gone }, { path: project }] }, null, 2) + '\n';
  write(registry, conflicted);
  write(override, oldOverride + '我的改动');
  const conflict = fail('cleanup', '--all');
  assert.match(conflict, /旧规则内容或标记已改变/);
  assert.equal(read(override), oldOverride + '我的改动');
  assert.equal(read(registry), conflicted);

  write(override, oldOverride);
  assert.match(ok('cleanup', '--all'), /已检查 2 个旧项目，可访问 1 个，跳过缺失目录 1 个/);
  assert.ok(!fs.existsSync(override));
  assert.deepEqual(JSON.parse(read(registry)), { version: 2, projects: [{ path: gone }] });
  assert.ok(fs.existsSync(fileEntry));
});

test('cleanup reports an invalid registry JSON once with its path and touches nothing else', t => {
  const { project, registry, git, ok, fail } = fixture(t);
  git('init', '-q');
  const override = path.join(project, 'AGENTS.override.md');
  write(override, oldOverride);
  const broken = '{ "version": 2, "projects": [ 未加引号 ] }';
  write(registry, broken);
  for (const args of [['cleanup', '--all'], ['cleanup', '--all', '--dry-run'], ['cleanup', project]]) {
    const output = fail(...args);
    assert.ok(output.includes(registry));
    assert.match(output, /旧版清单不是有效的 JSON，已保留/);
    assert.equal(output.split('[错误]').length - 1, 1);
    assert.doesNotMatch(output, /Unexpected|SyntaxError|undefined/);
  }
  assert.equal(read(registry), broken);
  assert.equal(read(override), oldOverride);

  const unsupported = JSON.stringify({ version: 3, projects: [] });
  write(registry, unsupported);
  const rejected = fail('cleanup', '--all');
  assert.match(rejected, /无法识别旧版清单，已保留/);
  assert.ok(rejected.includes(registry));
  assert.equal(read(registry), unsupported);

  const emptyRegistry = JSON.stringify({ version: 2, projects: [] }) + '\n';
  write(registry, emptyRegistry);
  const emptyPreview = ok('cleanup', '--all', '--dry-run');
  assert.ok(emptyPreview.includes('[预览] 删除 ' + registry));
  assert.match(emptyPreview, /已检查 0 个旧项目，可访问 0 个，跳过缺失目录 0 个/);
  assert.equal(read(registry), emptyRegistry);
  assert.equal(read(override), oldOverride);
  ok('cleanup', '--all');
  assert.ok(!fs.existsSync(registry));
  assert.equal(read(override), oldOverride);
});

const pkg = JSON.parse(read(fileURLToPath(new URL('../package.json', import.meta.url))));
const release = 'codex-kit v' + pkg.version;

test('help and status report the exact package 3.3.1 release line for the isolated home', t => {
  const { home, ok } = fixture(t);
  assert.equal(pkg.version, '3.3.1');
  const helpFirst = ok('--help').split('\n')[0];
  assert.ok(helpFirst.startsWith(release + ' ·'), helpFirst);
  const statusFirst = ok('status').split('\n')[0];
  assert.ok(statusFirst.startsWith(release + ' ·'), statusFirst);
  assert.ok(statusFirst.includes(home), statusFirst);
});

test('v3.0 managed global block and all roles upgrade in place keeping version=3', t => {
  const { home, project, rules, role, ok, fail } = fixture(t);
  const config = path.join(home, 'config.toml');
  const custom = role('custom');
  const projectRules = path.join(project, 'AGENTS.md');
  write(config, '# keep\r\n');
  write(custom, '# personal');
  write(projectRules, '项目业务要求');
  const prefix = '用户前缀\n\n';
  const suffix = '用户后缀\n';
  const oldBody = '旧 v3.0 全局规则\n第二行';
  const expected = prefix + globalBlock(templateText('AGENTS.md'), { keep: '1' }) + suffix;
  const files = [rules, role('researcher'), role('implementer'), role('tester'), config, custom, projectRules];
  const snapshot = () => files.map(read);
  const listing = () => [fs.readdirSync(home).sort(), fs.readdirSync(path.join(home, 'agents')).sort(), fs.readdirSync(project).sort()];

  for (const command of ['sync', 'install']) {
    write(rules, prefix + globalBlock(oldBody, { keep: '1' }) + suffix);
    for (const name of roles) write(role(name), newRole(name, '旧 v3.0 ' + name));
    const before = snapshot();
    const dirs = listing();
    assert.doesNotMatch(read(rules), /resume_agent/);

    const status = fail('status');
    assert.ok(status.split('\n')[0].startsWith(release + ' ·'));
    assert.match(status, /AGENTS\.md\s+需要同步/);
    for (const name of roles) assert.match(status, new RegExp(name + '\\.toml\\s+需要同步'));

    const preview = ok(command, '--dry-run');
    assert.match(preview, /\[预览\] 更新/);
    assert.match(preview, /未写入任何文件/);
    assert.deepEqual(snapshot(), before);
    assert.deepEqual(listing(), dirs);

    ok(command);
    assert.equal(read(rules), expected);
    assert.match(read(rules), /不调用[^\n]*resume_agent[^\n]*恢复/);
    for (const name of roles) {
      assert.equal(read(role(name)), newRole(name));
      assert.doesNotMatch(read(role(name)), /^\s*model\w*\s*=/m);
    }
    assert.equal(read(config), '# keep\r\n');
    assert.equal(read(custom), '# personal');
    assert.equal(read(projectRules), '项目业务要求');
    assert.deepEqual(fs.readdirSync(project), ['AGENTS.md']);
    assert.match(ok('status'), /完整且最新/);

    const upgraded = snapshot();
    for (const again of ['sync', 'install']) {
      assert.match(ok(again), /无需修改/);
      assert.deepEqual(snapshot(), upgraded);
    }
  }
});
