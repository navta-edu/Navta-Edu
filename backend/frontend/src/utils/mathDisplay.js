// Display repairs only. Editors and API requests retain the original source.
const symbols = {
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', theta: 'θ', lambda: 'λ',
  mu: 'μ', pi: 'π', sigma: 'σ', phi: 'φ', omega: 'ω', Delta: 'Δ',
  times: '×', cdot: '·', div: '÷', pm: '±', leq: '≤', geq: '≥', neq: '≠',
  approx: '≈', infty: '∞', rightarrow: '→', leftarrow: '←',
  leftrightarrow: '↔', rightleftharpoons: '⇌', to: '→', circ: '°',
};
const textCommands = 'text|textrm|textbf|mathrm|mathbf|mathit|mathbb|mathcal|operatorname|ce|pu';
const escapedCommands = new RegExp(`\\\\\\\\(?=(?:${textCommands}|frac|sqrt|underline|quad|qquad|${Object.keys(symbols).join('|')})\\b)`, 'g');

export function normaliseMathDisplay(value = '') {
  return String(value ?? '').replace(escapedCommands, '\\');
}

export function readableMathFallback(value = '', mathSegment = false) {
  const source = normaliseMathDisplay(value);
  // Keep ordinary prose, currency, filenames and underscores unchanged.
  if (!mathSegment && !/\\(?:[A-Za-z]+|[%_$#{}])/.test(source)) return source;
  let readable = source
    .replace(/\\underline\s*\{(?:\s|\\(?:quad|qquad|enspace|thinspace)\b)*\}/g, '________')
    .replace(/\\(?:quad|qquad|enspace|thinspace)\b/g, ' ')
    .replace(/\\(?:left|right)\b/g, '')
    .replace(/\\(?:begin|end)\{[^{}]*\}/g, '');
  // Repeated passes handle nested text wrappers without interpreting HTML.
  for (let pass = 0; pass < 4; pass += 1) {
    readable = readable
      .replace(/\\frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, '($1)/($2)')
      .replace(/\\sqrt\s*\{([^{}]*)\}/g, '√($1)')
      .replace(new RegExp(`\\\\(?:${textCommands}|underline)\\s*\\{([^{}]*)\\}`, 'g'), '$1');
  }
  return readable
    .replace(/\\frac\s*\{([^{}]*)\}\s*\{([^{}]*)$/g, '($1)/($2)')
    .replace(/\\sqrt\s*\{([^{}]*)$/g, '√($1)')
    .replace(new RegExp(`\\\\(?:${textCommands})\\s*\\{`, 'g'), '')
    .replace(/\\([A-Za-z]+)\b/g, (_, command) => symbols[command] ?? command)
    .replace(/\\([%_$#{}])/g, '$1')
    .replace(/\\[()[\]]/g, '')
    .replace(/[${}]/g, '')
    .replace(/\\\\/g, ' ; ');
}
