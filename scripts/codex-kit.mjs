#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkDirectory, hash, normalize, Plan, read, roles, roleVersion } from './files.mjs';
import { planGuard } from './guard.mjs';
import { cleanup, registryPath } from './legacy.mjs';
import { readModelConfig, renderRoleBody, roleHasPinnedModel } from './model.mjs';

const templates = fileURLToPath(new URL('../templates/', import.meta.url));
const home = path.resolve(process.env.CODEX_HOME?.trim() || path.join(os.homedir(), '.codex'));
const agents = path.join(home, 'agents');
const instructions = path.join(home, 'AGENTS.md');
const { version } = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const release = 'v' + String(version).split('.').slice(0, 2).join('.');
const hookNotice = '托管 Hook 仅落盘：两条 Hook 需在 Codex 中审核并信任后才会生效，本工具无法确认其是否已生效。';
const help = `codex-kit ${release} · 当前用户全局协作规则、角色与托管 Hook

  codex-kit install [--dry-run]       安装或更新全局规则、三个角色与托管 Hook
  codex-kit sync [--dry-run]          同步当前配置包的模板，补齐缺失文件
  codex-kit status                    只读核对全局规则、角色、托管 Hook 和旧版清单
  codex-kit uninstall [--dry-run]     仅卸载本工具托管的全局内容

仅迁移 v1/v2 旧项目时使用
  codex-kit cleanup --all [--dry-run]    按旧清单清理项目配置
  codex-kit cleanup <目录> [--dry-run]   仅清理指定旧目录

全局目录由 CODEX_HOME 指定，默认 ~/.codex。日常命令不访问项目，也不安装 Git Hook。
角色模型与推理设置从 config.toml 的 [agents] 默认子代理设置读取并写入受管角色，不修改 config.toml。
托管 Hook 仅写入磁盘，需在 Codex 中审核并信任后才会生效。`;

function template(...parts) {
  const file = path.join(templates, ...parts);
  const body = normalize(read(file) ?? '').trim();
  if (!body) throw new Error('模板缺失或为空 ' + file);
  return body;
}

// Keep the BOM and every byte outside the block, even without a trailing newline.
function globalRules(raw, remove) {
  const bom = raw?.startsWith('\uFEFF') ? '\uFEFF' : '';
  const text = (raw ?? '').slice(bom.length);
  const markers = text.match(/codex-subagent-kit:(?:begin|end)-global/g) ?? [];
  const match = text.match(/^<!-- codex-subagent-kit:begin-global version=3 keep=([01]) template_sha256=([a-f0-9]{64}) -->\r?\n([\s\S]*?)\r?\n<!-- codex-subagent-kit:end-global -->(?:\r?\n|$)/m);
  if (markers.length && (markers.length !== 2 || !match || hash(normalize(match[3])) !== match[2])) {
    throw new Error('全局托管块已被修改、重复或不完整，请先核对 ' + instructions);
  }
  const keep = match ? match[1] : raw === null ? '0' : '1';
  const begin = match?.index ?? 0;
  const after = begin + (match?.[0].length ?? 0);
  let block = '';
  if (!remove) {
    const body = template('AGENTS.md');
    const eol = text.includes('\r\n') ? '\r\n' : '\n';
    block = [
      `<!-- codex-subagent-kit:begin-global version=3 keep=${keep} template_sha256=${hash(body)} -->`,
      body, '<!-- codex-subagent-kit:end-global -->', '',
    ].join('\n').replaceAll('\n', eol);
  }
  let next = bom + text.slice(0, begin) + block + text.slice(after);
  if (!next && keep === '0') next = null;
  return { managed: Boolean(match), next };
}

function runGlobal(command, dryRun) {
  const status = command === 'status';
  const remove = command === 'uninstall';
  const plan = new Plan();
  const conflicts = [];
  let managedCount = 0;
  console.log(`codex-kit ${release} · 全局目录 ${home}`);
  const override = path.join(home, 'AGENTS.override.md');
  if (!remove && read(override)?.trim()) {
    conflicts.push('非空全局 AGENTS.override.md 会遮蔽 AGENTS.md，未改动该文件 ' + override);
  }
  const raw = read(instructions);
  const rules = globalRules(raw, remove);
  if (rules.managed) managedCount++;
  plan.set(instructions, raw, rules.next);
  if (status) {
    const state = !rules.managed ? '未安装' : raw === rules.next ? '已托管且最新' : '需要同步';
    console.log(`AGENTS.md  ${state}  ${Buffer.byteLength(raw ?? '')} bytes`);
  }
  if (Buffer.byteLength((status ? raw : rules.next) ?? '') > 32768) {
    console.warn('提示：全局 AGENTS.md 超过 32 KiB，请核对实际加载的指令。');
  }

  // Uninstall never parses config.toml, so it works without Python or a valid config.
  const config = remove ? null : readModelConfig(home);

  checkDirectory(agents);
  let downgrade = false;
  for (const role of roles) {
    const file = path.join(agents, role + '.toml');
    const before = read(file);
    const version = roleVersion(file, role, before);
    if (before !== null && !version) {
      console.log(role + '.toml  同名非托管文件，已保留');
      if (!remove && !status) conflicts.push('同名角色冲突 ' + file);
      continue;
    }
    if (version) managedCount++;
    let next = null;
    if (!remove) {
      const base = template('.codex', 'agents', role + '.toml');
      const body = renderRoleBody(base, config.model, config.reasoning);
      next = `# codex-subagent-kit:managed version=3 role=${role} template_sha256=${hash(body)}\n\n${body}\n`;
      if (version && config.model === null && roleHasPinnedModel(before)) downgrade = true;
    }
    if (status) console.log(role + '.toml  ' + (!version ? '未安装' : before === next ? '已托管且最新' : '需要同步'));
    plan.set(file, before, next);
    if (remove && version) plan.directories.add(agents);
  }

  if (!remove) {
    if (downgrade) {
      const detail = '已托管的角色文件写入了固定模型，但 config.toml 未设置 [agents].default_subagent_model；为避免静默降级，拒绝移除角色中的模型设置';
      if (!status) throw new Error(detail + '。未改动任何文件；如确需解除固定，请先运行 codex-kit uninstall，再运行 install。');
      console.warn('警告：' + detail + '。status 未改动任何文件，install/sync 会拒绝执行；如确需解除固定，请先运行 codex-kit uninstall，再运行 install。');
    } else if (config.model === null) {
      const where = config.exists ? 'config.toml 未设置 [agents].default_subagent_model' : '未找到 ' + config.file;
      console.warn('警告：' + where + '，三个托管角色保持不绑定模型；新建子代理使用 Codex 默认设置，实际会话可覆盖。' +
        (config.reasoning !== null ? ' 已设置 default_subagent_reasoning_effort，但未固定模型，推理设置不写入角色。' : ''));
    }
    if (config.hooksDisabled) {
      console.warn('警告：config.toml 的 [features].hooks = false，托管 Hook 即使落盘也不会生效；未改动 config.toml。');
    }
    if (config.inlineHooks) {
      console.warn('警告：config.toml 已有内联 [hooks] 事件，与托管 Hook 同时加载可能冲突；未改动 config.toml。');
    }
    if (status && config.sameAsMain) {
      console.log('提示：配置文件中主、子默认模型相同，实际会话可覆盖。');
    }
  }

  // Same Plan as AGENTS.md and roles, so a dry run or status never writes hooks either.
  const beforeGuard = plan.changes.size;
  const hasGuard = Boolean(planGuard({ home, plan, remove, status, model: remove ? null : config.model }));
  const guardChanged = plan.changes.size > beforeGuard;

  if (fs.existsSync(registryPath(home))) {
    console.log('发现旧版项目清单，可运行 codex-kit cleanup --all --dry-run 检查。');
  }
  if (conflicts.length) throw new Error(conflicts.join('\n'));
  if (status) {
    console.log('托管 Hook  ' + (!hasGuard ? '未安装' : guardChanged ? '需要同步' : '已托管且最新'));
    if (!managedCount && !hasGuard) console.log('全局状态：未安装');
    else if (managedCount === roles.length + 1 && hasGuard && !plan.changes.size) {
      console.log('全局状态：已安装（完整且最新）');
    } else {
      console.log('全局状态：不完整或需要同步');
      process.exitCode = 1;
    }
    console.log(hookNotice);
    return;
  }

  plan.apply(dryRun);
  if (dryRun) console.log('预览结束，未写入任何文件。');
  else {
    if (plan.changes.size) console.log('请在新会话中检查规则与角色是否生效。');
    if (!remove) console.log(hookNotice);
  }
}

function main([command, ...args]) {
  if (!command || ['help', '--help', '-h'].includes(command)) return console.log(help);
  const dryRun = args.includes('--dry-run');
  if (dryRun) args.splice(args.indexOf('--dry-run'), 1);
  if (command === 'cleanup' && args.length === 1 &&
      (args[0] === '--all' || (args[0].trim() && !args[0].startsWith('-')))) {
    return cleanup(home, args[0], dryRun);
  }
  if (args.length || !['install', 'sync', 'status', 'uninstall'].includes(command) || (command === 'status' && dryRun)) {
    throw new Error('命令或参数无效。全局操作无需项目路径，旧版项目清理请用 cleanup。\n' + help);
  }
  runGlobal(command, dryRun);
}

try {
  main(process.argv.slice(2));
} catch (error) {
  console.error('[错误] ' + error.message);
  process.exitCode = 1;
}
