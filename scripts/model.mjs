import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { normalize, read } from './files.mjs';

// Python only parses TOML and extracts whitelisted fields. Validation lives in JS.
const PROBE = `
import sys, json
def out(o):
    sys.stdout.write(json.dumps(o, ensure_ascii=True))
    sys.exit(0)
if sys.version_info < (3, 11):
    out({"ok": False, "error": "python"})
try:
    import tomllib
except Exception:
    out({"ok": False, "error": "python"})
try:
    config = tomllib.loads(sys.stdin.buffer.read().decode("utf-8"))
except UnicodeDecodeError:
    out({"ok": False, "error": "encoding"})
except Exception:
    out({"ok": False, "error": "toml"})
agents = config.get("agents") if isinstance(config, dict) else None
features = config.get("features") if isinstance(config, dict) else None
hooks = config.get("hooks") if isinstance(config, dict) else None
def pick(table, key):
    if not isinstance(table, dict) or key not in table:
        return [0]
    value = table[key]
    return [1, value] if isinstance(value, (str, bool)) else [2]
def kind(table):
    return None if table is None else isinstance(table, dict)
if isinstance(hooks, dict):
    hooks = {"kind": "table", "events": any(k != "state" and bool(v) for k, v in hooks.items())}
elif isinstance(hooks, list):
    hooks = {"kind": "list", "events": bool(hooks)}
elif hooks is not None:
    hooks = {"kind": "invalid"}
out({"ok": True, "agents": kind(agents),
     "model": pick(agents, "default_subagent_model"),
     "reasoning": pick(agents, "default_subagent_reasoning_effort"),
     "main": pick(config, "model"), "features": kind(features),
     "hooksFlag": pick(features, "hooks"), "hooks": hooks})
`;

const INTERPRETERS = process.platform === 'win32'
  ? [['python'], ['py', '-3'], ['python3']]
  : [['python3'], ['python']];

const ERRORS = {
  encoding: 'config.toml 不是有效的 UTF-8 文本',
  toml: 'config.toml 不是有效的 TOML，或包含重复、冲突的键与表',
  agents: 'config.toml 的 [agents] 不是表，无法读取默认子代理设置',
  model: 'config.toml 的 [agents].default_subagent_model 必须是非空、无首尾空白和控制字符的单行字符串',
  reasoning: 'config.toml 的 [agents].default_subagent_reasoning_effort 必须是非空、无首尾空白和控制字符的单行字符串',
  features: 'config.toml 的 [features] 不是表',
  features_hooks: 'config.toml 的 [features].hooks 必须是布尔值',
  hooks: 'config.toml 的 [hooks] 不是可识别的 Hook 表或列表',
};

function fail(file, code) {
  return new Error((ERRORS[code] || 'config.toml 无法解析') + '，未改动任何文件：' + file);
}

function incomplete(file) {
  return new Error('config.toml 的解析结果不完整，未改动任何文件：' + file);
}

function inspectConfig(text, file) {
  for (const [command, ...prefix] of INTERPRETERS) {
    const result = spawnSync(command, [...prefix, '-I', '-X', 'utf8', '-c', PROBE], {
      input: text,
      encoding: 'utf8',
      windowsHide: true,
      timeout: 15000,
      maxBuffer: 1024 * 1024,
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    if (result.error || result.status !== 0 || typeof result.stdout !== 'string') continue;
    let out;
    try {
      out = JSON.parse(result.stdout);
    } catch {
      continue;
    }
    if (!out || typeof out !== 'object') continue;
    if (out.ok === true) return out;
    if (out.error === 'python') continue;
    if (typeof out.error === 'string') throw fail(file, out.error);
  }
  throw new Error('读取 config.toml 需要 Python 3.11+ 标准库 tomllib，未找到可用解释器（已尝试 python、py -3、python3 中的适用项），未改动任何文件：' + file);
}

function single(value) {
  return typeof value === 'string' && value.length > 0 && value === value.trim() && !/[\u0000-\u001f\u007f]/.test(value);
}

function field(picked, file, code) {
  if (!Array.isArray(picked)) throw incomplete(file);
  if (picked[0] === 0) return null;
  if (picked[0] !== 1 || !single(picked[1])) throw fail(file, code);
  return picked[1];
}

export function readModelConfig(home) {
  const file = path.join(home, 'config.toml');
  const raw = read(file);
  const empty = {
    file, exists: raw !== null, model: null, reasoning: null,
    sameAsMain: false, hooksDisabled: false, inlineHooks: false,
  };
  if (raw === null) return empty;
  const out = inspectConfig(normalize(raw), file);
  if (out.agents === false) throw fail(file, 'agents');
  if (out.agents !== true && out.agents !== null) throw incomplete(file);
  if (out.features === false) throw fail(file, 'features');
  if (out.features !== true && out.features !== null) throw incomplete(file);
  const model = field(out.model, file, 'model');
  const reasoning = field(out.reasoning, file, 'reasoning');
  const main = Array.isArray(out.main) && out.main[0] === 1 && typeof out.main[1] === 'string' ? out.main[1] : null;
  let hooksDisabled = false;
  const flag = out.hooksFlag;
  if (!Array.isArray(flag)) throw incomplete(file);
  if (flag[0] === 1) {
    if (typeof flag[1] !== 'boolean') throw fail(file, 'features_hooks');
    hooksDisabled = flag[1] === false;
  } else if (flag[0] !== 0) {
    throw fail(file, 'features_hooks');
  }
  let inlineHooks = false;
  if (out.hooks !== null) {
    if (typeof out.hooks !== 'object' || out.hooks.kind === 'invalid' ||
        !['table', 'list'].includes(out.hooks.kind) || typeof out.hooks.events !== 'boolean') {
      throw fail(file, 'hooks');
    }
    inlineHooks = out.hooks.events;
  }
  return {
    file, exists: true, model, reasoning,
    sameAsMain: model !== null && main !== null && main === model,
    hooksDisabled, inlineHooks,
  };
}

// The model lines join the version=3 body, so the existing managed hash covers them.
export function renderRoleBody(base, model, reasoning) {
  if (model === null) return base;
  const lines = ['model = ' + JSON.stringify(model)];
  if (reasoning !== null) lines.push('model_reasoning_effort = ' + JSON.stringify(reasoning));
  return base.replace(/^description = .*$/m, line => line + '\n' + lines.join('\n'));
}

export function roleHasPinnedModel(raw) {
  const text = normalize(raw ?? '');
  const match = text.match(/^# codex-subagent-kit:managed version=3 role=\w+ template_sha256=[a-f0-9]{64}\n\n([\s\S]*)$/);
  if (!match) return false;
  const header = match[1].split(/^developer_instructions\s*=/m)[0];
  return /^model\s*=\s*"/m.test(header);
}
