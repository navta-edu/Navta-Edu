const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const { createGeminiRequester, retrySeconds, publicQuotaMetadata } = require('../services/navtaAITransport');

const success = text => ({ ok: true, status: 200, text: async () => JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }) });
const failure = (status, data = {}, header) => ({ ok: false, status, headers: { get: () => header }, text: async () => JSON.stringify({ error: data }) });
const input = { parts: [{ text: 'A source question' }] };
function requester(fetchImpl, options = {}) {
  let time = 0;
  const delays = [];
  return { delays, call: createGeminiRequester({
    apiKey: 'synthetic-key', model: 'configured-primary', apiBase: 'https://example.invalid',
    fetchImpl, now: () => time, random: () => 0.5, requestsPerMinute: 0,
    sleep: async delay => { delays.push(delay); time += delay; }, logger: { warn() {} },
    ...options,
  }) };
}

function fakeClock() {
  let time = 0;
  const pending = [];
  return {
    now: () => time,
    sleep: delay => new Promise(resolve => pending.push({ due: time + delay, resolve })),
    async complete(promise) {
      let done = false;
      promise.finally(() => { done = true; }).catch(() => {});
      for (let tick = 0; !done && tick < 100; tick += 1) {
        await new Promise(setImmediate);
        if (done) break;
        assert.ok(pending.length, 'unfinished paced requests must have a scheduled wake-up');
        time = Math.min(...pending.map(item => item.due));
        const due = pending.filter(item => item.due <= time);
        for (const item of due) pending.splice(pending.indexOf(item), 1);
        due.forEach(item => item.resolve());
      }
      assert.ok(done, 'paced requests complete within the deterministic clock bound');
      return promise;
    },
  };
}

test('transcription request sends credentials in a header and preserves its source and configured model', async () => {
  const { call } = requester(async (url, init) => {
    assert.equal(url, 'https://example.invalid/models/configured-primary:generateContent');
    assert.ok(!url.includes('synthetic-key'));
    assert.equal(init.headers['x-goog-api-key'], 'synthetic-key');
    assert.deepEqual(JSON.parse(init.body).contents[0].parts, input.parts);
    return success('{"questions":[]}');
  });
  assert.equal(await call(input), '{"questions":[]}');
});

test('temporary high demand is retried on the same model and recovers', async () => {
  const models = [];
  const { call, delays } = requester(async url => {
    models.push(url);
    return models.length === 1 ? failure(503, { message: 'This model is currently experiencing high demand.' }) : success('actual transcription');
  });
  assert.equal(await call(input), 'actual transcription');
  assert.equal(models.length, 2);
  assert.equal(models[0], models[1]);
  assert.deepEqual(delays, [2000]);
});

test('Retry-After and Google RetryInfo support dates and fractional seconds', () => {
  const now = Date.parse('2026-12-12T00:00:00Z');
  assert.equal(retrySeconds({ headers: { get: () => '12' } }, {}, now), 12);
  assert.equal(retrySeconds({ headers: { get: () => 'Sat, 12 Dec 2026 00:00:10 GMT' } }, {}, now), 10);
  assert.equal(retrySeconds({}, { error: { details: [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '4.5s' }] } }, now), 4.5);
  assert.equal(retrySeconds({}, { error: { details: [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: { seconds: '3', nanos: 500000000 } }] } }, now), 3.5);
});

test('retry advice is honored rather than retried early or truncated', async () => {
  let calls = 0;
  const { call, delays } = requester(async () => ++calls === 1 ? failure(429, {}, '12') : success('read'));
  assert.equal(await call(input), 'read');
  assert.deepEqual(delays, [12000]);
  let limitedCalls = 0;
  const limited = requester(async () => { limitedCalls += 1; return failure(503, {}, '120'); }, { totalTimeoutMs: 60000 });
  await assert.rejects(limited.call(input), error => error.code === 'NAVTA_AI_BUSY' && error.retryAfter === 120);
  assert.equal(limitedCalls, 1);
  assert.deepEqual(limited.delays, []);
});

test('exhausted retries produce structured safe busy errors and never invented output', async () => {
  let calls = 0;
  const { call } = requester(async () => { calls += 1; return failure(503, { message: 'raw provider details synthetic-key' }); });
  await assert.rejects(call(input), error => {
    assert.equal(error.statusCode, 503);
    assert.equal(error.code, 'NAVTA_AI_BUSY');
    assert.equal(error.retryable, true);
    assert.ok(error.retryAfter > 0);
    assert.ok(!error.message.includes('synthetic-key'));
    assert.ok(!error.message.includes('raw provider'));
    return true;
  });
  assert.equal(calls, 5);
});

test('daily or zero quota and configuration errors are not blindly retried', async () => {
  for (const response of [
    failure(429, { details: [{ violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }] }] }),
    failure(429, { details: [{ violations: [{ quotaValue: '0' }] }] }),
    failure(403, { message: 'private provider access details' }),
    failure(404),
  ]) {
    let calls = 0;
    const { call } = requester(async () => { calls += 1; return response; });
    await assert.rejects(call(input), error => error.retryable === false && ['NAVTA_AI_QUOTA', 'NAVTA_AI_QUOTA_UNAVAILABLE', 'NAVTA_AI_CONFIGURATION'].includes(error.code));
    assert.equal(calls, 1);
  }
});

test('default pacing spaces sixteen concurrent fast imports below the fifteen-per-minute free-tier limit', async () => {
  const clock = fakeClock();
  const starts = [];
  const call = createGeminiRequester({
    apiKey: 'synthetic-key', model: 'configured-primary', apiBase: 'https://example.invalid',
    now: clock.now, sleep: clock.sleep, logger: { warn() {} },
    fetchImpl: async () => { starts.push(clock.now()); return success('source transcription'); },
  });
  const results = await clock.complete(Promise.all(Array.from({ length: 16 }, () => call(input))));
  assert.equal(results.length, 16);
  assert.deepEqual(starts, Array.from({ length: 16 }, (_, index) => index * 5000));
  for (const start of starts) {
    assert.ok(starts.filter(time => time >= start && time < start + 60000).length <= 12);
  }
});

const minuteQuota = {
  status: 'RESOURCE_EXHAUSTED', message: 'Free tier requests per minute exceeded; please retry in 10.066s.',
  details: [
    { '@type': 'type.googleapis.com/google.rpc.QuotaFailure', violations: [{
      quotaMetric: 'generativelanguage.googleapis.com/generate_content_free_tier_requests',
      quotaId: 'GenerateRequestsPerMinutePerProjectPerModel-FreeTier', quotaValue: '15',
    }] },
    { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '10.066s' },
  ],
};

test('minute quota uses provider delay and counts retries in the shared pacing of concurrent imports', async () => {
  const clock = fakeClock();
  const starts = [];
  const call = createGeminiRequester({
    apiKey: 'synthetic-key', model: 'configured-primary', apiBase: 'https://example.invalid',
    now: clock.now, sleep: clock.sleep, random: () => 0.5, logger: { warn() {} },
    fetchImpl: async () => {
      starts.push(clock.now());
      return starts.length === 1 ? failure(429, minuteQuota) : success('actual source questions');
    },
  });
  assert.deepEqual(await clock.complete(Promise.all([call(input), call(input)])), ['actual source questions', 'actual source questions']);
  assert.deepEqual(starts, [0, 10066, 15066]);
});

test('exhausted minute quota stays distinct from high demand and permanent daily quota', async () => {
  let calls = 0;
  const { call } = requester(async () => { calls += 1; return failure(429, minuteQuota); });
  await assert.rejects(call(input), error => error.statusCode === 429 && error.code === 'NAVTA_AI_RATE_LIMIT' && error.retryable && error.retryAfter >= 11);
  assert.equal(calls, 5);
  for (const quota of [
    { quotaId: 'unrelated-id', quotaMetric: 'generate_content_requests_per_day', quotaValue: '15' },
    { quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier', quotaValue: '15' },
    { quotaValue: 0 }, { quotaValue: '0' }, { quotaValue: ' 0.0 ' },
  ]) {
    let attempts = 0;
    const permanent = requester(async () => {
      attempts += 1;
      return failure(429, { ...minuteQuota, details: [{ violations: [quota] }, minuteQuota.details[1]] });
    });
    await assert.rejects(permanent.call(input), error => error.code === (Number(quota.quotaValue) === 0 ? 'NAVTA_AI_QUOTA_UNAVAILABLE' : 'NAVTA_AI_QUOTA') && error.retryable === false);
    assert.equal(attempts, 1);
  }
});

test('missing or blank quota values are not mistaken for a zero daily allowance', async () => {
  for (const quotaValue of [undefined, null, '', '   ']) {
    let attempts = 0;
    const { call } = requester(async () => ++attempts === 1
      ? failure(429, { details: [{ violations: [{ quotaId: 'RequestsPerMinute', quotaValue }] }] })
      : success('read'));
    assert.equal(await call(input), 'read');
    assert.equal(attempts, 2);
  }
});

test('daily quota retains bounded diagnostics and calculates Pacific reset through DST and year changes', async () => {
  for (const [instant, expectedReset] of [
    ['2026-12-13T20:00:00Z', '2026-12-14T08:00:00.000Z'],
    ['2026-06-13T20:00:00Z', '2026-06-14T07:00:00.000Z'],
    ['2026-03-08T07:30:00Z', '2026-03-08T08:00:00.000Z'],
    ['2026-03-08T10:30:00Z', '2026-03-09T07:00:00.000Z'],
    ['2026-11-01T07:30:00Z', '2026-11-02T08:00:00.000Z'],
    ['2026-12-31T23:00:00Z', '2027-01-01T08:00:00.000Z'],
  ]) {
    let calls = 0;
    const { call } = requester(async () => {
      calls += 1;
      return failure(429, { message: 'raw provider message private-project synthetic-key', details: [{
        violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier', quotaValue: '500',
          quotaDimensions: { model: 'private-project/synthetic-key', location: 'private-location' } }],
      }] });
    }, { now: () => Date.parse(instant), model: 'gemini-3.5-flash-lite' });
    await assert.rejects(call(input), error => {
      assert.equal(error.code, 'NAVTA_AI_QUOTA');
      assert.equal(error.retryable, false);
      assert.deepEqual(error.quota, { window: 'day', resource: 'requests', limit: 500, model: 'gemini-3.5-flash-lite' });
      assert.equal(error.dailyResetAt, expectedReset);
      assert.match(error.message, /daily quota/);
      assert.ok(!JSON.stringify(error).includes('private-project'));
      assert.ok(!JSON.stringify(error).includes('synthetic-key'));
      return true;
    });
    assert.equal(calls, 1);
  }
});

test('zero allowance is distinguished from daily consumption and never guesses a daily reset', async () => {
  for (const quotaId of ['GenerateRequestsPerDayPerProjectPerModel-FreeTier', 'GenerateRequestsPerMinutePerProjectPerModel-FreeTier', 'UnknownQuota']) {
    const { call } = requester(async () => failure(429, { details: [
      { violations: [{ quotaId, quotaValue: '0' }] },
      { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '600s' },
    ] }));
    await assert.rejects(call(input), error => {
      assert.equal(error.code, 'NAVTA_AI_QUOTA_UNAVAILABLE');
      assert.equal(error.retryable, false);
      assert.equal(error.quota.limit, 0);
      assert.match(error.message, /zero allowance/);
      assert.equal(error.dailyResetAt, undefined);
      assert.equal(error.retryAfter, undefined);
      return true;
    });
  }
});

test('minute request and token errors keep the correct quota resource and supplied positive limit', async () => {
  for (const [quotaId, resource, limit] of [
    ['GenerateRequestsPerMinutePerProjectPerModel-FreeTier', 'requests', 15],
    ['GenerateContentInputTokensPerModelPerMinute-FreeTier', 'tokens', 250000],
  ]) {
    const { call } = requester(async () => failure(429, { details: [{ violations: [{ quotaId, quotaValue: String(limit) }] }] }));
    await assert.rejects(call(input), error => {
      assert.equal(error.code, 'NAVTA_AI_RATE_LIMIT');
      assert.deepEqual(error.quota, { window: 'minute', resource, limit, model: 'configured-primary' });
      assert.equal(error.dailyResetAt, undefined);
      return true;
    });
  }
});

test('public quota metadata admits only bounded enums, numeric limits, configured model identifiers and daily reset dates', () => {
  const good = { code: 'NAVTA_AI_QUOTA', quota: { window: 'day', resource: 'requests', limit: 500, model: 'gemini-3.5-flash-lite',
    quotaMetric: 'private-metric', apiKey: 'private-key' }, dailyResetAt: '2026-12-14T08:00:00Z', providerResponse: { private: true } };
  assert.deepEqual(publicQuotaMetadata(good), { quota: { window: 'day', resource: 'requests', limit: 500, model: 'gemini-3.5-flash-lite' }, dailyResetAt: '2026-12-14T08:00:00.000Z' });
  assert.deepEqual(publicQuotaMetadata({ ...good, code: 'UNKNOWN' }), {});
  assert.deepEqual(publicQuotaMetadata({ ...good, code: 'NAVTA_AI_QUOTA_UNAVAILABLE', quota: { window: 'day', resource: 'tokens', limit: 0 } }), { quota: { window: 'day', resource: 'tokens', limit: 0 } });
  assert.deepEqual(publicQuotaMetadata({ ...good, quota: { window: 'secret', resource: {}, limit: -1, model: 'private/project' }, dailyResetAt: 'private' }), { quota: { window: 'unknown', resource: 'unknown' } });
  for (const limit of [NaN, Infinity, 1e10, '500', 1.5]) assert.equal(publicQuotaMetadata({ ...good, quota: { ...good.quota, limit } }).quota.limit, undefined);
});

test('missing or malformed quota metadata remains a retryable unknown limit rather than false daily exhaustion', async () => {
  for (const details of [undefined, {}, [{ violations: [null, { quotaValue: '' }] }]]) {
    const { call } = requester(async () => failure(429, { details }));
    await assert.rejects(call(input), error => error.code === 'NAVTA_AI_RATE_LIMIT' && error.quota.window === 'unknown' && error.dailyResetAt === undefined);
  }
});

test('pacing waits count toward the request deadline without dispatching an early attempt', async () => {
  let calls = 0;
  const { call } = requester(async () => { calls += 1; return success('read'); }, { requestsPerMinute: 12, totalTimeoutMs: 4000 });
  assert.equal(await call(input), 'read');
  await assert.rejects(call(input), error => error.code === 'NAVTA_AI_RATE_LIMIT' && error.retryAfter === 5);
  assert.equal(calls, 1);
});

test('fallbacks require explicit configuration and stay within one total attempt cap', async () => {
  const urls = [];
  const { call } = requester(async url => {
    urls.push(url);
    return url.includes('/configured-fallback:') ? success('source read by configured fallback') : failure(503);
  }, { fallbackModels: ['configured-fallback'] });
  assert.equal(await call(input), 'source read by configured fallback');
  assert.equal(urls.length, 3);
  assert.match(urls[0], /configured-primary/);
  assert.match(urls[1], /configured-primary/);
  assert.match(urls[2], /configured-fallback/);
});

test('network failures and malformed gateway responses can recover, blocked content is not retried', async () => {
  for (const first of [() => { throw new TypeError('network unavailable'); }, () => ({ ok: true, status: 200, text: async () => '<html>gateway</html>' })]) {
    let calls = 0;
    const { call } = requester(async () => ++calls === 1 ? first() : success('transcribed'));
    assert.equal(await call(input), 'transcribed');
    assert.equal(calls, 2);
  }
  let blockedCalls = 0;
  const { call } = requester(async () => { blockedCalls += 1; return { ok: true, status: 200, text: async () => JSON.stringify({ candidates: [{ finishReason: 'SAFETY' }] }) }; });
  await assert.rejects(call(input), error => error.code === 'NAVTA_AI_CONTENT' && !error.retryable);
  assert.equal(blockedCalls, 1);
});

test('shared admission limits simultaneous imports and releases queued requests', async () => {
  const pending = [];
  let active = 0;
  let maximum = 0;
  const { call } = requester(() => new Promise(resolve => {
    active += 1;
    maximum = Math.max(maximum, active);
    pending.push(() => { active -= 1; resolve(success('read')); });
  }));
  const imports = [call(input), call(input), call(input)];
  await new Promise(setImmediate);
  assert.equal(pending.length, 2);
  pending.shift()();
  await new Promise(setImmediate);
  assert.equal(pending.length, 2, 'queued third import starts after a slot is released');
  pending.splice(0).forEach(resolve => resolve());
  assert.deepEqual(await Promise.all(imports), ['read', 'read', 'read']);
  assert.equal(maximum, 2);
});

test('full local queue returns a recoverable busy error without calling the provider', async () => {
  let finish;
  let calls = 0;
  const { call } = requester(() => { calls += 1; return new Promise(resolve => { finish = () => resolve(success('done')); }); }, { concurrency: 1, queueLimit: 0 });
  const running = call(input);
  await new Promise(setImmediate);
  await assert.rejects(call(input), error => error.code === 'NAVTA_AI_BUSY' && error.retryable);
  assert.equal(calls, 1);
  finish();
  await running;
});

test('provider timeout is aborted and cannot grow past the overall retry budget', async () => {
  let calls = 0;
  const call = createGeminiRequester({
    apiKey: 'synthetic-key', model: 'configured-primary', apiBase: 'https://example.invalid',
    timeoutMs: 10, totalTimeoutMs: 50, logger: { warn() {} },
    fetchImpl: async (_url, init) => {
      calls += 1;
      return new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true }));
    },
  });
  await assert.rejects(call(input), error => error.code === 'NAVTA_AI_BUSY' && error.retryable);
  assert.equal(calls, 1, 'remaining budget cannot accommodate the next retry delay');
});

test('an extended shared cooldown is rechecked after waiting', async () => {
  let time = 0;
  const pendingSleep = [];
  let calls = 0;
  const call = createGeminiRequester({
    apiKey: 'synthetic-key', model: 'configured-primary', apiBase: 'https://example.invalid',
    now: () => time, random: () => 0.5, maxAttempts: 2, logger: { warn() {} }, requestsPerMinute: 0,
    sleep: delay => new Promise(resolve => pendingSleep.push({ delay, resolve })),
    fetchImpl: async () => {
      calls += 1;
      if (calls === 1) return failure(503, {}, '2');
      if (calls === 2) return failure(503, {}, '20');
      if (calls === 3) return failure(503, {}, '40');
      return success('read');
    },
  });
  const first = call(input);
  const second = call(input).catch(error => error);
  await new Promise(setImmediate);
  assert.equal(calls, 2);
  // After its initial backoff, the first call is already waiting for the
  // twenty-second shared cooldown when a new failure extends it to sixty.
  time = 2000;
  pendingSleep.shift().resolve();
  await new Promise(setImmediate);
  assert.equal(calls, 2);
  assert.ok(pendingSleep.some(item => item.delay === 18000));
  time = 20000;
  pendingSleep.splice(pendingSleep.findIndex(item => item.delay === 20000), 1)[0].resolve();
  await new Promise(setImmediate);
  assert.equal(calls, 3);
  pendingSleep.splice(pendingSleep.findIndex(item => item.delay === 18000), 1)[0].resolve();
  await new Promise(setImmediate);
  assert.equal(calls, 3, 'the first call must not retry after outdated cooldown advice');
  assert.equal(pendingSleep[0].delay, 40000);
  time = 60000;
  pendingSleep.shift().resolve();
  assert.equal(await first, 'read');
  assert.equal((await second).code, 'NAVTA_AI_BUSY');
});

function pageService(request, concurrency = 2) {
  const filename = path.join(__dirname, '../services/navtaAIQuestionService.js');
  const localRequire = createRequire(filename);
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), {
    module, exports: module.exports, Buffer,
    console: { log() {}, warn() {}, error() {} },
    process: { env: { NAVTA_AI_VERIFY_LOW_CONFIDENCE: 'false', NAVTA_AI_PAGE_CONCURRENCY: String(concurrency) } },
    require: name => name === './navtaAITransport' ? { createGeminiRequester: () => request } : localRequire(name),
  }, { filename });
  return module.exports;
}
const pages = Array.from({ length: 5 }, (_, index) => ({ pageNumber: index + 1, buffer: Buffer.from('synthetic-page-image') }));
function pageNumber(args) {
  return Number(args.parts.find(part => part.text?.startsWith('ORIGINAL PDF PAGE ')).text.match(/PAGE (\d+)/)[1]);
}
function writtenQuestion(number) {
  return JSON.stringify({ questions: [{ sourcePage: number, question: `Explain the source concept on page ${number}.`, questionType: 'short', subject: 'Physics', exam: 'Boards', classLevel: 'Class 12', chapter: 'Atoms', maxMarks: 2 }] });
}

test('partial PDF scan preserves completed pages and lists failed and unstarted pages after high demand', async () => {
  const visited = [];
  let finishPageOne;
  const service = pageService(async args => {
    const number = pageNumber(args);
    visited.push(number);
    if (number === 1) return new Promise(resolve => { finishPageOne = () => resolve(writtenQuestion(number)); });
    throw Object.assign(new Error('provider temporarily unavailable'), { statusCode: 503, retryable: true, code: 'NAVTA_AI_BUSY' });
  });
  let settled = false;
  const running = service.analyseRenderedPages({ pages }).then(result => { settled = true; return result; });
  await new Promise(setImmediate);
  assert.equal(settled, false, 'in-flight pages settle before a partial result is returned');
  finishPageOne();
  const result = await running;
  assert.deepEqual(visited, [1, 2]);
  assert.equal(result.questions.length, 1);
  assert.equal(result.questions[0].sourcePage, 1);
  assert.deepEqual([...result.failedPages], [2, 3, 4, 5]);
});

test('PDF scan still fails honestly when no page succeeded or a permanent provider failure occurs', async () => {
  const busy = Object.assign(new Error('temporarily busy'), { retryable: true, code: 'NAVTA_AI_BUSY' });
  await assert.rejects(pageService(async () => { throw busy; }).analyseRenderedPages({ pages }), error => error === busy);
  const coverOnly = pageService(async args => {
    if (pageNumber(args) === 1) return '{"questions":[]}';
    throw busy;
  });
  await assert.rejects(coverOnly.analyseRenderedPages({ pages }), error => error === busy,
    'a successful cover page cannot turn a failed question scan into an empty completed result');
  const configuration = Object.assign(new Error('service needs configuration'), { retryable: false, code: 'NAVTA_AI_CONFIGURATION' });
  const service = pageService(async args => {
    if (pageNumber(args) === 1) return writtenQuestion(1);
    throw configuration;
  });
  await assert.rejects(service.analyseRenderedPages({ pages }), error => error === configuration);
  const mixedService = pageService(async args => {
    if (pageNumber(args) === 1) return writtenQuestion(1);
    if (pageNumber(args) === 2) throw busy;
    throw configuration;
  }, 3);
  await assert.rejects(mixedService.analyseRenderedPages({ pages }), error => error === configuration,
    'a concurrent permanent failure cannot be hidden by an earlier temporary failure');
});

test('fully scanned empty cover pages remain a valid empty result', async () => {
  let scanned = 0;
  const service = pageService(async () => { scanned += 1; return '{"questions":[]}'; });
  const result = await service.analyseRenderedPages({ pages: pages.slice(0, 2) });
  assert.equal(scanned, 2);
  assert.equal(result.questions.length, 0);
  assert.equal(result.failedPages.length, 0);
});
