import test from 'node:test';
import assert from 'node:assert/strict';
import { importFailure, importRecoveryMessage } from '../src/utils/navtaImport.js';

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
  assert.doesNotMatch(importRecoveryMessage(permanent, true), /wait|file and hints/);
});
