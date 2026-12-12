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

function temporaryError(retryAfter, status = 503) {
  if (status !== 429) return busyError(retryAfter);
  return Object.assign(new Error('The AI scanning limit was reached. Please wait briefly and retry this analysis.'), {
    statusCode: 429, code: 'NAVTA_AI_RATE_LIMIT', retryable: true,
    retryAfter: Math.max(1, Math.min(300, Math.ceil(Number(retryAfter) || 30))),
  });
}

function retrySeconds(response, data, now) {
  const header = response?.headers?.get?.('retry-after');
  const numeric = Number(header);
  if (header && Number.isFinite(numeric) && numeric >= 0) return numeric;
  const date = header && Date.parse(header);
  if (Number.isFinite(date)) return Math.max(0, (date - now) / 1000);
  for (const detail of data?.error?.details || []) {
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

function dailyQuotaExhausted(data) {
  return (data?.error?.details || []).some(detail =>
    (detail?.violations || []).some(violation => {
      const value = violation.quotaValue;
      const zeroQuota = value === 0 || (typeof value === 'string' && value.trim() !== '' && Number(value) === 0);
      return [violation.quotaId, violation.quotaMetric].some(name => /(?:perday|per_day|daily)/i.test(String(name || ''))) || zeroQuota;
    }));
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
    const requestFailure = (seconds = lastRetryAfter) => temporaryError(seconds, lastStatus);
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
            throw temporaryError(Math.ceil(delay / 1000), status);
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
            if (response.status === 429 && dailyQuotaExhausted(data)) {
              throw Object.assign(new Error('The AI service quota is exhausted. An administrator needs to check the service quota before retrying.'), {
                statusCode: 429, code: 'NAVTA_AI_QUOTA', retryable: false,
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
          }
        } catch (error) {
          if (error?.retryable === false || ['NAVTA_AI_BUSY', 'NAVTA_AI_RATE_LIMIT'].includes(error?.code)) throw error;
          if (error?.name !== 'AbortError' && !(error instanceof TypeError)) throw error;
          retryable = true;
          lastStatus = error?.name === 'AbortError' ? 504 : 503;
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

module.exports = { createGeminiRequester, retrySeconds };
