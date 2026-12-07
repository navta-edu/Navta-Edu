const blockedKeys = new Set(['__proto__', 'prototype', 'constructor']);

function headers(req, res, next) {
  res.removeHeader('X-Powered-By');
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Content-Security-Policy': "base-uri 'self'; object-src 'none'; frame-ancestors 'none'",
    'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
  });
  if (process.env.NODE_ENV === 'production' || req.secure || ['navta.in','www.navta.in'].includes(req.hostname)) res.set('Strict-Transport-Security', 'max-age=15552000');
  next();
}

function inputGuard(req, res, next) {
  let remaining = 20000;
  function valid(value, depth = 0) {
    if (depth > 32 || --remaining < 0) return false;
    if (!value || typeof value !== 'object') return true;
    return Object.entries(value).every(([key, item]) => !blockedKeys.has(key) && !key.startsWith('$') && !key.includes('.') && valid(item, depth + 1));
  }
  if (!valid(req.query) || !valid(req.body)) return res.status(400).json({message: 'Unsupported query or input structure.'});
  next();
}

module.exports = {headers, inputGuard};
