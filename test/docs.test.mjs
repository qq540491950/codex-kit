import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { roles } from '../scripts/files.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = file => fs.readFileSync(path.join(root, file), 'utf8').replaceAll('\r\n', '\n');
const pkg = JSON.parse(read('package.json'));
const readme = read('README.md');
const guide = read('docs/guide.md');
const prompts = read('prompts/setup-subagent.md');
const history = read('CHANGELOG.md');
const blocks = [...prompts.matchAll(/^```text\n([\s\S]*?)^```$/gm)].map(m => m[1]);

function includesAll(text, parts, label) {
  for (const part of parts) assert.ok(text.includes(part), label + ' missing ' + part);
}

test('current package version matches instructions, prompts and newest changelog entry', () => {
  const current = 'v' + pkg.version;
  for (const [label, doc] of Object.entries({ readme, guide, prompts })) {
    assert.ok(doc.split('\n').slice(0, 3).join('\n').includes(current), label);
    for (const match of doc.matchAll(/codex-kit v(\d+\.\d+\.\d+)|version`? 为 `?(\d+\.\d+\.\d+)/g)) {
      assert.equal(match[1] ?? match[2], pkg.version, label + ' stale version check');
    }
  }
  assert.equal(history.match(/^## (v[\d.]+)$/m)?.[1], current);
});

test('README command table and manual script examples agree with the CLI help', () => {
  const help = execFileSync(process.execPath, [path.join(root, pkg.bin['codex-kit']), '--help'],
    { encoding: 'utf8', windowsHide: true });
  const commands = [...help.matchAll(/^ +codex-kit (.+?) {2,}/gm)].map(m => m[1]);
  const table = readme.split('| 命令 | 用途 |')[1]?.split('\n\n')[0] ?? '';
  const documented = [...table.matchAll(/^\| `([^`]+)` \|/gm)].map(m => m[1]);
  assert.ok(commands.length > 0);
  assert.deepEqual(documented.sort(), commands.sort());

  // Parse examples as data. Never pass text from Markdown to a shell.
  const allowed = new Set(['--help']);
  for (const spec of commands) {
    const command = spec.replace(' [--dry-run]', '');
    allowed.add(command);
    if (command !== spec) allowed.add(command + ' --dry-run');
  }
  const samples = [...(readme + guide).matchAll(/(?:^|`)node scripts\/codex-kit\.mjs ([^`\n]+)/gm)];
  const instructions = [...prompts.matchAll(/(?<![-\w])kit ([a-z][a-z-]*(?: (?:--[a-z-]+|\.))*)/g)];
  assert.ok(samples.length && instructions.length);
  for (const [, example] of [...samples, ...instructions]) {
    if (example === '<命令>') continue;
    const args = example.replace('"<旧项目绝对路径>"', '<目录>').replace('cleanup .', 'cleanup <目录>');
    assert.ok(allowed.has(args), 'Unsupported example: ' + example);
  }
});

test('default settings, role inheritance and user hook trust stay explicit', () => {
  for (const [label, doc] of Object.entries({ readme, guide })) {
    includesAll(doc, [...roles, 'default_subagent_model', 'default_subagent_reasoning_effort',
      'v3.3.0', 'v3.3.1', 'v3.4.0', 'PreToolUse', 'PreModelRequest', '/hooks', '信任', 'codex-kit-guard.state.json',
      'codex-kit-alerts.jsonl', 'config.toml', 'CODEX_HOME'], label);
    assert.match(doc, /(?:默认模型|默认子代理模型|推理强度)[^。\n]*无需[^。\n]*(?:sync|同步)/);
    assert.doesNotMatch(doc, /(?:切换|修改|调整)[^。\n]{0,24}(?:模型|推理强度|默认子代理设置)[^。\n]{0,10}(?:必须|需要|需执行|后刷新)[^。\n]*(?:sync|同步|刷新)?/);
  }
  assert.doesNotMatch(guide, /修改 .{0,16}config\.toml 默认子代理设置后刷新/);
  for (const role of roles) {
    const template = read('templates/.codex/agents/' + role + '.toml');
    assert.ok(template.includes('name = "' + role + '"'));
    assert.doesNotMatch(template, /^\s*(?:model|model_reasoning_effort)\s*=/m);
  }
});

test('routing examples retain conditional delegation, independent review and bounded waits', () => {
  for (const [label, doc] of Object.entries({ readme, guide })) {
    const text = doc.replaceAll('`', '');
    includesAll(text, ['文件数仅供参考', '单代理', '不擅自接管', '在途不重复派发',
      '有界等待', '必要结果未返回不得验收', '必需的独立回归未完成时', '不得判定验收通过'], label);
    const medium = text.match(/^\| M[^\n]+/m)?.[0] ?? '';
    const large = text.match(/^\| L[^\n]+/m)?.[0] ?? '';
    assert.match(medium, /定位、影响面和验证路径明确.*主代理.*直接处理.*否则默认一名 implementer/, label);
    assert.match(medium, /(?:缺口|缺失)[^。]*加 researcher/, label);
    assert.match(medium, /独立补测[^。]*存疑[^。]*加 tester/, label);
    includesAll(text, ['配套测试', '软预算'], label);
    assert.doesNotMatch(text, /M\/L (?:的)?实现|窗口 70%/);
    assert.match(large, /researcher.*主代理定方案.*implementer.*tester 独立回归/, label);
    assert.doesNotMatch(text, /S[^\n（]*（1[–-]2\s*个?文件|结束当前子任务|阻塞等待|第三次/);
  }
  includesAll(guide, ['仅验证时不编辑文件', '先重跑原复现步骤', '一致后才可复用构建产物',
    '20 条匹配或 100 行', '约 10 轮工具交互', '窗口 40%', '排除在途写入', '同角色独立上下文',
    '要求独立核实的路径仍须查证', '实施和验证须完成约定工作与检查', '受阻时列明未完成项',
    '正常等待构建或测试不计停滞', '无新证据', '停止盲试', '不以固定次数强制继续',
    '最多重试一次', '只补变化与证据', '不机械轮询', '未测'], 'guide');
});

test('repository guidance links to the global template and documents the test entry points', () => {
  const guidance = read('AGENTS.md');
  includesAll(guidance, ['(templates/AGENTS.md)', 'templates/.codex/agents/', 'templates/codex-kit-guard.cjs',
    'CODEX_HOME', 'CODEX_KIT_REGISTRY', 'npm test'], 'AGENTS.md');
  const examples = [...guidance.matchAll(/`node --test ([^`\n]+)`/g)].map(m => m[1]);
  assert.ok(examples.length > 0);
  for (const file of examples) assert.ok(fs.statSync(path.join(root, file)).isFile(), file);
  includesAll(guide.split('git pull --ff-only origin main')[0],
    ['git status --porcelain --ignored -- AGENTS.md', '!! AGENTS.md'], 'guide');
});

test('five prompts can be copied independently and separate writing, inspection and live dispatch', () => {
  const sections = prompts.split(/^## \d+\. /m).slice(1);
  assert.equal(sections.length, 5);
  assert.equal(blocks.length, sections.length);
  const commands = ['install', 'cleanup --all', 'uninstall'];
  for (const [i, block] of blocks.entries()) {
    const label = 'prompt ' + (i + 1);
    assert.ok(sections[i].includes(block), label);
    includesAll(block, ['v' + pkg.version, 'Hook'], label);
    if (i === 4) continue;
    includesAll(block, [pkg.name, 'node --version', 'scripts/codex-kit.mjs', 'kit --help',
      'kit status', 'CODEX_HOME', 'CODEX_SUBAGENT_KIT_DIR', '退出码'], label);
    if (i === 3) continue;
    const pull = 'git pull --ff-only origin main';
    includesAll(block, ['https://github.com/qq540491950/codex-kit.git', pull,
      'git rev-parse origin/main', 'git status --porcelain', 'kit ' + commands[i] + ' --dry-run',
      'git push', '保留现场并停止'], label);
    includesAll(block.split(pull)[0], ['git status --porcelain --ignored -- AGENTS.md', '!! AGENTS.md'], label);
    const action = 'kit ' + commands[i];
    const afterPreview = block.split(action + ' --dry-run')[1];
    assert.ok(afterPreview.includes('执行 ' + action), label + ' missing execution after preview');
  }
  const [install, cleanup, uninstall, inspect, live] = blocks;
  for (const block of [install, cleanup, uninstall, inspect]) {
    includesAll(block, ['version 为 ' + pkg.version, 'codex-kit v' + pkg.version + ' ·'], 'version check');
  }
  includesAll(install, [...roles, '已安装（完整且最新）', '无需修改文件', '不派子代理', '新开会话'], 'install');
  includesAll(cleanup, ['git --version', '非 Git 目录', '--git-common-dir', '--git-dir',
    'CODEX_KIT_REGISTRY', 'core.hooksPath', 'kit cleanup . --dry-run'], 'cleanup');
  assert.doesNotMatch(cleanup, /--git-path hooks/);
  includesAll(uninstall, ['未安装', 'AGENTS.override.md', '同名非托管', '状态检查受阻'], 'uninstall');
  for (const block of [install, uninstall]) {
    includesAll(block, ['codex-kit-guard.state.json', 'codex-kit-alerts.jsonl', 'SHA-256',
      'config.toml', 'PreToolUse', 'PreModelRequest'], 'preservation checks');
  }
  includesAll(inspect, ['只读', '不联网', '不派子代理', '未安装', '已安装（完整且最新）'], 'inspection');
  assert.doesNotMatch(inspect, /\bkit (?:install|sync|cleanup|uninstall)\b|git (?:clone|pull)/);
  includesAll(live, [...roles, '只新建一个', 'fork_context: false', 'fork_turns: "none"',
    '省略 model 和 reasoning_effort', '不修改文件', '未验证', '允许派单', 'M 级何时由主代理直接处理及何时派单',
    'L 级谁独立回归', '等待在途结果', '关闭该子代理'], 'live verification');
});

test('local Markdown links, heading anchors, images and code fences resolve', () => {
  const files = ['AGENTS.md', 'README.md', 'docs/guide.md', 'prompts/setup-subagent.md', 'CHANGELOG.md',
    'templates/AGENTS.md', 'scripts/vendor/smol-toml/README.md'];
  for (const file of files) {
    const doc = read(file);
    assert.equal([...doc.matchAll(/^```/gm)].length % 2, 0, file + ' unclosed fence');
    const prose = doc.replace(/^```[^\n]*\n[\s\S]*?^```$/gm, '');
    for (const [, image, href] of prose.matchAll(/(!?)\[[^\]\n]*\]\(([^)\s]+)\)/g)) {
      if (/^https?:\/\//.test(href)) continue;
      const [url, fragment] = decodeURIComponent(href).split('#');
      const target = url ? path.posix.join(path.posix.dirname(file), url) : file;
      const label = file + ' -> ' + href;
      assert.ok(!target.startsWith('../') && !path.posix.isAbsolute(target), label);
      let current = root;
      for (const part of target.split('/')) {
        assert.ok(fs.readdirSync(current).includes(part), label);
        current = path.join(current, part);
      }
      assert.ok(fs.statSync(current).isFile(), label);
      if (image) assert.equal(fs.readFileSync(current).subarray(0, 8).toString('hex'), '89504e470d0a1a0a', label);
      if (fragment) {
        // These documents use simple, unique ATX headings and GitHub-style fragments.
        const ids = [...read(target).matchAll(/^#{1,6} (.+)$/gm)].map(m =>
          m[1].toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, '').replaceAll(' ', '-'));
        assert.ok(ids.includes(fragment), label);
      }
    }
  }
});
