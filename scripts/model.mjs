import path from 'node:path';
import { createRequire } from 'node:module';
import { normalize, read } from './files.mjs';

const require = createRequire(import.meta.url);
const { parse, TomlDate } = require('./vendor/smol-toml/dist/index.cjs');

const ERRORS = {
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

const isTable = value => value !== null && typeof value === 'object' &&
  !Array.isArray(value) && !(value instanceof TomlDate);

function truthy(value) {
  if (Array.isArray(value)) return value.length > 0;
  if (isTable(value)) return Object.keys(value).length > 0;
  if (typeof value === 'number') return value !== 0 || Number.isNaN(value);
  if (typeof value === 'bigint') return value !== 0n;
  if (typeof value === 'string') return value.length > 0;
  return Boolean(value);
}

function single(value) {
  return typeof value === 'string' && value.length > 0 && value === value.trim() && !/[\u0000-\u001f\u007f]/.test(value);
}

function field(value, file, code) {
  if (value === undefined) return null;
  if (!single(value)) throw fail(file, code);
  return value;
}

function inspectConfig(text, file) {
  let config;
  try {
    config = parse(text, { useLegacyDate: true, integersAsBigInt: 'asNeeded' });
  } catch {
    throw fail(file, 'toml');
  }
  if (!isTable(config)) throw fail(file, 'toml');

  const agents = config.agents;
  if (agents !== undefined && !isTable(agents)) throw fail(file, 'agents');
  const model = field(agents?.default_subagent_model, file, 'model');
  const reasoning = field(agents?.default_subagent_reasoning_effort, file, 'reasoning');

  const main = typeof config.model === 'string' ? config.model : null;

  const features = config.features;
  if (features !== undefined && !isTable(features)) throw fail(file, 'features');
  const hooksFlag = features?.hooks;
  if (hooksFlag !== undefined && typeof hooksFlag !== 'boolean') throw fail(file, 'features_hooks');

  let inlineHooks = false;
  const hooks = config.hooks;
  if (hooks !== undefined) {
    if (isTable(hooks)) {
      inlineHooks = Object.entries(hooks).some(([key, value]) => key !== 'state' && truthy(value));
    } else if (Array.isArray(hooks)) {
      inlineHooks = hooks.length > 0;
    } else {
      throw fail(file, 'hooks');
    }
  }

  return {
    model, reasoning,
    sameAsMain: model !== null && main !== null && main === model,
    hooksDisabled: hooksFlag === false, inlineHooks,
  };
}

export function readModelConfig(home) {
  const file = path.join(home, 'config.toml');
  const raw = read(file);
  if (raw === null) {
    return { file, exists: false, model: null, reasoning: null, sameAsMain: false, hooksDisabled: false, inlineHooks: false };
  }
  return { file, exists: true, ...inspectConfig(normalize(raw), file) };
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
