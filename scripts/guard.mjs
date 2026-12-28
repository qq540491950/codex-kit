import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Plan, hash, normalize, read } from './files.mjs';

const templateFile = fileURLToPath(new URL('../templates/codex-kit-guard.cjs', import.meta.url));
const parserFile = fileURLToPath(new URL('./vendor/smol-toml/dist/index.cjs', import.meta.url));
const parserMarker = '/* __CODEX_KIT_TOML__ */';
const SCRIPT_NAME = 'codex-kit-guard.cjs';
const HOOKS_NAME = 'hooks.json';
const STATE_NAME = 'codex-kit-guard.state.json';
const ALERTS_NAME = 'codex-kit-alerts.jsonl';
const EVENTS = ['PreToolUse', 'PreModelRequest'];
const MATCHER = '^(?:spawn_agent|resume_agent|Agent|(?:multi_agent(?:_v\\d+)?|collaboration(?:_v\\d+)?)(?:__|[.:/-]?)(?:spawn_agent|resume_agent|Agent))$';
const MARKER_START = 'codex-subagent-kit:managed';
const MARKER = /^codex-subagent-kit:managed version=3 kind=guard event=(PreToolUse|PreModelRequest) sha256=([a-f0-9]{64})$/;
const STATE_FORMAT = 'codex-subagent-kit-guard-state';
const MAX_ALERTS = 65536;
const DEFAULT_STYLE = { bom: false, eol: '\n', indent: '  ', newline: '\n' };

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
const clone = value => JSON.parse(JSON.stringify(value));

function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (isObject(value)) {
    return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
  }
  return JSON.stringify(value);
}

const sameJson = (left, right) => canonical(left) === canonical(right);

function detectStyle(raw) {
  const bom = typeof raw === 'string' && raw.startsWith('\uFEFF');
  const text = raw === null ? '' : raw.slice(bom ? 1 : 0);
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const newline = text.endsWith('\r\n') ? '\r\n' : text.endsWith('\n') ? '\n' : '';
  const multiline = text.includes('\n');
  const indent = multiline ? (text.match(/\r?\n([ \t]+)"/)?.[1] ?? '  ') : '';
  return { bom, eol, indent, newline };
}

function validStyle(style) {
  return isObject(style) && typeof style.bom === 'boolean' &&
    ['\n', '\r\n'].includes(style.eol) && typeof style.indent === 'string' && /^[ \t]{0,32}$/.test(style.indent) &&
    ['', '\n', '\r\n'].includes(style.newline);
}

function serialize(value, style) {
  const text = JSON.stringify(value, null, style.indent);
  return (style.bom ? '\uFEFF' : '') + text.replace(/\n/g, style.eol) + style.newline;
}

function parseHooks(raw, file) {
  if (raw === null) return { root: {}, style: DEFAULT_STYLE };
  const text = raw.startsWith('\uFEFF') ? raw.slice(1) : raw;
  let root;
  try {
    root = JSON.parse(text);
  } catch {
    throw new Error('hooks.json 不是有效 JSON，已保留 ' + file);
  }
  if (!isObject(root)) throw new Error('hooks.json 顶层不是对象，已保留 ' + file);
  return { root, style: detectStyle(raw) };
}

function entryHash(event, matcher, handler) {
  const core = { ...handler };
  delete core.statusMessage;
  return hash(canonical({ event, matcher: matcher ?? null, handler: core }));
}

function referencesGuard(handler) {
  return ['command', 'commandWindows'].some(key =>
    typeof handler[key] === 'string' && handler[key].toLowerCase().includes(SCRIPT_NAME));
}

function collectManaged(root, file) {
  const records = [];
  if (root.hooks === undefined) return records;
  if (!isObject(root.hooks)) throw new Error('hooks.json 中 hooks 结构异常，已保留 ' + file);
  for (const event of EVENTS) {
    if (hasOwn(root.hooks, event) && !Array.isArray(root.hooks[event])) {
      throw new Error('hooks.json 中 ' + event + ' 结构异常，已保留 ' + file);
    }
  }
  let invalid = false;
  let orphan = false;
  for (const [event, groups] of Object.entries(root.hooks)) {
    if (!Array.isArray(groups)) continue;
    groups.forEach((group, gi) => {
      if (!isObject(group) || !Array.isArray(group.hooks)) return;
      group.hooks.forEach((handler, hi) => {
        if (!isObject(handler)) return;
        const status = typeof handler.statusMessage === 'string' ? handler.statusMessage : '';
        if (status.startsWith(MARKER_START)) {
          const match = status.match(MARKER);
          if (!match || match[1] !== event || !EVENTS.includes(event) ||
              match[2] !== entryHash(event, group.matcher, handler)) {
            invalid = true;
            return;
          }
          records.push({ event, gi, hi, group, handler });
        } else if (referencesGuard(handler)) {
          orphan = true;
        }
      });
    });
  }
  if (invalid) throw new Error('受管 Hook 条目已被修改或标记异常，已保留 ' + file);
  if (orphan) throw new Error('hooks.json 中存在引用同名脚本但未带本包托管标记的条目，已保留 ' + file);
  for (const event of EVENTS) {
    if (records.filter(record => record.event === event).length > 1) {
      throw new Error('受管 Hook 条目重复，已保留 ' + file);
    }
  }
  return records;
}

function readTemplate() {
  const body = normalize(read(templateFile) ?? '').trim();
  if (!body.includes(parserMarker) || !body.includes('/* __CODEX_KIT_GUARD_CONFIG__ */ null')) {
    throw new Error('模型守卫模板缺失或异常 ' + templateFile);
  }
  return body;
}

function renderScript(template) {
  // Keep the installed Hook self-contained, including the parser's BSD license.
  const parser = normalize(read(parserFile) ?? '').trim();
  if (!parser) throw new Error('TOML 解析器缺失或为空 ' + parserFile);
  const config = { version: 3, alerts: ALERTS_NAME, maxAlertBytes: MAX_ALERTS };
  const body = template.replace('/* __CODEX_KIT_GUARD_CONFIG__ */ null', () => JSON.stringify(config))
    .replace(parserMarker, () => parser);
  return `// codex-subagent-kit:managed version=3 kind=guard sha256=${hash(body)}\n\n${body}\n`;
}

function scriptInfo(raw, file) {
  if (raw === null) return { kind: 'absent', text: null };
  const text = normalize(raw);
  if (!text.startsWith('// codex-subagent-kit:managed')) return { kind: 'unknown', text: null };
  const match = text.match(/^\/\/ codex-subagent-kit:managed version=3 kind=guard sha256=([a-f0-9]{64})\n\n([\s\S]*)$/);
  if (!match || hash(match[2].trim()) !== match[1]) {
    throw new Error('模型守卫脚本已被修改或标记异常，已保留 ' + file);
  }
  return { kind: 'managed', text };
}

function parseState(raw, file) {
  if (raw === null) return null;
  const text = raw.startsWith('\uFEFF') ? raw.slice(1) : raw;
  let state;
  try {
    state = JSON.parse(text);
  } catch {
    throw new Error('模型守卫状态文件损坏，已保留 ' + file);
  }
  const meta = isObject(state) ? state.meta : null;
  if (!isObject(state) || state.format !== STATE_FORMAT || state.version !== 3 || !isObject(meta) ||
      typeof meta.exists !== 'boolean' || typeof meta.hadHooks !== 'boolean' ||
      !Array.isArray(meta.emptyEvents) || !meta.emptyEvents.every(name => typeof name === 'string') ||
      new Set(meta.emptyEvents).size !== meta.emptyEvents.length || !validStyle(meta.format) ||
      typeof state.sha256 !== 'string' || state.sha256 !== hash(canonical(meta))) {
    throw new Error('模型守卫状态文件无效或被修改，已保留 ' + file);
  }
  return state;
}

function metaFromRoot(root, style, exists) {
  const hooks = isObject(root.hooks) ? root.hooks : null;
  const emptyEvents = hooks ? Object.keys(hooks).filter(name => Array.isArray(hooks[name]) && hooks[name].length === 0) : [];
  return {
    exists,
    hadHooks: Boolean(hooks && hasOwn(root, 'hooks')),
    emptyEvents,
    format: { bom: style.bom, eol: style.eol, indent: style.indent, newline: style.newline },
  };
}

function renderState(meta) {
  const payload = {
    exists: meta.exists,
    hadHooks: meta.hadHooks,
    emptyEvents: [...meta.emptyEvents],
    format: { bom: meta.format.bom, eol: meta.format.eol, indent: meta.format.indent, newline: meta.format.newline },
  };
  return JSON.stringify({ format: STATE_FORMAT, version: 3, meta: payload, sha256: hash(canonical(payload)) }, null, 2) + '\n';
}

function hookCommand(scriptFile) {
  const node = process.execPath;
  if (process.platform === 'win32') {
    for (const value of [node, scriptFile]) {
      if (/["$`%^\u0000-\u001f\u007f\u0085\u2028\u2029]/.test(value)) {
        throw new Error('路径包含无法安全用于 Windows Hook 命令的字符，已停止 ' + value);
      }
    }
    const quote = value => '"' + value + '"';
    // Works when the Codex host shell is cmd.exe, Windows PowerShell or pwsh.
    // PowerShell cannot start with a quoted executable path; cmd.exe needs call for quoted targets.
    return 'cmd.exe /d /v:off /s /c call ' + quote(node) + ' ' + quote(scriptFile);
  }
  if (/[\u0000-\u001f\u007f]/.test(node) || /[\u0000-\u001f\u007f]/.test(scriptFile)) {
    throw new Error('路径包含控制字符，无法安全生成 Hook 命令 ' + scriptFile);
  }
  const quote = value => "'" + value.replace(/'/g, "'\\''") + "'";
  return quote(node) + ' ' + quote(scriptFile);
}

function managedHandler(event, command) {
  // PreModelRequest 保持同步（不写 async），并使用较短超时：
  // 实测异步观察在短进程退出时会连续丢失告警；该事件仍只观察，不设置 onFailure。
  const handler = event === 'PreToolUse'
    ? { type: 'command', command, timeout: 10, onFailure: 'block' }
    : { type: 'command', command, timeout: 3 };
  const matcher = event === 'PreToolUse' ? MATCHER : undefined;
  handler.statusMessage = `${MARKER_START} version=3 kind=guard event=${event} sha256=${entryHash(event, matcher, handler)}`;
  return handler;
}

function mergeInstall(root, byEvent, command) {
  const next = clone(root);
  if (!isObject(next.hooks)) next.hooks = {};
  for (const event of EVENTS) {
    const handler = managedHandler(event, command);
    const record = byEvent.get(event);
    if (record) {
      const groups = next.hooks[event];
      const group = Array.isArray(groups) ? groups[record.gi] : null;
      if (!isObject(group) || !Array.isArray(group.hooks) || !isObject(group.hooks[record.hi])) {
        throw new Error('受管 Hook 条目位置异常，已保留 ' + event);
      }
      if (event === 'PreToolUse') group.matcher = MATCHER;
      else delete group.matcher;
      group.hooks[record.hi] = handler;
    } else {
      if (!Array.isArray(next.hooks[event])) next.hooks[event] = [];
      next.hooks[event].push(event === 'PreToolUse' ? { matcher: MATCHER, hooks: [handler] } : { hooks: [handler] });
    }
  }
  return next;
}

function removeManaged(root, byEvent, meta) {
  const next = clone(root);
  if (!isObject(next.hooks)) return next;
  for (const event of EVENTS) {
    const record = byEvent.get(event);
    if (!record) continue;
    const groups = next.hooks[event];
    if (!Array.isArray(groups)) continue;
    const group = groups[record.gi];
    if (!isObject(group) || !Array.isArray(group.hooks)) continue;
    const others = group.hooks.filter((_, index) => index !== record.hi);
    if (others.length) group.hooks = others;
    else groups.splice(record.gi, 1);
    if (!groups.length) {
      if (meta && meta.emptyEvents.includes(event)) next.hooks[event] = [];
      else delete next.hooks[event];
    }
  }
  if (!Object.keys(next.hooks).length) {
    if (meta && meta.hadHooks) next.hooks = {};
    else delete next.hooks;
  }
  return next;
}

const isEmptyRoot = value => isObject(value) && Object.keys(value).length === 0;

export function planGuard({ home, plan = new Plan(), remove = false, status = false } = {}) {
  if (typeof home !== 'string' || !home.trim()) throw new Error('缺少 CODEX_HOME');
  const dir = path.resolve(home);
  const hooksFile = path.join(dir, HOOKS_NAME);
  const scriptFile = path.join(dir, SCRIPT_NAME);
  const stateFile = path.join(dir, STATE_NAME);

  const hooksRaw = read(hooksFile);
  const scriptRaw = read(scriptFile);
  const stateRaw = read(stateFile);
  const parsed = parseHooks(hooksRaw, hooksFile);
  const state = parseState(stateRaw, stateFile);
  const records = collectManaged(parsed.root, hooksFile);
  const script = scriptInfo(scriptRaw, scriptFile);
  const byEvent = new Map(records.map(record => [record.event, record]));
  const hadManaged = records.length > 0 || script.kind === 'managed';

  const conflicts = [];
  if (script.kind === 'unknown') {
    if (!remove) conflicts.push('模型守卫同名脚本不是本包托管，已保留 ' + scriptFile);
    else if (records.length) conflicts.push('hooks.json 含托管 Hook，但同名脚本不是本包托管，已保留 ' + scriptFile);
  }
  if (conflicts.length) throw new Error(conflicts.join('\n'));

  let nextHooks = hooksRaw;
  let nextScript = scriptRaw;
  let nextState = stateRaw;

  if (!remove) {
    const template = readTemplate();
    nextScript = renderScript(template);
    const desired = mergeInstall(parsed.root, byEvent, hookCommand(scriptFile));
    nextHooks = sameJson(parsed.root, desired) ? hooksRaw : serialize(desired, parsed.style);
    let meta;
    if (state) meta = state.meta;
    else if (records.length) {
      const residual = removeManaged(parsed.root, byEvent, null);
      meta = metaFromRoot(residual, parsed.style, hooksRaw !== null);
    } else meta = metaFromRoot(parsed.root, parsed.style, hooksRaw !== null);
    nextState = renderState(meta);
  } else {
    nextScript = script.kind === 'managed' ? null : scriptRaw;
    if (records.length === 0) {
      nextHooks = hooksRaw;
    } else if (hooksRaw !== null) {
      const meta = state ? state.meta : null;
      const residual = removeManaged(parsed.root, byEvent, meta);
      if (meta && !meta.exists && isEmptyRoot(residual)) nextHooks = null;
      else nextHooks = serialize(residual, meta ? meta.format : parsed.style);
    } else nextHooks = null;
    nextState = state === null ? stateRaw : null;
  }

  if (status) {
    console.log('模型守卫');
    const hookState = !records.length
      ? '未安装'
      : records.length === EVENTS.length
        ? (nextHooks === hooksRaw ? '已托管且最新' : '已托管，需要同步')
        : `仅托管 ${records.length}/${EVENTS.length} 条，需要同步`;
    const scriptState = script.kind === 'unknown'
      ? '同名非托管文件，已保留'
      : script.kind === 'absent'
        ? (records.length ? '缺失，需要同步' : '未安装')
        : (nextScript === scriptRaw ? '已托管且最新' : '已托管，需要同步');
    console.log(`hooks.json  ${hookState}`);
    console.log(`${SCRIPT_NAME}  ${scriptState}`);
  }

  plan.set(hooksFile, hooksRaw, nextHooks);
  plan.set(scriptFile, scriptRaw, nextScript);
  plan.set(stateFile, stateRaw, nextState);
  return hadManaged;
}
