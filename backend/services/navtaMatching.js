// The same table shape is used by imports, the bank, test attempts and PYQs.
const clean = value => typeof value === 'string' ? value.trim() :
  typeof value === 'number' && Number.isFinite(value) ? String(value) : '';
const invalid = message => Object.assign(new Error(message), { statusCode: 400 });

function isMatching(input = {}) {
  return input?.responseFormat === 'matching' || input?.isMatchColumnQuestion === true ||
    Boolean(input?.matchColumns?.left?.length || input?.matchColumns?.right?.length);
}

function validateMatchColumns(input) {
  let value = input;
  if (typeof input === 'string') {
    try { value = JSON.parse(input); }
    catch { throw invalid('Enter a valid matching table.'); }
  }
  const result = {};
  for (const side of ['left', 'right']) {
    const title = clean(value?.[side + 'Title']) || (side === 'left' ? 'Column I' : 'Column II');
    if (title.length > 200) throw invalid('Each column heading must be 200 characters or fewer.');
    const rows = value?.[side];
    if (!Array.isArray(rows) || rows.length < 2 || rows.length > 10) {
      throw invalid('Enter 2 to 10 rows in each matching column.');
    }
    const used = new Set();
    result[side + 'Title'] = title;
    result[side] = rows.map(row => {
      const label = clean(row?.label);
      const text = clean(row?.text);
      if (!label || !text || used.has(label)) {
        throw invalid('Each matching row needs text and a unique label within its column.');
      }
      used.add(label);
      return { label, text };
    });
  }
  return result;
}

function matchingFields(input, questionType) {
  if (!isMatching(input)) return {};
  if (questionType !== 'mcq' || (input.answerMode && input.answerMode !== 'single')) {
    throw invalid('Match the Following needs a single-answer MCQ.');
  }
  return { responseFormat: 'matching', matchColumns: validateMatchColumns(input.matchColumns) };
}

module.exports = { validateMatchColumns, isMatching, matchingFields };
