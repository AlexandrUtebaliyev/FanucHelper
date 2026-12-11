// Правка строк таблицы контура: чистые функции, исходный массив не меняют
const copy = (r) => ({ ...r });
const blankOf = (r) => (r && r.kind !== 'sphere' ? { d: r.d, z: r.z, tag: '' } : { d: '', z: '', tag: '' });

export const removeRow = (rows, i) => rows.filter((_, k) => k !== i).map(copy);

export function insertRow(rows, i, where = 'below') {
  const out = rows.map(copy);
  out.splice(where === 'above' ? i : i + 1, 0, blankOf(rows[i]));
  return out;
}

export function moveRow(rows, i, dir) {
  const out = rows.map(copy), j = i + dir;
  if (j < 0 || j >= out.length) return out;
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}
