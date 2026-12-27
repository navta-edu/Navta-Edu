export function nextLabel(side, rows) {
  for (let i = 0; i <= rows.length; i++) {
    const label = side === 'left' ? String.fromCharCode(65 + i) : String(i + 1);
    if (!rows.some(row => String(row?.label || '').trim().toUpperCase() === label)) return label;
  }
}

export function emptyMatchColumns() {
  const row = label => ({ label, text: '' });
  return { leftTitle: 'Column A', rightTitle: 'Column B',
    left: ['A', 'B', 'C', 'D'].map(row), right: ['1', '2', '3', '4'].map(row) };
}

export function validMatchColumns(value) {
  return ['left', 'right'].every(side => {
    const rows = value?.[side];
    return Array.isArray(rows) && rows.length >= 2 && rows.length <= 10 &&
      rows.every(row => String(row?.label ?? '').trim() && String(row?.text ?? '').trim()) &&
      new Set(rows.map(row => String(row.label).trim().toLowerCase())).size === rows.length;
  });
}

// Older questions saved the same labelled rows in the prompt as well as in
// matchColumns. Only remove an exact suffix, never a sentence from the stem.
export function matchingStem(text, columns) {
  if (typeof text !== 'string' || !validMatchColumns(columns)) return text;
  const expected = ['left', 'right'].flatMap(side => [
    columns[side + 'Title'] || (side === 'left' ? 'Column A' : 'Column B'),
    ...columns[side].map(row => row.label + '. ' + row.text)
  ]);
  const lines = text.split(/\r?\n/);
  let index = lines.length;
  const clean = s => s.trim().replace(/\s+/g, ' ');
  while (expected.length) {
    while (index > 0 && !lines[index - 1].trim()) index--;
    if (!index || clean(lines[--index]) !== clean(expected.pop())) return text;
  }
  return lines.slice(0, index).join('\n').trimEnd();
}
