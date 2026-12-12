// Обновляет sw.js по файлам проекта: список ASSETS, номер версии из js\version.js и имя кэша fh-v<версия>-<метка> (запуск: node tools\sw-list.js).
import { readdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { VERSION } from '../js/version.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SKIP = new Set(['tests', 'design', 'tools', 'node_modules', '.git']);
const EXT = /\.(js|css|html|svg|webmanifest|json|png)$/;

function walk(dir, out = []) {
  for (const n of readdirSync(dir)) {
    if (SKIP.has(n)) continue;
    const p = join(dir, n);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (EXT.test(n) && n !== 'sw.js' && n !== 'package.json') out.push('./' + relative(root, p).split('\\').join('/'));
  }
  return out;
}

export function assetList() { return ['./', ...walk(root).sort()]; }

// Текст sw.js с новым списком файлов, версией и именем кэша
export function renderSw(sw, list, version, stamp) {
  const body = 'const ASSETS = [\n' + list.map((a) => `  '${a}',`).join('\n') + '\n];';
  return sw
    .replace(/const ASSETS = \[[\s\S]*?\];/, () => body)
    .replace(/const VERSION = '[^']*'/, () => `const VERSION = '${version}'`)
    .replace(/const CACHE = 'fh-v[^']*'/, () => `const CACHE = 'fh-v${version}-${stamp}'`);
}

if (process.argv[1] && process.argv[1].endsWith('sw-list.js') && !process.env.NODE_TEST_CONTEXT) {
  const sw = readFileSync(join(root, 'sw.js'), 'utf8');
  const list = assetList();
  writeFileSync(join(root, 'sw.js'), renderSw(sw, list, VERSION, Date.now().toString(36)));
  console.log('sw.js: ' + list.length + ' файлов, версия ' + VERSION);
}
