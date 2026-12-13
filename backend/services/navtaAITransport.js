// Shared admission and backoff for the Gemini requests made by all imports.
// Alternate models are used only when explicitly configured by the operator.
const RETRYABLE = new Set([429, 500, 502, 503, 504]);
const wait = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

function busyError(retryAfter = 30) {
  return Object.assign(new Error('NAVTA AI is temporarily busy. Please retry the analysis shortly.'), {
    statusCode: 503, code: 'NAVTA_AI_BUSY', retryable: true,
    retryAfter: Math.max(1, Math.min(300, Math.ceil(Number(retryAfter) || 30))),
  });
}

function temporaryError(retryAfter, status = 503, quota) {
  if (status !== 429) return busyError(retryAfter);
  return Object.assign(new Error('The AI scanning limit was reached. Please wait briefly and retry this analysis.'), {
    statusCode: 429, code: 'NAVTA_AI_RATE_LIMIT', retryable: true,
    retryAfter: Math.max(1, Math.min(300, Math.ceil(Number(retryAfter) || 30))),
    ...(quota ? { quota } : {}),
  });
}

function retrySeconds(response, data, now) {
  const header = response?.headers?.get?.('retry-after');
  const numeric = Number(header);
  if (header && Number.isFinite(numeric) && numeric >= 0) return numeric;
  const date = header && Date.parse(header);
  if (Number.isFinite(date)) return Math.max(0, (date - now) / 1000);
  for (const detail of Array.isArray(data?.error?.details) ? data.error.details : []) {
    if (!String(detail?.['@type'] || '').endsWith('google.rpc.RetryInfo')) continue;
    const duration = detail.retryDelay;
    const seconds = typeof duration === 'string' && /^\d+(?:\.\d+)?s$/.test(duration)
      ? Number(duration.slice(0, -1))
      : Number(duration?.seconds) + Number(duration?.nanos || 0) / 1e9;
    if (Number.isFinite(seconds) && seconds >= 0) return seconds;
  }
  const match = String(data?.error?.message || '').match(/retry\s+in\s+([\d.]+)s/i);
  return match ? Number(match[1]) : null;
}

function nextPacificMidnight(timestamp) {
  const formatter = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  const parts = value => Object.fromEntries(formatter.formatToParts(new Date(value)).filter(part => part.type !== 'literal').map(part => [part.type, Number(part.value)]));
  const today = parts(timestamp);
  const target = Date.UTC(today.year, today.month - 1, today.day + 1);
  let candidate = target + 8 * 60 * 60 * 1000;
  // Resolve the next calendar midnight in Pacific time, including DST changes.
  for (let iteration = 0; iteration < 3; iteration += 1) {
    const local = parts(candidate);
    const delta = target - Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute, local.second);
    if (!delta) break;
    candidate += delta;
  }
  return new Date(candidate).toISOString();
}

function quotaDiagnostic(data, model, timestamp) {
  const details = Array.isArray(data?.error?.details) ? data.error.details : [];
  const violations = details.flatMap(detail => Array.isArray(detail?.violations) ? detail.violations : []);
  const read = violation => {
    const names = [violation?.quotaId, violation?.quotaMetric].filter(name => typeof name === 'string').join(' ');
    const value = violation?.quotaValue;
    const numeric = typeof value === 'number' || typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
    return {
      window: /per[_-]?day|daily/i.test(names) ? 'day' : /per[_-]?minute|\brpm\b|\btpm\b/i.test(names) ? 'minute' : 'unknown',
      resource: /token/i.test(names) ? 'tokens' : /request/i.test(names) ? 'requests' : 'unknown',
      ...(Number.isSafeInteger(numeric) && numeric >= 0 && numeric <= 1e9 ? { limit: numeric } : {}),
    };
  };
  const quotas = violations.map(read);
  // A zero allowance means the model/project has no usable quota, rather than
  // evidence that a positive daily allowance was consumed. Do not guess a reset.
  const selected = quotas.find(quota => quota.limit === 0) || quotas.find(quota => quota.window === 'day') || quotas[0] || { window: 'unknown', resource: 'unknown' };
  const safeModel = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(model) ? model : undefined;
  const quota = { ...selected, ...(safeModel ? { model: safeModel } : {}) };
  return { quota, unavailable: quota.limit === 0,
    ...(quota.window === 'day' && quota.limit !== 0 ? { dailyResetAt: nextPacificMidnight(timestamp) } : {}) };
}

function publicQuotaMetadata(error) {
  if (!['NAVTA_AI_QUOTA', 'NAVTA_AI_QUOTA_UNAVAILABLE', 'NAVTA_AI_RATE_LIMIT'].includes(error?.code) ||
      !error.quota || typeof error.quota !== 'object' || Array.isArray(error.quota)) return {};
  const value = error.quota;
  const quota = {
    window: ['day', 'minute', 'unknown'].includes(value.window) ? value.window : 'unknown',
    resource: ['requests', 'tokens', 'unknown'].includes(value.resource) ? value.resource : 'unknown',
    ...(Number.isSafeInteger(value.limit) && value.limit >= 0 && value.limit <= 1e9 ? { limit: value.limit } : {}),
    ...(typeof value.model === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(value.model) ? { model: value.model } : {}),
  };
  const reset = error.dailyResetAt;
  const validReset = typeof reset === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(reset) && Number.isFinite(Date.parse(reset));
  return { quota, ...(error.code === 'NAVTA_AI_QUOTA' && quota.window === 'day' && quota.limit !== 0 && validReset ? { dailyResetAt: new Date(reset).toISOString() } : {}) };
}

function gate(capacity, queueLimit) {
  let active = 0;
  const queue = [];
  function release() {
    const next = queue.shift();
    if (next) {
      clearTimeout(next.timer);
      next.resolve(release);
    } else active -= 1;
  }
  return remaining => {
    if (remaining <= 0) return Promise.reject(busyError());
    if (active < capacity) {
      active += 1;
      return Promise.resolve(release);
    }
    if (queue.length >= queueLimit) return Promise.reject(busyError());
    return new Promise((resolve, reject) => {
      const ticket = { resolve };
      ticket.timer = setTimeout(() => {
        const index = queue.indexOf(ticket);
        if (index !== -1) queue.splice(index, 1);
        reject(busyError());
      }, remaining);
      queue.push(ticket);
    });
  };
}

function createGeminiRequester({
  apiKey, model, apiBase, timeoutMs = 90000, totalTimeoutMs = 180000,
  maxAttempts = 5, concurrency = 2, queueLimit = 30, fallbackModels = [], requestsPerMinute = 12,
  fetchImpl = (...args) => fetch(...args), sleep = wait, now = Date.now,
  random = Math.random, logger = console,
}) {
  const models = [...new Set([model, ...fallbackModels].map(value => String(value || '').trim()).filter(Boolean))].slice(0, 3);
  const acquire = gate(Math.max(1, Math.min(6, concurrency)), Math.max(0, queueLimit));
  const cooldowns = new Map();
  const cooldownStatuses = new Map();
  const nextStarts = new Map();
  // A zero value is available only for injected test transports. The real
  // service configuration below always uses a bounded positive rate.
  const rate = requestsPerMinute === 0 ? 0 : Math.max(1, Math.min(60, Math.floor(Number(requestsPerMinute) || 12)));
  const spacing = rate ? 60000 / rate : 0;
  return async function request({ parts, maxOutputTokens = 16384 }) {
    if (!apiKey || !models.length) {
      throw Object.assign(new Error('NAVTA AI is not configured. An administrator needs to check the AI service settings.'), {
        statusCode: 503, code: 'NAVTA_AI_CONFIGURATION', retryable: false,
      });
    }
    const deadline = now() + totalTimeoutMs;
    const release = await acquire(deadline - now());
    let lastRetryAfter = 30;
    let lastStatus = 503;
    let lastQuota;
    const requestFailure = (seconds = lastRetryAfter) => temporaryError(seconds, lastStatus, lastQuota);
    try {
      const body = JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: {
        temperature: 0.05, responseMimeType: 'application/json', maxOutputTokens,
      } });
      for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        // Give the primary model two attempts before using any configured fallback.
        const currentModel = models[Math.min(Math.floor((attempt - 1) / 2), models.length - 1)];
        while (true) {
          if (deadline <= now()) throw requestFailure();
          const cooldown = Math.max(0, (cooldowns.get(currentModel) || 0) - now());
          const pacing = Math.max(0, (nextStarts.get(currentModel) || 0) - now());
          const delay = Math.max(cooldown, pacing);
          if (delay <= 0) {
            // This synchronous claim happens for EVERY physical attempt. Other
            // imports waking on the same tick must claim the following slot.
            if (spacing) nextStarts.set(currentModel, now() + spacing);
            break;
          }
          if (delay >= deadline - now()) {
            const status = pacing >= cooldown || cooldownStatuses.get(currentModel) === 429 ? 429 : lastStatus;
            throw temporaryError(Math.ceil(delay / 1000), status, lastQuota);
          }
          await sleep(delay);
          // Another in-flight request may have extended the shared cooldown
          // while this request was asleep. Never retry before that advice.
        }
        const remaining = deadline - now();
        if (remaining <= 0) throw requestFailure();
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), Math.min(timeoutMs, remaining));
        let retryable = false;
        try {
          const endpoint = `${apiBase}/models/${encodeURIComponent(currentModel)}:generateContent`;
          const response = await fetchImpl(endpoint, {
            method: 'POST', signal: controller.signal,
            headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'x-goog-api-key': apiKey },
            body,
          });
          const text = await response.text();
          let data;
          try { data = text ? JSON.parse(text) : {}; } catch { data = null; }
          if (!response.ok) {
            const diagnostic = response.status === 429 ? quotaDiagnostic(data, currentModel, now()) : null;
            if (diagnostic?.unavailable || diagnostic?.quota.window === 'day') {
              const unavailable = diagnostic.unavailable;
              throw Object.assign(new Error(unavailable
                ? 'The AI provider reports a zero allowance for this model. An administrator needs to check model access and project quota; a daily reset may not resolve it.'
                : 'The AI daily quota has been reached. It normally resets at midnight Pacific time. Retry after the reset or ask an administrator to check the project quota.'), {
                statusCode: 429, code: unavailable ? 'NAVTA_AI_QUOTA_UNAVAILABLE' : 'NAVTA_AI_QUOTA', retryable: false,
                quota: diagnostic.quota,
                ...(diagnostic.dailyResetAt ? { dailyResetAt: diagnostic.dailyResetAt } : {}),
              });
            }
            if (!RETRYABLE.has(response.status)) {
              const configuration = [401, 403, 404].includes(response.status);
              throw Object.assign(new Error(configuration
                ? 'NAVTA AI access is unavailable. An administrator needs to check the AI service settings.'
                : 'NAVTA AI could not read this request. Please check the selected file and import options.'), {
                statusCode: configuration ? 503 : 400,
                code: configuration ? 'NAVTA_AI_CONFIGURATION' : 'NAVTA_AI_REQUEST', retryable: false,
              });
            }
            retryable = true;
            lastStatus = response.status;
            lastQuota = diagnostic?.quota;
            const advised = retrySeconds(response, data, now());
            if (Number.isFinite(advised)) lastRetryAfter = Math.max(1, Math.ceil(advised));
            const backoff = Math.min(2000 * 2 ** (attempt - 1), 30000) * (0.75 + random() * 0.5);
            const delay = Math.max(backoff, Number.isFinite(advised) ? advised * 1000 : 0);
            if (now() + delay >= (cooldowns.get(currentModel) || 0)) {
              cooldowns.set(currentModel, now() + delay);
              cooldownStatuses.set(currentModel, response.status);
            }
          } else {
            const modelText = (data?.candidates || []).map(candidate => (candidate?.content?.parts || [])
              .filter(part => !part.thought && typeof part.text === 'string').map(part => part.text).join('\n').trim()).find(Boolean);
            if (modelText) return modelText;
            const blocked = data?.promptFeedback?.blockReason || (data?.candidates || []).some(candidate =>
              ['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'RECITATION'].includes(candidate.finishReason));
            if (blocked) throw Object.assign(new Error('The AI service could not analyse this content. Please check the file before trying again.'), {
              statusCode: 400, code: 'NAVTA_AI_CONTENT', retryable: false,
            });
            // Empty or malformed gateway responses can be transient too.
            retryable = true;
            lastStatus = 502;
            lastQuota = undefined;
          }
        } catch (error) {
          if (error?.retryable === false || ['NAVTA_AI_BUSY', 'NAVTA_AI_RATE_LIMIT'].includes(error?.code)) throw error;
          if (error?.name !== 'AbortError' && !(error instanceof TypeError)) throw error;
          retryable = true;
          lastStatus = error?.name === 'AbortError' ? 504 : 503;
          lastQuota = undefined;
        } finally {
          clearTimeout(timer);
        }
        if (!retryable || attempt >= maxAttempts) {
          throw requestFailure(Math.max(lastRetryAfter, Math.ceil(((cooldowns.get(currentModel) || 0) - now()) / 1000)));
        }
        const backoff = Math.min(2000 * 2 ** (attempt - 1), 30000) * (0.75 + random() * 0.5);
        const delay = Math.max(backoff, (cooldowns.get(currentModel) || 0) - now());
        if (delay >= deadline - now()) throw requestFailure(Math.ceil(delay / 1000));
        logger.warn(`NAVTA AI temporary provider failure; retry ${attempt}/${maxAttempts - 1} in ${Math.ceil(delay / 1000)}s.`);
        await sleep(delay);
      }
      throw requestFailure();
    } finally {
      release();
    }
  };
}

module.exports = { createGeminiRequester, retrySeconds, publicQuotaMetadata };
