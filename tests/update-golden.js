// Явное обновление эталонов: node tests\update-golden.js [имя ...]
// Запись причины в CHANGELOG.md — обязательна (п. 14.9). Статус «проверено на стойке» — tests\golden\status.json (дата).
import { writeFileSync } from 'node:fs';
import { CASES } from './golden/cases.js';
import { goldenText, goldenPath } from './golden/lib.js';

if (!process.env.NODE_TEST_CONTEXT) {
  const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(CASES);
  for (const n of names) {
    if (!CASES[n]) { console.error('Нет эталона: ' + n); process.exitCode = 1; continue; }
    writeFileSync(goldenPath(n), goldenText(n));
    console.log('записан tests/golden/' + n + '.nc');
  }
  console.log('Не забудьте записать причину обновления в CHANGELOG.md.');
}
