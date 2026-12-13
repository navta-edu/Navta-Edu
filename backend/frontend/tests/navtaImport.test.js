import test from 'node:test';
import assert from 'node:assert/strict';
import { firstMissingImportRange, formatImportResetAt, importFailure, importRecoveryMessage, partialImportNotice } from '../src/utils/navtaImport.js';

test('legacy high-demand failures and structured busy errors offer the same recovery', () => {
  const legacy = importFailure({ message: 'This model is currently experiencing high demand. Please try again later.' }, { terminal: true });
  const current = importFailure({ error: { code: 'NAVTA_AI_BUSY', message: 'AI capacity is temporarily unavailable.', retryable: true, retryAfter: 30, statusCode: 503 } }, { terminal: true });
  for (const failure of [legacy, current]) {
    assert.equal(failure.code, 'NAVTA_AI_BUSY');
    assert.equal(failure.retryable, true);
    assert.equal(failure.terminal, true);
    assert.match(importRecoveryMessage(failure, true), /selected file and hints have been kept/);
    assert.doesNotMatch(importRecoveryMessage(failure, false), /file.*kept/);
  }
  assert.equal(current.retryAfter, 30);
  assert.equal(current.status, 503);
});

test('permanent failures retain useful validation details without promising a retry', () => {
  const failure = importFailure({ message: 'Choose a valid PDF.', error: { message: 'Choose a valid PDF.', code: 'INVALID_FILE', statusCode: 400, retryable: false } });
  assert.equal(failure.message, 'Choose a valid PDF.');
  assert.equal(failure.retryable, false);
  assert.equal(importRecoveryMessage(failure, true), 'Choose a valid PDF.');
});

test('the reported 15 RPM screenshot is recoverable and omits raw billing and metric details', () => {
  const message = 'You exceeded your current quota, please check your plan and billing details. Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 15, model: gemini-3.5-flash-lite, description: Generate content requests per minute limit exceeded on Free Tier. Please retry in 10.066077219s.';
  const failure = importFailure({ message }, { terminal: true, status: 429 });
  assert.equal(failure.code, 'NAVTA_AI_RATE_LIMIT');
  assert.equal(failure.retryable, true);
  assert.equal(failure.retryAfter, 11);
  assert.match(failure.message, /wait 11 seconds/);
  assert.doesNotMatch(failure.message, /billing|googleapis|model:|exceeded your/);
  assert.match(importRecoveryMessage(failure, true), /selected file and hints have been kept/);
});

test('structured minute limits retain retry advice but daily quota never promises automatic recovery', () => {
  const temporary = importFailure({ error: { code: 'NAVTA_AI_RATE_LIMIT', message: 'Rate limit reached.', retryAfter: 12, retryable: true, statusCode: 429 } });
  assert.equal(temporary.retryAfter, 12);
  assert.equal(importFailure(temporary).code, 'NAVTA_AI_RATE_LIMIT');
  const permanent = importFailure({ error: { code: 'NAVTA_AI_QUOTA', message: 'Quota exceeded. See rate limits for requests per minute and per day.', retryable: false } });
  assert.equal(permanent.code, 'NAVTA_AI_QUOTA');
  assert.equal(permanent.retryable, false);
  assert.match(permanent.message, /administrator/i);
  assert.doesNotMatch(importRecoveryMessage(permanent, true), /wait \d+ seconds|retry in/i);
  assert.match(importRecoveryMessage(permanent, true), /selected file and hints have been kept/);
});

test('daily resets display the reported time in IST and remain stable after normalization', () => {
  const dailyResetAt = '2099-01-01T08:00:00.000Z';
  assert.equal(formatImportResetAt(dailyResetAt, Date.parse('2099-01-01T07:00:00.000Z')), '1 Jan 2099, 1:30 pm IST');
  assert.equal(formatImportResetAt('not-a-date'), '');
  assert.equal(formatImportResetAt('2000-01-01T08:00:00.000Z'), '');
  const first = importFailure({ error: {
    code: 'NAVTA_AI_QUOTA', message: 'Quota exceeded for billing metric.',
    retryable: false, retryAfter: 8, statusCode: 429,
    quota: { window: 'day', resource: 'tokens', limit: 10000, model: 'test-model' }, dailyResetAt,
  } }, { terminal: true });
  const twice = importFailure(first);
  assert.equal(first.retryable, false);
  assert.equal(first.retryAfter, undefined);
  assert.match(first.message, /daily AI token limit/);
  assert.match(first.message, /1 Jan 2099, 1:30 pm IST/);
  assert.doesNotMatch(first.message, /billing|metric|test-model|request limit/);
  assert.equal(twice.message, first.message);
  assert.equal(twice.code, first.code);
  assert.equal(twice.status, 429);
  assert.equal(twice.dailyResetAt, dailyResetAt);
  assert.deepEqual(twice.quota, first.quota);
});

test('zero allowance is distinct from daily exhaustion and never promises reset recovery', () => {
  for (const payload of [
    { code: 'NAVTA_AI_QUOTA_UNAVAILABLE', message: 'Account unavailable.', quota: { window: 'day', resource: 'requests', limit: 0 }, dailyResetAt: '2099-01-01T08:00:00.000Z' },
    { message: 'Quota exceeded for metric requests per day, limit: 0, model: test-model. Please retry in 3s.' },
  ]) {
    const failure = importFailure(payload);
    assert.equal(failure.code, 'NAVTA_AI_QUOTA_UNAVAILABLE');
    assert.equal(failure.retryable, false);
    assert.equal(failure.retryAfter, undefined);
    assert.equal(failure.dailyResetAt, undefined);
    assert.match(failure.message, /no available allowance/);
    assert.match(failure.message, /administrator/i);
    assert.doesNotMatch(failure.message, /daily reset|wait|\bIST\b|billing|test-model/i);
    assert.equal(importFailure(failure).message, failure.message);
  }
});

test('unknown quota resources do not claim a request count or guess a reset', () => {
  const failure = importFailure({ code: 'NAVTA_AI_QUOTA', message: 'Daily quota reached. General guidance mentions requests per day.', quota: { window: 'day', resource: 'unknown', limit: 20 } });
  assert.match(failure.message, /daily AI limit/);
  assert.doesNotMatch(failure.message, /request limit|token limit|reset:|IST/);
});

test('missing page recovery selects only the first contiguous validated failed range', () => {
  assert.deepEqual(firstMissingImportRange({ totalPages: 12, failedPages: [10, 6, 5, 7, 5, -1, 13, '4', 3.5] }), { startPage: 5, endPage: 7 });
  assert.deepEqual(firstMissingImportRange({ totalPages: 12, failedPages: [9] }), { startPage: 9, endPage: 9 });
  assert.equal(firstMissingImportRange({ totalPages: 100, truncated: true, endPage: 20, failedPages: [] }), null, 'unrendered pages are not guessed from a page cap');
  assert.equal(firstMissingImportRange({ verificationIncomplete: true, failedPages: [] }), null, 'verification gaps are not invented as missing PDF pages');
  assert.equal(firstMissingImportRange(null), null);
});

test('partial scans and incomplete verification retain an explicit review notice', () => {
  const quota = { code: 'NAVTA_AI_QUOTA', message: 'Daily quota reached.', retryable: false };
  const stopped = partialImportNotice({ partial: true, interruption: quota, failedPages: [5, 6] });
  assert.match(stopped, /daily AI limit/);
  assert.match(stopped, /partial result/);
  assert.match(stopped, /kept for review/);
  assert.doesNotMatch(stopped, /retry in|wait \d+/i);
  const verification = partialImportNotice({ partial: true, interruption: quota, verificationIncomplete: true, failedPages: [] });
  assert.match(verification, /Question checks did not finish/);
  assert.match(verification, /marked question/);
  assert.match(partialImportNotice({ partial: true }), /Analysis stopped early/);
  assert.equal(partialImportNotice(null), '');
  assert.equal(partialImportNotice({ failedPages: [] }), '');
});
