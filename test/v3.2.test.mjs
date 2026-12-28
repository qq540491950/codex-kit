import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../scripts/codex-kit.mjs', import.meta.url));
const roles = ['researcher', 'implementer', 'tester'];
const sha256 = text => crypto.createHash('sha256').update(text).digest('hex');

function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

function read(file) {
  return fs.readFileSync(file, 'utf8');
}

function tree(dir, ignored = []) {
  if (!fs.existsSync(dir)) return {};
  const result = {};
  const skip = new Set(ignored.map(item => item.replaceAll('\\', '/')));
  const walk = current => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(current, entry.name);
      const relative = path.relative(dir, full).replaceAll('\\', '/');
      if (skip.has(relative)) continue;
      if (entry.isDirectory()) walk(full);
      else result[relative] = fs.readFileSync(full).toString('base64');
    }
  };
  walk(dir);
  return result;
}

function assertNoPython(env, cwd) {
  for (const command of ['python', 'python3', 'py']) {
    const result = spawnSync(command, ['--version'], { env, cwd, encoding: 'utf8', windowsHide: true, timeout: 5000 });
    assert.equal(result.error?.code, 'ENOENT', `隔离 PATH 中意外可解析 ${command}: ${result.stderr || result.stdout}`);
  }
}

function fixture(t, { withoutPython = false } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-kit-v33-'));
  const project = path.join(root, '业务 仓库');
  const home = path.join(root, '用户 配置');
  const config = path.join(home, 'config.toml');
  fs.mkdirSync(project);
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const env = { ...process.env, CODEX_HOME: home, CODEX_KIT_REGISTRY: path.join(home, 'codex-kit-projects.json') };
  for (const key of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_COMMON_DIR', 'GIT_INDEX_FILE']) delete env[key];
  if (withoutPython) {
    const emptyPath = path.join(root, '空 PATH');
    fs.mkdirSync(emptyPath);
    for (const key of Object.keys(env)) if (/^path$/i.test(key)) delete env[key];
    env.PATH = emptyPath;
    assertNoPython(env, project);
  }
  const options = { env, cwd: project, encoding: 'utf8', windowsHide: true, timeout: 30000, maxBuffer: 2 * 1024 * 1024 };
  const run = (...args) => spawnSync(process.execPath, [cli, ...args], options);
  const checked = (expected, ...args) => {
    const result = run(...args);
    assert.equal(result.status, expected, result.stderr + result.stdout);
    return result.stdout + result.stderr;
  };
  return {
    home, project, config,
    role: name => path.join(home, 'agents', name + '.toml'),
    rules: path.join(home, 'AGENTS.md'),
    hooks: path.join(home, 'hooks.json'),
    guard: path.join(home, 'codex-kit-guard.cjs'),
    run,
    ok: (...args) => checked(0, ...args),
    fail: (...args) => checked(1, ...args),
    snapshot: ignored => tree(home, ignored),
  };
}

function agentsConfig(model, reasoning) {
  const lines = [];
  if (model !== undefined) lines.push('default_subagent_model = ' + JSON.stringify(model));
  if (reasoning !== undefined) lines.push('default_subagent_reasoning_effort = ' + JSON.stringify(reasoning));
  return '[agents]\n' + lines.join('\n') + '\n';
}

function managedBody(text, expectedRole) {
  const normalized = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const match = normalized.match(/^# codex-subagent-kit:managed version=3 role=(\w+) template_sha256=([a-f0-9]{64})\n\n([\s\S]+?)\n$/);
  assert.ok(match, '受管角色头或 version=3 标记缺失');
  assert.equal(match[1], expectedRole);
  const body = match[3].trim();
  assert.equal(match[2], sha256(body), 'template_sha256 必须覆盖完整角色正文');
  return body;
}

function assertInherited(f) {
  for (const role of roles) {
    const body = managedBody(read(f.role(role)), role);
    assert.doesNotMatch(body, /^\s*(?:model|model_reasoning_effort)\s*=/m);
  }
}

test('v3.3 inherits [agents] defaults, preserves $& literally and hashes only role templates', t => {
  const f = fixture(t);
  const model = 'vendor/gpt-$&-codex';
  const reasoning = '任意 推理 $&-custom';
  const configText = [
    '# default_subagent_model = "comment-decoy"',
    'model = "top-level-main"',
    'default_subagent_model = "top-level-sub-decoy"',
    'default_subagent_reasoning_effort = "low"',
    '',
    '[profiles.work]',
    'model = "profile-main"',
    'default_subagent_model = "profile-sub-decoy"',
    'default_subagent_reasoning_effort = "minimal"',
    '',
    agentsConfig(model, reasoning).trimEnd(),
    'other_setting = true',
    '',
  ].join('\n');
  write(f.config, configText);

  const output = f.ok('install');
  assert.doesNotMatch(output, /\[错误\]/);
  assertInherited(f);
  for (const role of roles) assert.doesNotMatch(read(f.role(role)), /decoy|profile-main|top-level-main/);
  assert.equal(read(f.config), configText);
  for (const value of [model, reasoning]) assert.ok(!read(f.guard).includes(value));
  assert.match(f.ok('status'), /完整且最新/);

  const installed = f.snapshot();
  assert.match(f.ok('install'), /无需修改/);
  assert.deepEqual(f.snapshot(), installed);

  const decoyChanged = configText
    .replace('top-level-main', 'changed-top-level-main')
    .replace('profile-main', 'changed-profile-main');
  write(f.config, decoyChanged);
  const withDecoys = f.snapshot();
  assert.match(f.ok('status'), /完整且最新/);
  assert.match(f.ok('sync'), /无需修改/);
  assert.deepEqual(f.snapshot(), withDecoys);
  assertInherited(f);
  assertHookAllowed(f, preToolUse('spawn_agent', { model }));
  assertHookDenied(f, preToolUse('spawn_agent', { model: 'some-other-model' }));
});

test('CC Switch changes take effect in both hooks without sync or managed file changes', t => {
  const f = fixture(t);
  const alerts = path.join(f.home, 'codex-kit-alerts.jsonl');
  const managed = () => f.snapshot(['config.toml', 'codex-kit-alerts.jsonl']);
  const observe = model => assertHookAllowed(f, { hook_event_name: 'PreModelRequest', agent_type: 'tester', model });
  const dispatch = model => preToolUse('spawn_agent', { model });
  write(f.config, agentsConfig('model-a', 'low'));
  f.ok('install');
  const installed = managed();
  assertInherited(f);
  assertHookAllowed(f, dispatch('model-a'));
  assertHookDenied(f, dispatch('model-b'));
  observe('model-a');

  write(f.config, agentsConfig('model-b', 'high'));
  assertHookAllowed(f, dispatch('model-b'));
  assertHookDenied(f, dispatch('model-a'));
  observe('model-b');
  observe('model-a');
  assert.deepEqual(read(alerts).trim().split('\n').map(line => JSON.parse(line).event),
    ['PreToolUse', 'PreToolUse', 'PreModelRequest']);
  for (const effort of ['high', 'low', undefined]) {
    write(f.config, agentsConfig('model-b', effort));
    const status = f.ok('status');
    assert.match(status, /完整且最新/);
    assert.match(status, effort ? /推理强度已配置/ : /推理强度未配置/);
    assert.doesNotMatch(status, /需要同步/);
    assert.deepEqual(managed(), installed);
  }
  for (const args of [['sync', '--dry-run'], ['sync'], ['install']]) {
    assert.match(f.ok(...args), /无需修改/);
    assert.deepEqual(managed(), installed);
  }
});

test('reasoning effort alone warns and leaves all roles model-free and effort-free', t => {
  const f = fixture(t);
  const effort = 'custom-$&-effort';
  const configText = agentsConfig(undefined, effort);
  write(f.config, configText);
  const output = f.ok('install');
  assert.match(output, /警告[^\n]*default_subagent_reasoning_effort/);
  assertInherited(f);
  assert.match(f.ok('status'), /完整且最新/);
  const installed = f.snapshot();
  assert.match(f.ok('sync'), /无需修改/);
  assert.deepEqual(f.snapshot(), installed);
  assert.equal(read(f.config), configText);
});

test('v3.2 pinned roles and static guard upgrade in place with or without defaults', t => {
  for (const command of ['install', 'sync']) {
    const f = fixture(t);
    if (command === 'sync') write(f.config, agentsConfig('new-default', 'medium'));
    f.ok('install');
    const pristine = f.snapshot();
    for (const role of roles) {
      const body = managedBody(read(f.role(role)), role).replace(/^description = .*$/m,
        '$&\nmodel = "old-default"\nmodel_reasoning_effort = "high"');
      assert.match(body, /old-default/);
      write(f.role(role), '# codex-subagent-kit:managed version=3 role=' + role +
        ' template_sha256=' + sha256(body) + '\n\n' + body + '\n');
    }
    const guard = 'const CONFIG = {"version":3,"model":"old-default"};';
    write(f.guard, '// codex-subagent-kit:managed version=3 kind=guard sha256=' + sha256(guard) + '\n\n' + guard + '\n');
    const before = f.snapshot();
    assert.match(f.fail('status'), /需要同步/);
    assert.match(f.ok(command, '--dry-run'), /预览.*更新/);
    assert.deepEqual(f.snapshot(), before);
    f.ok(command);
    assertInherited(f);
    assert.deepEqual(f.snapshot(), pristine);
    assert.match(f.ok('status'), /完整且最新/);
    if (command === 'sync') assertHookDenied(f, preToolUse('spawn_agent', { model: 'old-default' }));
  }
});

test('guard reads its installed config only and keeps the parser license', t => {
  const f = fixture(t);
  write(f.config, agentsConfig('home-default'));
  write(path.join(f.project, 'config.toml'), agentsConfig('project-decoy'));
  f.ok('install');
  assert.match(read(f.guard), /SPDX-License-Identifier: BSD-3-Clause/);
  assertHookAllowed(f, preToolUse('spawn_agent', { model: 'home-default' }));
  assertHookDenied(f, preToolUse('spawn_agent', { model: 'project-decoy' }));
  fs.unlinkSync(f.config);
  assertHookAllowed(f, preToolUse('spawn_agent', { model: 'other' }));
});

test('guard reloads added, invalid, removed and restored config without exposing values', t => {
  const f = fixture(t);
  f.ok('install');
  const explicit = preToolUse('spawn_agent', { model: 'other' });
  assertHookAllowed(f, explicit);
  write(f.config, agentsConfig('new-default'));
  assertHookDenied(f, explicit);
  for (const invalid of ['[agents]\ndefault_subagent_model = "secret-canary', agentsConfig(' secret-canary'),
    'agents = "secret-canary"', 'agents = 2026-12-28', '[[agents]]']) {
    write(f.config, invalid);
    const before = f.snapshot();
    const result = runGuard(f, explicit);
    assert.equal(result.status, 0);
    assert.equal(JSON.parse(result.stdout).hookSpecificOutput.permissionDecision, 'deny');
    assert.doesNotMatch(result.stdout + result.stderr, /secret-canary/);
    assertHookAllowed(f, preToolUse('spawn_agent', {}));
    assertHookAllowed(f, { hook_event_name: 'PreModelRequest', agent_id: 'a', model: 'other' });
    assert.deepEqual(f.snapshot(), before);
    assertHookDenied(f, preToolUse('resume_agent', {}));
  }
  write(f.config, 'model = "main-only"\n');
  assertHookAllowed(f, explicit);
  assert.match(f.ok('status'), /完整且最新/);
  fs.unlinkSync(f.config);
  assertHookAllowed(f, explicit);
  assert.match(f.ok('status'), /完整且最新/);
  write(f.config, agentsConfig('restored'));
  assertHookDenied(f, explicit);
});

test('invalid config.toml and invalid [agents] fields abort before changing any other file', t => {
  const f = fixture(t);
  write(f.rules, '# personal rules\n');
  write(path.join(f.home, 'agents', 'custom.toml'), '# personal role\n');
  const invalid = [
    ['malformed TOML', '[agents\ndefault_subagent_model = "model"\n'],
    ['agents is not a table', 'agents = "model"\n'],
    ['empty model', '[agents]\ndefault_subagent_model = ""\n'],
    ['model with leading whitespace', '[agents]\ndefault_subagent_model = " model"\n'],
    ['non-string model', '[agents]\ndefault_subagent_model = 7\n'],
    ['control character in model', '[agents]\ndefault_subagent_model = "model\\u0001x"\n'],
    ['empty effort', '[agents]\ndefault_subagent_model = "model"\ndefault_subagent_reasoning_effort = ""\n'],
    ['effort with trailing whitespace', '[agents]\ndefault_subagent_model = "model"\ndefault_subagent_reasoning_effort = "high "\n'],
    ['effort with leading whitespace', '[agents]\ndefault_subagent_model = "model"\ndefault_subagent_reasoning_effort = " high"\n'],
    ['DEL control in effort', '[agents]\ndefault_subagent_model = "model"\ndefault_subagent_reasoning_effort = "hi\\u007fx"\n'],
    ['non-string effort', '[agents]\ndefault_subagent_model = "model"\ndefault_subagent_reasoning_effort = false\n'],
    ['control character in effort', '[agents]\ndefault_subagent_model = "model"\ndefault_subagent_reasoning_effort = "hi\\tgh"\n'],
  ];
  for (const [label, text] of invalid) {
    write(f.config, text);
    const before = f.snapshot(['config.toml']);
    const output = f.fail('install');
    assert.match(output, /config\.toml/, label);
    assert.doesNotMatch(output, /ReferenceError|TypeError|undefined/, label);
    assert.deepEqual(f.snapshot(['config.toml']), before, label);
    assert.ok(!fs.existsSync(path.join(f.home, 'agents', 'researcher.toml')), label);
  }

  write(f.config, Buffer.from([0xff, 0xfe, 0x00]));
  const beforeBytes = f.snapshot(['config.toml']);
  const output = f.fail('install', '--dry-run');
  assert.match(output, /UTF-8|config\.toml/);
  assert.deepEqual(f.snapshot(['config.toml']), beforeBytes);
  assert.equal(read(f.rules), '# personal rules\n');
});

test('invalid config protects an installed home, while uninstall still succeeds without parsing it', t => {
  const f = fixture(t);
  write(f.config, agentsConfig('pinned-model', 'high'));
  write(f.rules, '# personal prefix\n');
  f.ok('install');
  const installed = f.snapshot();
  assertInherited(f);

  const override = path.join(f.home, 'AGENTS.override.md');
  write(override, '# personal override\n');
  const brokenConfig = '[agents\ndefault_subagent_model = "unterminated"\n';
  write(f.config, brokenConfig);
  const before = f.snapshot();
  for (const command of ['status', 'install', 'sync']) {
    const output = f.fail(command);
    assert.match(output, /config\.toml/);
    assert.deepEqual(f.snapshot(), before);
  }
  assert.deepEqual(Object.keys(installed).filter(name => name.startsWith('agents/')).length, roles.length);

  f.ok('uninstall');
  assert.equal(read(f.config), brokenConfig);
  assert.equal(read(override), '# personal override\n');
  for (const role of roles) assert.ok(!fs.existsSync(f.role(role)));
  assert.ok(!fs.existsSync(f.hooks));
  assert.ok(!fs.existsSync(f.guard));
  assert.ok(!fs.existsSync(path.join(f.home, 'codex-kit-guard.state.json')));
  assert.equal(read(f.rules), '# personal prefix\n');
});

function runGuard(f, payload) {
  return spawnSync(process.execPath, [f.guard], {
    cwd: f.project,
    env: { ...process.env, CODEX_HOME: f.home },
    input: typeof payload === 'string' ? payload : JSON.stringify(payload),
    encoding: 'utf8',
    windowsHide: true,
    timeout: 10000,
    maxBuffer: 2 * 1024 * 1024,
  });
}

function runGuardAsync(f, payload) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [f.guard], {
      cwd: f.project,
      env: { ...process.env, CODEX_HOME: f.home },
      windowsHide: true,
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk; });
    child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', status => resolve({ status, stdout, stderr }));
    child.stdin.end(JSON.stringify(payload));
  });
}
function preToolUse(name, toolInput = {}) {
  return { hook_event_name: 'PreToolUse', tool_name: name, tool_input: toolInput };
}

function assertHookAllowed(f, payload) {
  const result = runGuard(f, payload);
  assert.equal(result.status, 0, result.stderr + result.stdout);
  assert.equal(result.stdout.trim(), '', '允许调用时不应输出拒绝决定');
  assert.equal(result.stderr.trim(), '');
}

function assertHookDenied(f, payload) {
  const result = runGuard(f, payload);
  assert.equal(result.status, 0, result.stderr + result.stdout);
  const decision = JSON.parse(result.stdout.trim());
  assert.equal(decision.hookSpecificOutput.hookEventName, 'PreToolUse');
  assert.equal(decision.hookSpecificOutput.permissionDecision, 'deny');
  assert.ok(decision.hookSpecificOutput.permissionDecisionReason.length > 0);
}

test('installed guard runs outside the repository and blocks recovery and different explicit models', t => {
  const f = fixture(t);
  write(f.config, agentsConfig('pinned-model', 'high'));
  f.ok('install');
  assert.ok(fs.existsSync(f.guard));
  assert.ok(!path.resolve(f.guard).toLowerCase().startsWith(path.resolve(path.dirname(cli), '..').toLowerCase()));

  for (const name of [
    'resume_agent',
    'multi_agent_v1resume_agent',
    'multi_agent_v1.resume_agent',
    'multi_agent_v1__resume_agent',
    'multi_agent_v1:resume_agent',
    'multi_agent_v1/resume_agent',
    'multi_agent_v1-resume_agent',
  ]) {
    assertHookDenied(f, preToolUse(name, { id: 'old-thread' }));
  }
  assertHookDenied(f, preToolUse('multi_agent_v1resume_agent', { id: 'old-thread', model: 'pinned-model' }));

  assertHookDenied(f, preToolUse('spawn_agent', { model: 'different-model', prompt: 'private prompt' }));
  assertHookDenied(f, preToolUse('multi_agent_v1spawn_agent', JSON.stringify({ model: 'other-provider/model' })));
  for (const name of ['collaborationspawn_agent', 'collaboration__spawn_agent', 'collaboration.spawn_agent']) {
    assertHookDenied(f, preToolUse(name, { model: 'different-provider/model' }));
  }

  const alerts = path.join(f.home, 'codex-kit-alerts.jsonl');
  const deniedLines = read(alerts).trim().split('\n').map(line => JSON.parse(line));
  assert.ok(deniedLines.length >= 13);
  for (const line of deniedLines) {
    assert.deepEqual(Object.keys(line).sort(), ['event', 'time']);
    assert.equal(line.event, 'PreToolUse');
    assert.ok(!Number.isNaN(Date.parse(line.time)));
  }
  const deniedCount = deniedLines.length;

  for (const name of ['spawn_agent', 'Agent', 'multi_agent_v1spawn_agent', 'functions.spawn_agent', 'collaborationspawn_agent', 'collaboration__spawn_agent', 'collaboration.spawn_agent']) {
    assertHookAllowed(f, preToolUse(name, { prompt: 'normal task' }));
    assertHookAllowed(f, preToolUse(name, { prompt: 'same model task', model: ' pinned-model ' }));
  }
  for (const name of ['send_input', 'multi_agent_v1send_input', 'functions.send_input']) {
    assertHookAllowed(f, preToolUse(name, { id: 'live-thread', message: 'continue', model: 'some-other-model' }));
  }
  assertHookAllowed(f, preToolUse('exec_command', { cmd: 'echo ok', model: 'unrelated-model' }));
  const invalidJson = runGuard(f, '{not valid json');
  assert.notEqual(invalidJson.status, 0, '无效 JSON 必须非零退出以触发 onFailure=block');
  assert.equal(read(alerts).trim().split('\n').length, deniedCount, '允许调用与无效 JSON 不应追加告警');
  const rawAlerts = read(alerts);
  for (const privateValue of ['old-thread', 'private prompt', 'different-model', 'other-provider/model', 'different-provider/model', 'pinned-model', 'unrelated-model']) {
    assert.ok(!rawAlerts.includes(privateValue), 'PreToolUse 告警不得写出 ' + privateValue);
  }

  assert.deepEqual(fs.readdirSync(f.project), [], 'guard 不应在调用目录写入任何文件');
});

test('guard blocks recovery when no default model is configured but allows ordinary dispatch', t => {
  const f = fixture(t);
  const output = f.ok('install');
  assert.match(output, /警告[^\n]*(未找到|未设置)/);
  assertInherited(f);
  assertHookDenied(f, preToolUse('resume_agent', {}));
  assertHookDenied(f, preToolUse('multi_agent_v1resume_agent', {}));
  assertHookAllowed(f, preToolUse('spawn_agent', { prompt: 'normal task' }));
  assertHookAllowed(f, preToolUse('send_input', { id: 'live', message: 'continue' }));
  assert.deepEqual(fs.readdirSync(f.project), []);
});

test('PreModelRequest only records minimal deviation events without model, parameters or personal content', t => {
  const f = fixture(t);
  write(f.config, agentsConfig('pinned-model', 'high'));
  f.ok('install');
  const alerts = path.join(f.home, 'codex-kit-alerts.jsonl');
  fs.rmSync(alerts, { force: true });

  const first = runGuard(f, {
    hook_event_name: 'PreModelRequest',
    agent_id: 'agent-id-canary',
    agent_type: 'researcher',
    model: 'other-model-canary',
    prompt: 'personal-prompt-canary',
    params: { token: 'parameter-canary' },
    tool_input: { message: 'tool-parameter-canary' },
  });
  assert.equal(first.status, 0, first.stderr + first.stdout);
  assert.equal(first.stdout.trim(), '');
  const lines = read(alerts).trim().split('\n').map(line => JSON.parse(line));
  assert.equal(lines.length, 1);
  assert.deepEqual(Object.keys(lines[0]).sort(), ['event', 'time']);
  assert.equal(lines[0].event, 'PreModelRequest');
  assert.ok(!Number.isNaN(Date.parse(lines[0].time)));
  const rawAlert = read(alerts);
  for (const privateValue of ['other-model-canary', 'agent-id-canary', 'researcher', 'personal-prompt-canary', 'parameter-canary', 'tool-parameter-canary']) {
    assert.ok(!rawAlert.includes(privateValue), '告警不得写出 ' + privateValue);
  }

  const unchangedCases = [
    { hook_event_name: 'PreModelRequest', agent_id: 'same-model-agent', model: '  pinned-model  ' },
    { hook_event_name: 'PreModelRequest', agent_id: 'missing-model' },
    { hook_event_name: 'PreModelRequest', model: 'main-model-difference' },
    { hook_event_name: 'PreModelRequest', agent_id: '   ', agent_type: '', model: 'other' },
    { hook_event_name: 'PreModelRequest', agent_type: '   ', model: 'other' },
  ];
  for (const payload of unchangedCases) {
    const result = runGuard(f, payload);
    assert.equal(result.status, 0, result.stderr + result.stdout);
    assert.equal(result.stdout.trim(), '');
  }
  assert.equal(read(alerts).trim().split('\n').length, 1);

  const typed = runGuard(f, {
    hook_event_name: 'PreModelRequest',
    agent_type: 'tester',
    model: 'different-model',
    content: 'never-log-this',
  });
  assert.equal(typed.status, 0, typed.stderr + typed.stdout);
  assert.equal(typed.stdout.trim(), '');
  const finalLines = read(alerts).trim().split('\n').map(line => JSON.parse(line));
  assert.equal(finalLines.length, 2);
  assert.equal(finalLines[1].event, 'PreModelRequest');
  assert.deepEqual(Object.keys(finalLines[1]).sort(), ['event', 'time']);
  assert.ok(!read(alerts).includes('never-log-this'));

  const noConfig = fixture(t);
  noConfig.ok('install');
  assertHookAllowed(noConfig, {
    hook_event_name: 'PreModelRequest', agent_id: 'unbound-agent', model: 'unknown-model',
  });
  assert.ok(!fs.existsSync(path.join(noConfig.home, 'codex-kit-alerts.jsonl')));
});

const clone = value => JSON.parse(JSON.stringify(value));

function parseJsonText(text) {
  return JSON.parse(text.replace(/^\uFEFF/, ''));
}

function hookHandlers(doc, event) {
  const groups = doc?.hooks?.[event];
  if (!Array.isArray(groups)) return [];
  return groups.flatMap(group => Array.isArray(group?.hooks) ? group.hooks : []);
}

function guardHandlers(doc, event, guardFile) {
  return hookHandlers(doc, event).filter(handler =>
    typeof handler?.command === 'string' && handler.command.includes(guardFile));
}

test('concurrent PreModelRequest observations append complete minimal JSONL lines once the log exists', async t => {
  const f = fixture(t);
  write(f.config, agentsConfig('pinned-model', 'high'));
  f.ok('install');
  const alerts = path.join(f.home, 'codex-kit-alerts.jsonl');
  const seed = runGuard(f, {
    hook_event_name: 'PreModelRequest', agent_id: 'seed-agent', model: 'seed-other-model',
  });
  assert.equal(seed.status, 0, seed.stderr + seed.stdout);
  const payloads = Array.from({ length: 8 }, (_, index) => ({
    hook_event_name: 'PreModelRequest',
    agent_id: 'concurrent-agent-' + index,
    model: 'concurrent-model-' + index,
    prompt: 'concurrent-private-' + index,
  }));
  const results = await Promise.all(payloads.map(payload => runGuardAsync(f, payload)));
  for (const result of results) {
    assert.equal(result.status, 0, result.stderr + result.stdout);
    assert.equal(result.stdout.trim(), '');
    assert.equal(result.stderr.trim(), '');
  }
  const raw = read(alerts);
  const lines = raw.trim().split('\n').map(line => JSON.parse(line));
  assert.equal(lines.length, payloads.length + 1);
  for (const line of lines) {
    assert.deepEqual(Object.keys(line).sort(), ['event', 'time']);
    assert.equal(line.event, 'PreModelRequest');
    assert.ok(!Number.isNaN(Date.parse(line.time)));
  }
  for (const payload of payloads) {
    assert.ok(!raw.includes(payload.agent_id));
    assert.ok(!raw.includes(payload.model));
    assert.ok(!raw.includes(payload.prompt));
  }
});
test('hooks merge keeps unrelated and later-added entries across sync, preview and uninstall', t => {
  const f = fixture(t);
  write(f.config, agentsConfig('pinned-model', 'high'));
  const base = {
    hooks: {
      PreToolUse: [
        { matcher: 'Bash', hooks: [{ type: 'command', command: 'echo existing-pre' }] },
      ],
      PostToolUse: [
        { matcher: 'Write', hooks: [{ type: 'command', command: 'echo existing-post' }] },
      ],
    },
    customRoot: { keep: 'unchanged' },
  };
  write(f.hooks, JSON.stringify(base, null, 4));
  const initialState = f.snapshot();

  const preview = f.ok('install', '--dry-run');
  assert.match(preview, /\[预览\]/);
  assert.match(preview, /未写入任何文件/);
  assert.deepEqual(f.snapshot(), initialState);

  f.ok('install');
  const installed = parseJsonText(read(f.hooks));
  assert.deepEqual(installed.customRoot, base.customRoot);
  assert.deepEqual(installed.hooks.PostToolUse, base.hooks.PostToolUse);
  assert.deepEqual(installed.hooks.PreToolUse[0], base.hooks.PreToolUse[0]);
  for (const event of ['PreToolUse', 'PreModelRequest']) {
    const managed = guardHandlers(installed, event, f.guard);
    assert.equal(managed.length, 1, event + ' 应恰有一条托管 Hook');
    assert.equal(managed[0].type, 'command');
    assert.ok(managed[0].command.includes(f.guard));
  }
  assert.equal(guardHandlers(installed, 'PreToolUse', f.guard)[0].onFailure, 'block');
  const modelHandler = guardHandlers(installed, 'PreModelRequest', f.guard)[0];
  assert.ok(!modelHandler.async, 'PreModelRequest 应保持默认同步');
  assert.equal(modelHandler.timeout, 3);
  assert.notEqual(modelHandler.onFailure, 'block', 'PreModelRequest 失败不应阻断');

  const addedExistingGroup = { type: 'command', command: 'echo existing-group-added' };
  const addedPreSameGroup = { type: 'command', command: 'echo added-pre-same-managed-group' };
  const addedGroup = { matcher: 'Read', hooks: [{ type: 'command', command: 'echo added-pre-group' }] };
  const addedModelHandler = { type: 'command', command: 'echo added-model-group' };
  const addedSession = { type: 'command', command: 'echo added-session-start' };
  const edited = clone(installed);
  edited.hooks.PreToolUse[0].hooks.push(addedExistingGroup);
  edited.hooks.PreToolUse.push(addedGroup);
  const preGroup = edited.hooks.PreToolUse.find(group =>
    Array.isArray(group?.hooks) && group.hooks.some(handler => handler.command.includes(f.guard)));
  assert.ok(preGroup, 'PreToolUse 托管组缺失');
  const keptPreMatcher = preGroup.matcher;
  preGroup.hooks.push(addedPreSameGroup);
  const modelGroup = edited.hooks.PreModelRequest.find(group =>
    Array.isArray(group?.hooks) && group.hooks.some(handler => handler.command.includes(f.guard)));
  assert.ok(modelGroup, 'PreModelRequest 托管组缺失');
  modelGroup.hooks.push(addedModelHandler);
  edited.hooks.SessionStart = [{ hooks: [addedSession] }];
  write(f.hooks, JSON.stringify(edited, null, 4));

  const afterAdded = f.snapshot();
  assert.match(f.ok('status'), /完整且最新/);
  assert.deepEqual(f.snapshot(), afterAdded);
  assert.match(f.ok('sync'), /无需修改/);
  assert.deepEqual(parseJsonText(read(f.hooks)), edited);
  assert.deepEqual(f.snapshot(), afterAdded);

  const observed = runGuard(f, {
    hook_event_name: 'PreModelRequest',
    agent_id: 'agent-for-alert',
    model: 'observed-different-model',
    prompt: 'not-for-log',
  });
  assert.equal(observed.status, 0, observed.stderr + observed.stdout);
  const alerts = path.join(f.home, 'codex-kit-alerts.jsonl');
  assert.ok(fs.existsSync(alerts));
  const alertBytes = fs.readFileSync(alerts);

  const beforeUninstall = f.snapshot();
  const uninstallPreview = f.ok('uninstall', '--dry-run');
  assert.match(uninstallPreview, /\[预览\]/);
  assert.deepEqual(f.snapshot(), beforeUninstall);

  f.ok('uninstall');
  const expected = clone(base);
  expected.hooks.PreToolUse[0].hooks.push(addedExistingGroup);
  expected.hooks.PreToolUse.push({ matcher: keptPreMatcher, hooks: [addedPreSameGroup] });
  expected.hooks.PreToolUse.push(addedGroup);
  expected.hooks.PreModelRequest = [{ hooks: [addedModelHandler] }];
  expected.hooks.SessionStart = [{ hooks: [addedSession] }];
  assert.deepEqual(parseJsonText(read(f.hooks)), expected);
  assert.equal(guardHandlers(parseJsonText(read(f.hooks)), 'PreToolUse', f.guard).length, 0);
  assert.equal(guardHandlers(parseJsonText(read(f.hooks)), 'PreModelRequest', f.guard).length, 0);
  assert.ok(!fs.existsSync(f.guard));
  assert.ok(!fs.existsSync(path.join(f.home, 'codex-kit-guard.state.json')));
  for (const role of roles) assert.ok(!fs.existsSync(f.role(role)));
  assert.deepEqual(fs.readFileSync(alerts), alertBytes, '卸载不应删除告警记录');

  const afterUninstall = f.snapshot();
  f.ok('uninstall');
  assert.deepEqual(f.snapshot(), afterUninstall);
  assert.deepEqual(parseJsonText(read(f.hooks)), expected);
});

test('existing empty hooks.json bytes survive never-installed and repeated uninstall', t => {
  const raw = Buffer.from('{}\r\n');
  const fresh = fixture(t);
  write(fresh.hooks, raw);
  const before = fresh.snapshot();
  fresh.ok('uninstall');
  assert.deepEqual(fs.readFileSync(fresh.hooks), raw);
  assert.deepEqual(fresh.snapshot(), before);

  const installed = fixture(t);
  write(installed.config, agentsConfig('pinned-model', 'high'));
  write(installed.hooks, raw);
  installed.ok('install');
  assert.notDeepEqual(fs.readFileSync(installed.hooks), raw);
  installed.ok('uninstall');
  assert.deepEqual(fs.readFileSync(installed.hooks), raw);
  const afterFirst = installed.snapshot();
  installed.ok('uninstall');
  assert.deepEqual(fs.readFileSync(installed.hooks), raw);
  assert.deepEqual(installed.snapshot(), afterFirst);
});

test('invalid hooks.json structures are rejected before any other file is touched', t => {
  const f = fixture(t);
  write(f.config, agentsConfig('pinned-model', 'high'));
  write(f.rules, '# personal rules\n');
  const invalid = [
    ['invalid JSON', '{broken'],
    ['top-level array', '[]'],
    ['hooks is not an object', '{"hooks":[]}'],
    ['PreToolUse is not an array', '{"hooks":{"PreToolUse":"bad"}}'],
    ['PreModelRequest is not an array', '{"hooks":{"PreModelRequest":{}}}'],
  ];
  for (const [label, raw] of invalid) {
    write(f.hooks, raw);
    const before = f.snapshot();
    for (const command of ['status', 'install', 'sync', 'uninstall']) {
      const output = f.fail(command);
      assert.match(output, /hooks\.json/, label + ' ' + command);
      assert.deepEqual(f.snapshot(), before, label + ' ' + command);
    }
  }
});
test('hooks entry that still references the guard script without its managed marker is rejected', t => {
  const f = fixture(t);
  write(f.config, agentsConfig('pinned-model', 'high'));
  f.ok('install');
  const doc = parseJsonText(read(f.hooks));
  const handler = hookHandlers(doc, 'PreToolUse').find(item =>
    typeof item?.command === 'string' && item.command.includes(f.guard));
  assert.ok(handler);
  delete handler.statusMessage;
  write(f.hooks, JSON.stringify(doc, null, 2) + '\n');
  const before = f.snapshot();
  for (const command of ['status', 'install', 'sync', 'uninstall']) {
    f.fail(command);
    assert.deepEqual(f.snapshot(), before, command + ' 不得改动被移除托管标记的 Hook');
  }
});

test('manual guard script or managed hook edits block status, sync, install and uninstall', t => {
  const customScript = fixture(t);
  write(customScript.guard, '// personal guard\n');
  write(customScript.rules, '# personal rules\n');
  const customBefore = customScript.snapshot();
  for (const command of ['install', 'sync']) {
    const output = customScript.fail(command);
    assert.match(output, /同名脚本|非本包托管/);
    assert.deepEqual(customScript.snapshot(), customBefore);
  }
  customScript.ok('uninstall');
  assert.equal(read(customScript.guard), '// personal guard\n');
  assert.equal(read(customScript.rules), '# personal rules\n');

  const editedScript = fixture(t);
  write(editedScript.config, agentsConfig('pinned-model', 'high'));
  editedScript.ok('install');
  fs.appendFileSync(editedScript.guard, '\n// hand edit\n');
  const scriptBefore = editedScript.snapshot();
  for (const command of ['status', 'install', 'sync', 'uninstall']) {
    editedScript.fail(command);
    assert.deepEqual(editedScript.snapshot(), scriptBefore);
  }

  const editedEntry = fixture(t);
  write(editedEntry.config, agentsConfig('pinned-model', 'high'));
  editedEntry.ok('install');
  const doc = parseJsonText(read(editedEntry.hooks));
  const handler = hookHandlers(doc, 'PreToolUse').find(item =>
    typeof item?.command === 'string' && item.command.includes(editedEntry.guard));
  assert.ok(handler);
  handler.command += ' --tampered';
  write(editedEntry.hooks, JSON.stringify(doc, null, 2) + '\n');
  const entryBefore = editedEntry.snapshot();
  for (const command of ['status', 'install', 'sync', 'uninstall']) {
    editedEntry.fail(command);
    assert.deepEqual(editedEntry.snapshot(), entryBefore);
  }
});

test('CLI status, install, sync and preview never print the configured model value', t => {
  const f = fixture(t);
  const model = 'secret-model-$&-do-not-print';
  write(f.config, agentsConfig(model, 'high'));
  const outputs = [
    f.ok('install', '--dry-run'),
    f.ok('install'),
    f.ok('status'),
    f.ok('sync'),
    f.ok('install'),
  ];
  const replacement = 'second-secret-model-$&-do-not-print';
  write(f.config, agentsConfig(replacement, 'low'));
  outputs.push(f.ok('status'), f.ok('sync', '--dry-run'), f.ok('sync'), f.ok('status'));
  for (const output of outputs) {
    assert.ok(!output.includes(model), '输出泄露实际模型：' + output);
    assert.ok(!output.includes(replacement), '输出泄露实际模型：' + output);
  }
});

test('config hook conflicts warn without rewriting config.toml and hooks.state is not a conflict', t => {
  const disabled = fixture(t);
  const disabledConfig = '[features]\nhooks = false\n' + agentsConfig('model-conflict', 'high');
  write(disabled.config, disabledConfig);
  const disabledOutput = disabled.ok('install');
  assert.match(disabledOutput, /\[features\]\.hooks = false/);
  assert.equal(read(disabled.config), disabledConfig);

  const inline = fixture(t);
  const inlineConfig = agentsConfig('model-conflict', 'high') +
    '[hooks]\nPreToolUse = ["custom-inline-hook"]\n';
  write(inline.config, inlineConfig);
  const inlineOutput = inline.ok('install');
  assert.match(inlineOutput, /已有内联 \[hooks\]/);
  assert.equal(read(inline.config), inlineConfig);

  const stateOnly = fixture(t);
  const stateConfig = agentsConfig('model-state-only', 'high') +
    '[hooks.state]\nPreToolUse = ["state record only"]\n';
  write(stateOnly.config, stateConfig);
  const stateOutput = stateOnly.ok('install');
  assert.doesNotMatch(stateOutput, /已有内联 \[hooks\]/);
  assert.equal(read(stateOnly.config), stateConfig);
});

test('v3.1 managed version=3 block and roles upgrade without Python and inherit defaults', t => {
  const f = fixture(t, { withoutPython: true });
  const prefix = '用户 v3.1 前缀\n';
  const suffix = '用户 v3.1 后缀\n';
  const oldBody = '旧 v3.1 全局规则\n第二行';
  const oldBlock = '<!-- codex-subagent-kit:begin-global version=3 keep=1 template_sha256=' +
    sha256(oldBody) + ' -->\n' + oldBody + '\n<!-- codex-subagent-kit:end-global -->\n';
  write(f.rules, prefix + oldBlock + suffix);
  write(f.config, agentsConfig('from-v31-model', 'high'));
  write(path.join(f.home, 'agents', 'custom.toml'), '# personal role\n');
  for (const role of roles) {
    const oldRole = '旧 v3.1 角色 ' + role;
    write(f.role(role), '# codex-subagent-kit:managed version=3 role=' + role +
      ' template_sha256=' + sha256(oldRole) + '\n\n' + oldRole + '\n');
  }
  const before = f.snapshot();
  const status = f.fail('status');
  assert.match(status, /AGENTS\.md\s+需要同步/);
  for (const role of roles) assert.match(status, new RegExp(role + '\\.toml\\s+需要同步'));
  const preview = f.ok('sync', '--dry-run');
  assert.match(preview, /\[预览\] 更新/);
  assert.deepEqual(f.snapshot(), before);

  f.ok('sync');
  assert.ok(read(f.rules).startsWith(prefix));
  assert.ok(read(f.rules).endsWith(suffix));
  assert.match(read(f.rules), /begin-global version=3 keep=1/);
  assertInherited(f);
  assert.equal(read(path.join(f.home, 'agents', 'custom.toml')), '# personal role\n');
  assert.equal(read(f.config), agentsConfig('from-v31-model', 'high'));
  assert.match(f.ok('status'), /完整且最新/);
  const upgraded = f.snapshot();
  assert.match(f.ok('sync'), /无需修改/);
  assert.deepEqual(f.snapshot(), upgraded);
});

test('no-Python PATH installs complex TOML, follows updates without sync, then preserves personal data', t => {
  const f = fixture(t, { withoutPython: true });
  const originalRules = '\uFEFF# 个人规则\r\n保留尾部空格  ';
  const personalHooks = {
    hooks: {
      SessionStart: [{ hooks: [{ type: 'command', command: 'echo personal-hook' }] }],
    },
  };
  const customRole = '# personal custom role\r\n';
  const projectFile = '业务说明.md';
  const projectText = '项目业务要求\r\n';
  write(f.rules, originalRules);
  write(path.join(f.home, 'agents', 'custom.toml'), customRole);
  write(f.hooks, JSON.stringify(personalHooks, null, 2) + '\n');
  write(path.join(f.project, projectFile), projectText);

  const model1 = 'inline-$&-"quoted"';
  const reasoning1 = 'high';
  const config1 = '\uFEFF# 注释中的键值不能当作配置\r\n' +
    '"meta"."created" = 1979-05-27T07:32:00Z\r\n' +
    'local_date = 1979-05-27\r\n' +
    'notes = """\r\n[agents]\r\ndefault_subagent_model = "multiline-decoy"\r\n"""\r\n' +
    'agents = { "default_subagent_model" = ' + JSON.stringify(model1) +
    ', default_subagent_reasoning_effort = ' + JSON.stringify(reasoning1) + ' } # 尾注\r\n';
  write(f.config, config1);

  const before = f.snapshot();
  const preview = f.ok('install', '--dry-run');
  assert.match(preview, /\[预览\] 新建/);
  assert.match(preview, /未写入任何文件/);
  assert.deepEqual(f.snapshot(), before, 'install --dry-run 不得写入');

  f.ok('install');
  assertInherited(f);
  const rules = read(f.rules);
  assert.ok(rules.startsWith('\uFEFF'));
  assert.ok(rules.includes('# 个人规则\r\n保留尾部空格  '));
  assert.equal(rules.match(/:begin-global/g)?.length, 1);
  assert.equal(rules.match(/:end-global/g)?.length, 1);
  assert.doesNotMatch(rules.replaceAll('\r\n', ''), /\n/, '个人规则原有 CRLF 应保留');
  assertHookAllowed(f, preToolUse('spawn_agent', { model: model1 }));
  const mergedHooks = parseJsonText(read(f.hooks));
  assert.deepEqual(mergedHooks.hooks.SessionStart, personalHooks.hooks.SessionStart);
  assert.equal(guardHandlers(mergedHooks, 'PreToolUse', f.guard).length, 1);
  assert.equal(guardHandlers(mergedHooks, 'PreModelRequest', f.guard).length, 1);
  assert.ok(fs.existsSync(f.guard));
  assert.equal(read(f.config), config1);
  assert.equal(read(path.join(f.home, 'agents', 'custom.toml')), customRole);
  assert.equal(read(path.join(f.project, projectFile)), projectText);

  const installed = f.snapshot();
  assert.match(f.ok('install'), /无需修改/);
  assert.match(f.ok('status'), /完整且最新/);
  assert.match(f.ok('sync'), /无需修改/);
  assert.deepEqual(f.snapshot(), installed, '重复 install/sync/status 必须幂等');

  const model2 = 'dotted-$&-single';
  const config2 = '# 更新后的配置\r\n' +
    'agents.default_subagent_model = "dotted-$&-single"\r\n' +
    "agents.default_subagent_reasoning_effort = 'low'\r\n";
  write(f.config, config2);
  const changed = f.snapshot();
  assertHookAllowed(f, preToolUse('spawn_agent', { model: model2 }));
  assert.match(f.ok('status'), /完整且最新/);
  assert.match(f.ok('sync', '--dry-run'), /无需修改/);
  assert.deepEqual(f.snapshot(), changed);
  assertHookDenied(f, preToolUse('spawn_agent', { model: model1 }));
  assertInherited(f);
  assert.equal(read(f.config), config2);
  assert.deepEqual(parseJsonText(read(f.hooks)).hooks.SessionStart, personalHooks.hooks.SessionStart);
  assert.ok(read(f.rules).includes('# 个人规则\r\n保留尾部空格  '));
  assert.match(f.ok('status'), /完整且最新/);
  const synced = f.snapshot();
  assert.match(f.ok('install'), /无需修改/);
  assert.deepEqual(f.snapshot(), synced);

  f.ok('uninstall');
  assert.equal(read(f.rules), originalRules);
  assert.deepEqual(parseJsonText(read(f.hooks)), personalHooks);
  assert.equal(read(f.config), config2);
  assert.equal(read(path.join(f.home, 'agents', 'custom.toml')), customRole);
  assert.equal(read(path.join(f.project, projectFile)), projectText);
  for (const role of roles) assert.ok(!fs.existsSync(f.role(role)));
});

test('no-Python PATH installs model-free roles without config.toml and stays idempotent', t => {
  const f = fixture(t, { withoutPython: true });
  assert.ok(!fs.existsSync(f.config));
  assert.match(f.ok('status'), /未安装/);
  const empty = f.snapshot();
  const preview = f.ok('install', '--dry-run');
  assert.match(preview, /\[预览\] 新建/);
  assert.match(preview, /未写入任何文件/);
  assert.deepEqual(f.snapshot(), empty);

  const output = f.ok('install');
  assert.match(output, /警告[^\n]*未找到/);
  assert.ok(!fs.existsSync(f.config), 'install 不应创建 config.toml');
  assertInherited(f);
  assert.ok(fs.existsSync(f.hooks));
  assert.ok(fs.existsSync(f.guard));
  assert.match(f.ok('status'), /完整且最新/);
  const installed = f.snapshot();
  assert.match(f.ok('install'), /无需修改/);
  assert.match(f.ok('sync'), /无需修改/);
  assert.deepEqual(f.snapshot(), installed);
});

test('no-Python TOML errors never leak configured values or leave partial writes', t => {
  const f = fixture(t, { withoutPython: true });
  write(f.rules, '# personal-rules-before-error\n');
  write(f.config, agentsConfig('installed-model', 'high'));
  f.ok('install');
  const installedRoles = roles.map(role => read(f.role(role)));
  const invalid = [
    ['duplicate agent key',
      '[agents]\ndefault_subagent_model = "private-model-canary-A"\ndefault_subagent_model = "private-model-canary-B"\n'],
    ['table key conflict',
      'agents = "private-model-canary-A"\n[agents]\ndefault_subagent_model = "private-model-canary-B"\n'],
    ['dotted key and table header conflict',
      'agents.default_subagent_model = "private-model-canary-A"\n[agents]\ndefault_subagent_reasoning_effort = "low"\n'],
    ['inline table redefinition',
      'agents = { default_subagent_model = "private-model-canary-A" }\n[agents]\ndefault_subagent_reasoning_effort = "low"\n'],
    ['duplicate agent table',
      '[agents]\ndefault_subagent_model = "private-model-canary-A"\n[agents]\ndefault_subagent_reasoning_effort = "low"\n'],
    ['date value is not agent table', 'agents = 1979-05-27\n'],
    ['array value is not agent table', 'agents = [1979-05-27]\n'],
    ['multiline model value', '[agents]\ndefault_subagent_model = """\nprivate-model-canary-newline\n"""\n'],
  ];

  for (const [label, body] of invalid) {
    write(f.config, '# private-comment-canary\n' + body);
    const before = f.snapshot();
    for (const command of ['status', 'install', 'sync']) {
      const output = f.fail(command);
      assert.match(output, /config\.toml/, label + ' ' + command);
      assert.doesNotMatch(output, /private-(?:comment|model)-canary/, label + ' 泄露配置值');
      assert.doesNotMatch(output, /ReferenceError|TypeError|undefined/, label + ' ' + command);
      assert.deepEqual(f.snapshot(), before, label + ' ' + command + ' 不得半写入');
    }
    for (const [index, role] of roles.entries()) assert.equal(read(f.role(role)), installedRoles[index]);
  }
});
