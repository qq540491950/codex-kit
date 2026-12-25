import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const roles = ['researcher', 'implementer', 'tester'];
export const normalize = text => text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
export const hash = text => crypto.createHash('sha256').update(text).digest('hex');

export function checkDirectory(dir) {
  const stat = fs.lstatSync(dir, { throwIfNoEntry: false });
  if (stat && !stat.isDirectory()) throw new Error('拒绝操作链接或非目录路径 ' + dir);
}

export function read(file) {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!stat) return null;
  if (!stat.isFile()) throw new Error('拒绝操作链接或非普通文件 ' + file);
  const data = fs.readFileSync(file);
  const text = data.toString('utf8');
  if (!Buffer.from(text).equals(data)) throw new Error('文件不是有效 UTF-8，已保留 ' + file);
  return text;
}

// v1 only supplied implementer and omitted the role field.
export function roleVersion(file, name, raw) {
  const text = normalize(raw ?? '');
  if (!text.startsWith('# codex-subagent-kit:managed')) return null;
  const match = text.match(/^# codex-subagent-kit:managed version=([123])(?: role=(\w+))? template_sha256=([a-f0-9]{64})\n\n([\s\S]*)$/);
  if (!match || (match[2] ?? (match[1] === '1' ? 'implementer' : null)) !== name ||
      hash(match[4].trim()) !== match[3]) {
    throw new Error('角色已被修改或标记异常，已保留 ' + file);
  }
  return match[1];
}

function replaceFile(file, next, mode) {
  if (next === null) return fs.unlinkSync(file);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = file + '.tmp-' + crypto.randomUUID();
  try {
    fs.writeFileSync(temp, next, { flag: 'wx', mode: mode ?? 0o600 });
    if (mode !== undefined && process.platform !== 'win32') fs.chmodSync(temp, mode);
    fs.renameSync(temp, file);
  } finally {
    if (fs.existsSync(temp)) fs.unlinkSync(temp);
  }
}

// Validate every change first. Multiple subdirectories may share a Git file.
export class Plan {
  changes = new Map();
  directories = new Set();

  current(file) {
    return this.changes.has(file) ? this.changes.get(file).next : read(file);
  }

  set(file, before, next) {
    if (before === next) return;
    const previous = this.changes.get(file);
    if (previous) previous.next = next;
    else this.changes.set(file, { before, next, mode: fs.statSync(file, { throwIfNoEntry: false })?.mode });
  }

  apply(dryRun) {
    const done = [];
    try {
      for (const [file, change] of this.changes) {
        const { before, next, mode } = change;
        const action = next === null ? '删除' : before === null ? '新建' : '更新';
        console.log((dryRun ? '[预览] ' : '') + action + ' ' + file);
        if (dryRun) continue;
        if (read(file) !== before) throw new Error('文件在检查后发生变化 ' + file);
        replaceFile(file, next, mode);
        done.push([file, change]);
      }
    } catch (error) {
      for (const [file, { before, next, mode }] of done.reverse()) {
        try {
          if (read(file) !== next) throw new Error('文件再次变动');
          replaceFile(file, before, mode);
        } catch (rollbackError) {
          console.error('无法回滚', file, rollbackError.message);
        }
      }
      throw error;
    }
    for (const dir of this.directories) {
      if (dryRun) console.log('[预览] 仅在目录为空时移除 ' + dir);
      else {
        try {
          fs.rmdirSync(dir);
          console.log('移除空目录 ' + dir);
        } catch (error) {
          if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(error.code)) throw error;
        }
      }
    }
    if (!this.changes.size) console.log('无需修改文件。');
  }
}
