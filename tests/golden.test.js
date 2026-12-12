// v0.2.2, п. 14.9: эталонные программы сравниваются посимвольно; при расхождении выводятся отличающиеся строки
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { CASES } from './golden/cases.js';
import { goldenText, goldenPath, statusOf } from './golden/lib.js';

function diff(a, b) {
  const x = a.split('\r\n'), y = b.split('\r\n'), out = [];
  for (let i = 0; i < Math.max(x.length, y.length) && out.length < 12; i++) if (x[i] !== y[i]) out.push(`строка ${i + 1}: эталон «${x[i] ?? '—'}», получено «${y[i] ?? '—'}»`);
  return out.join('\n');
}

for (const name of Object.keys(CASES)) {
  test(`golden: ${name} совпадает с эталоном посимвольно`, () => {
    assert.ok(existsSync(goldenPath(name)), `нет файла tests/golden/${name}.nc — node tests\\update-golden.js`);
    const want = readFileSync(goldenPath(name), 'utf8'), got = goldenText(name);
    assert.ok(want === got, 'Эталон отличается (обновить явно: node tests\\update-golden.js и записать причину в CHANGELOG):\n' + diff(want, got));
  });
}
test('golden: эталоны в CRLF, в шапке — статус (GOLDEN NOT CHECKED) / (GOLDEN CHECKED дата) латиницей', () => {
  const st = statusOf();
  for (const name of Object.keys(CASES)) {
    const t = readFileSync(goldenPath(name), 'utf8');
    assert.ok(t.includes('\r\n') && !/[^\r]\n/.test(t), name + ': нужен CRLF');
    const mark = t.split('\r\n')[2];
    assert.match(mark, st[name] ? /^\(GOLDEN CHECKED .+\)$/ : /^\(GOLDEN NOT CHECKED\)$/);
    assert.ok(/^[\x20-\x7e\r\n]*$/.test(t), name + ': только латиница и ASCII');
  }
});
test('golden: в эталонах нет повторов N и P/Q указывают на реальные кадры', () => {
  for (const name of Object.keys(CASES)) {
    const l = goldenText(name).split('\r\n');
    const ns = l.map((x) => (x.match(/^N(\d+)\b/) || [])[1]).filter(Boolean);
    assert.equal(new Set(ns).size, ns.length, name + ': повтор N');
    for (const x of l.filter((s) => /G7[0-3] .*P\d+ Q\d+/.test(s))) {
      const [, p, q] = x.match(/P(\d+) Q(\d+)/);
      assert.ok(ns.includes(p) && ns.includes(q), name + ': ' + x);
    }
  }
});
