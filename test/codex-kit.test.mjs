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

function section(text, heading) {
  const matches = text.split(/^## /m).filter(block => block.startsWith(heading + '\n'));
  assert.equal(matches.length, 1, heading);
  // Keep bullet boundaries so an unrelated rule cannot satisfy a missing condition.
  return matches[0].slice(heading.length).replace(/[ \t`]+/g, ' ').trim();
}

function checkRules(text, patterns, label) {
  for (const pattern of patterns) assert.match(text, pattern, label + ' missing ' + pattern);
}

test('installed instructions retain role boundaries and evidence without overriding window settings', t => {
  const { home, rules, role, ok } = fixture(t);
  const config = path.join(home, 'config.toml');
  const customWindow = 'model_context_window = 196608\r\nmodel_auto_compact_token_limit = 160000\r\n';
  write(config, customWindow);
  ok('install');
  assert.equal(read(config), customWindow);
  const installed = read(rules);
  assert.equal(installed, globalBlock(templateText('AGENTS.md'), { keep: '0' }));
  assert.match(installed, /仅主代理派单、终审和验收/);

  // Inspect the parsed instructions, excluding descriptions and comments.
  const contracts = {
    researcher: [
      /严格只读/, /不创建、修改或删除文件/, /不执行写入 Git.*持久化产物/,
      /已有定位.*症状.*符号/, /证据足以.*停止扩展/, /独立核实.*推断/,
      /区分候选原因/, /已排除.*无新线索不重查.*独立核实.*除外/,
      /文件:行号.*测试名.*日志事件/,
    ],
    implementer: [
      /核对契约.*工作区/, /只改允许范围/, /定向核实关联接口/, /冲突.*回报/,
      /派单定位和证据/, /授权范围内补齐配套测试/, /返工.*失败证据.*本轮差异/,
      /实际 diff 与新增文件/, /基础自检/, /按分工.*避免重复/, /返工.*复验受影响/,
      /实测命令.*自检证据/, /按全局规则/,
    ],
    tester: [
      /仅验证.*不编辑文件/, /只读.*不生成持久化产物/, /获准补测.*指定测试与夹具/,
      /不修改业务源码/, /独立设计.*按风险.*边界.*异常.*并发.*回归/,
      /不 mock 核心逻辑或弱化断言/, /优先查看失败上下文/,
      /对照已有覆盖补缺/, /同类失败.*保留各失败用例及差异/,
      /核实源码、依赖、构建参数和环境.*一致后才可复用构建产物/,
      /L 级独立回归须亲自执行/, /复验.*重跑.*预期行为/,
      /按全局规则.*实测命令.*统计/, /失败.*最小复现/,
    ],
  };
  for (const name of roles) {
    const agent = toml.parse(read(role(name)));
    assert.equal(agent.name, name);
    if (name === 'researcher') assert.equal(agent.sandbox_mode, 'read-only');
    for (const key of ['model', 'model_reasoning_effort']) assert.ok(!(key in agent), name + ' pins ' + key);
    const instructions = agent.developer_instructions.replace(/[ \t]+/g, ' ');
    checkRules(instructions, [/不再派发子任务/, ...contracts[name]], name);
    assert.doesNotMatch(instructions, /窗口.*\d+%|轮工具交互|连续[两2]轮|git\s+(?:add|commit|push)|暂存|验收|原始退出码/i);
  }
});

const globalPolicy = templateText('AGENTS.md');

test('routing distinguishes advice, investigation, verification and implementation', () => {
  const routing = section(globalPolicy, '任务分级路由');
  checkRules(routing, [
    /纯问答.*方案讨论.*不派单.*不附验收/, /只读排查.*researcher.*仅验证.*tester/,
    /不自动转入实现/, /只读时不落盘/, /风险.*复杂度.*工作量/, /文件数仅供参考/,
    /M 级委派实现后.*implementer 负责返工/, /L 级实现与返工交 implementer/,
    /常规配套测试由实现者补齐.*独立补测交 tester/,
    /明确要求单代理.*保留.*验证要求/, /必需的独立回归未完成时.*不得判定验收通过/,
    /角色意外不可用.*报告阻塞.*不得擅自接管或降级/,
  ], 'routing');
  assert.doesNotMatch(routing, /S[^。]*[1一][–-][2二]\s*个?文件/);
  assert.doesNotMatch(routing, /M\/L 实现与返工交|会改文件的验证交子代理/);
  assert.doesNotMatch(routing, /单代理[^。\n]*(?:免除|跳过)独立回归|自检(?:可|可以)替代独立回归/);
  const tiers = routing.split(/- \*\*([SML])\*\*/);
  assert.deepEqual(tiers.filter((_, i) => i % 2), ['S', 'M', 'L']);
  const [, , small, , medium, , large] = tiers;
  checkRules(small, [/低风险/, /多文件机械修改/, /主代理默认不派单/, /自检.*返工.*验收/], 'S');
  checkRules(medium, [
    /定位、影响面和验证路径明确.*主代理.*直接实现、自检和返工/,
    /否则默认一名 implementer.*减少总工作量/, /关键缺口才加 researcher/,
    /独立补测.*独立验证.*存疑才加 tester/, /活跃 1–2 名/,
  ], 'M');
  checkRules(large, [
    /单文件.*底层内存.*并发风险/, /researcher.*主代理定方案.*implementer.*tester 独立回归/,
  ], 'L');
});

test('dispatch avoids duplicate work, premature completion and unsafe recovery', () => {
  const dispatch = section(globalPolicy, '派单与协作');
  checkRules(dispatch, [
    /契约.*写入边界.*验证分工/, /定位.*症状.*已知事实.*待证问题/, /允许及排除路径.*验证方法/,
    /可复用证据和已排除路径.*只派剩余工作/,
    /默认独立上下文/, /fork_context: false/, /fork_turns: "none"/, /摘要不足.*继承/,
    /写入互斥.*可并行/, /路径重叠.*共享构建.*必须串行/,
    /合并同范围.*在途不重复派发/, /独立工作.*有界等待/, /收到结果后继续/,
    /不机械轮询.*不无限等待/, /必要结果未返回不得验收/,
    /续派在线.*只补变化与证据/, /V1.*send_input.*V2.*followup_task/, /复验.*及时关闭/,
    /上下文已长.*剩余工作可独立.*减少输入.*原任务结束.*核对落盘结果.*排除在途写入.*同角色独立上下文/,
    /不调用 resume_agent 恢复/, /失联.*不恢复/, /在途写入.*排除冲突/, /不为续派读日志/,
    /连接故障.*最多重试一次/, /省略 model 和 reasoning_effort/, /不硬编码模型或供应商/,
    /Hook.*审核信任.*不能保证实际路由/,
  ], 'dispatch');
  assert.doesNotMatch(dispatch, /结束当前子任务|阻塞等待/);
});

test('context pressure and repeated defects trigger separate evidence checks', () => {
  const context = section(globalPolicy, '上下文与 Token 控制');
  checkRules(context, [
    /复用有效信息/, /路径.*符号.*定向读取/, /失败上下文/, /独立核实.*展开/,
    /合并相关查询.*探索.*20 条匹配.*100 行.*长行/, /避免逐行来回读/,
    /阶段或约 10 轮工具交互.*完成条件.*剩余缺口/, /无需额外调用或例行汇报/,
    /调研证据充分即返回.*实施和验证须完成约定工作与检查.*受阻.*未完成项/,
    /窗口 40%.*减少新输入/, /不可见时按阶段检查.*不查日志估算/,
    /交接.*契约.*权限边界.*证据位置.*待办与风险/, /软预算.*不因此截断必要读取、审查或验证/,
    /连续两轮.*验证进展.*重审方案/, /正常等待不计停滞/, /工具或环境异常先排障/,
    /首次据证修复/, /再次失败.*根因.*新增证据/, /无新证据或重复同一失败.*停止盲试/,
    /主代理调整方案/, /有新证据.*返工或拆分/, /不以固定次数强制继续/,
  ], 'context');
  assert.doesNotMatch(context, /第三次|不因次数放弃/);
});

test('review, mandatory verification and Git authorization survive optimization', () => {
  const review = section(globalPolicy, '验证与审查');
  checkRules(review, [
    /每项检查指定执行者/, /实际命令.*原始退出码/, /失败.*跳过.*超时.*截断.*未验证/,
    /代码.*依赖.*环境.*参数一致/, /覆盖充分.*成功证据完整.*复用测试结果/,
    /失败.*超时.*状态不明不复用/, /不得替代.*强制验证.*高风险验证.*独立回归/,
    /主代理亲审全部实际 diff.*新增文件.*未跟踪/, /返工仅复用确认未变.*重审/,
    /不凭摘要或过滤输出判通过/, /子代理不作验收或提交判断/,
  ], 'review');
  checkRules(section(globalPolicy, 'Git 与交付'), [
    /子代理禁止 Git 写操作/, /不动用户暂存/, /不得暂存、提交或推送/,
    /提交与推送分别须明确授权/, /验收结论不构成授权/, /只提交暂存内容.*保留原选择/,
    /只要求推送.*不暂存、不提交/, /提交失败或未确认不推送/, /必要验证.*不得称可提交/,
  ], 'Git');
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

test('help and status report the exact package 3.5.0 release line for the isolated home', t => {
  const { home, ok } = fixture(t);
  assert.equal(pkg.version, '3.5.0');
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
