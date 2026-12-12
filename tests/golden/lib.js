// Текст эталона: строки программы + комментарий статуса после строки O (латиница), CRLF
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CASES } from './cases.js';

export const dir = dirname(fileURLToPath(import.meta.url));
export const statusOf = () => JSON.parse(readFileSync(join(dir, 'status.json'), 'utf8'));
export const goldenPath = (name) => join(dir, name + '.nc');

export function goldenText(name, status = statusOf()) {
  const lines = CASES[name]();
  const mark = status[name] ? `(GOLDEN CHECKED ${status[name]})` : '(GOLDEN NOT CHECKED)';
  const i = lines.findIndex((l) => /^O\d+/.test(l));
  lines.splice(i + 1, 0, mark);
  return lines.join('\r\n') + '\r\n';
}
