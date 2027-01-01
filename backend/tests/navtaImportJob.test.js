const test = require('node:test');
const assert = require('node:assert/strict');
const Job = require('../models/NavtaAIImportJob');
const analysis = require('../services/navtaAIImportService');
const { importQuestionsWithAI, getAIImportJob } = require('../controllers/navtaTestController');

const owner = '000000000000000000000001';
const otherAdmin = '000000000000000000000002';
const jobId = '000000000000000000000003';
const providerFailure = () => Object.assign(new Error('NAVTA AI is busy. Please try again shortly.'), {
  statusCode: 503,
  code: 'NAVTA_AI_BUSY',
  retryable: true,
  retryAfter: 30,
});

async function runImportWorker(t, analyse) {
  const writes = [];
  let scheduled;
  t.mock.method(console, 'log', () => {});
  t.mock.method(console, 'error', () => {});
  t.mock.method(Job, 'create', async () => ({ _id: jobId }));
  t.mock.method(Job, 'findByIdAndUpdate', async (_id, update) => { writes.push(update.$set); return update.$set; });
  t.mock.method(analysis, 'analyseNavtaImport', analyse);
  const schedule = t.mock.method(global, 'setImmediate', callback => { scheduled = callback; return {}; });
  try {
    await importQuestionsWithAI({ user: { _id: owner, role: 'admin' }, body: {},
      file: { originalname: 'questions.txt', buffer: Buffer.from('Question source') } }, response());
  } finally { schedule.mock.restore(); }
  assert.equal(typeof scheduled, 'function');
  await scheduled();
  return writes.at(-1);
}

test('async daily quota diagnostics survive job storage without private provider data', async t => {
  const terminal = await runImportWorker(t, async () => {
    throw Object.assign(new Error('Daily AI allowance reached.'), { code: 'NAVTA_AI_QUOTA', statusCode: 429, retryable: false,
      quota: { window: 'day', resource: 'requests', limit: 20, model: 'configured-model', project: 'private-project' },
      dailyResetAt: '2026-12-13T08:00:00.000Z', providerResponse: { key: 'private-key' } });
  });
  assert.equal(terminal.status, 'failed');
  assert.deepEqual(terminal.error.quota, { window: 'day', resource: 'requests', limit: 20, model: 'configured-model' });
  assert.equal(terminal.error.dailyResetAt, '2026-12-13T08:00:00.000Z');
  assert.doesNotMatch(JSON.stringify(terminal), /private-project|private-key|providerResponse/);
});

test('completed partial scan advertises interruption and retains recovered questions', async t => {
  const questions = [{ question: 'Recovered source question' }];
  const terminal = await runImportWorker(t, async () => ({ acceptedQuestions: questions, droppedQuestions: [],
    documentInfo: { partial: true, scannedPages: 1, failedPages: [2, 3],
      interruption: { code: 'NAVTA_AI_QUOTA', retryable: false, message: 'Daily AI allowance reached.' } } }));
  assert.equal(terminal.status, 'completed');
  assert.match(terminal.progress.message, /stopped early/i);
  assert.match(terminal.progress.message, /1 recovered question/);
  assert.match(terminal.progress.message, /Daily AI allowance reached/);
  assert.deepEqual(terminal.result.acceptedQuestions, questions);
  assert.deepEqual(terminal.result.documentInfo.failedPages, [2, 3]);
});

function response() {
  return {
    statusCode: 200,
    sent: false,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; this.sent = true; return this; },
  };
}

test('Auto Detect subject cannot queue a junior NEET or JEE scan', async t => {
  const create = t.mock.method(Job, 'create', async () => { throw new Error('Invalid inputs must not queue a job'); });
  for (const exam of ['NEET', 'JEE']) {
    const res = response();
    await importQuestionsWithAI({ body: { exam, classLevel: 'VIII' }, file: { originalname: 'junior.pdf' } }, res);
    assert.equal(res.statusCode, 400);
    assert.match(res.body.message, /Boards/);
  }
  assert.equal(create.mock.callCount(), 0);
});

test('async import acknowledges upload before analysis and persists actionable provider failure', async t => {
  const res = response();
  const writes = [];
  let scheduled;
  let analysisCalls = 0;
  t.mock.method(console, 'log', () => {});
  t.mock.method(console, 'error', () => {});
  t.mock.method(Job, 'create', async payload => {
    assert.equal(payload.createdBy, owner);
    assert.equal(payload.status, 'queued');
    return { _id: jobId };
  });
  t.mock.method(Job, 'findByIdAndUpdate', async (id, update) => {
    assert.equal(String(id), jobId);
    writes.push(update.$set);
    return { _id: jobId, ...update.$set };
  });
  t.mock.method(analysis, 'analyseNavtaImport', async input => {
    analysisCalls += 1;
    assert.equal(res.statusCode, 202);
    assert.equal(res.sent, true, 'the HTTP upload response must precede expensive analysis');
    assert.equal(input.file.originalname, 'local-questions.txt');
    const failure = providerFailure();
    failure.providerResponse = { internal: 'not part of the public error contract' };
    throw failure;
  });
  const scheduleMock = t.mock.method(global, 'setImmediate', callback => {
    scheduled = callback;
    return {};
  });
  try {
    await importQuestionsWithAI({
      user: { _id: owner, role: 'admin' },
      body: { subject: 'Chemistry', exam: 'JEE', classLevel: 'Class 11' },
      file: { originalname: 'local-questions.txt', buffer: Buffer.from('1. Which option is correct?') },
    }, res);
  } finally {
    scheduleMock.mock.restore();
  }

  assert.equal(res.statusCode, 202);
  assert.equal(res.body.jobId, jobId);
  assert.equal(res.body.status, 'queued');
  assert.equal(analysisCalls, 0, 'analysis must be deferred until after upload acknowledgement');
  assert.equal(typeof scheduled, 'function');
  await scheduled();

  assert.equal(analysisCalls, 1);
  assert.equal(writes[0].status, 'processing');
  const terminal = writes.at(-1);
  assert.equal(terminal.status, 'failed');
  assert.ok(terminal.completedAt instanceof Date);
  assert.equal(terminal.error.statusCode, 503);
  assert.equal(terminal.error.code, 'NAVTA_AI_BUSY');
  assert.equal(terminal.error.retryable, true);
  assert.equal(terminal.error.retryAfter, 30);
  assert.equal(terminal.error.message, providerFailure().message);
  assert.equal(terminal.progress.stage, 'failed');
  assert.equal(terminal.progress.message, terminal.error.message);
  assert.equal(terminal.error.providerResponse, undefined);
  assert.equal(writes.some(write => write.status === 'completed'), false);
  assert.equal(terminal.result, undefined, 'provider failure must not fabricate extracted questions');
});

test('job owner receives retry metadata for a failed import', async t => {
  const error = providerFailure();
  const publicError = {
    message: error.message, statusCode: error.statusCode,
    code: error.code, retryable: error.retryable, retryAfter: error.retryAfter,
  };
  t.mock.method(Job, 'findById', id => {
    assert.equal(id, jobId);
    return { lean: async () => ({
      _id: jobId, createdBy: owner, status: 'failed',
      error: publicError, progress: { stage: 'failed', message: error.message },
    }) };
  });
  const res = response();
  await getAIImportJob({ params: { jobId }, user: { _id: owner, role: 'admin' } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, false);
  assert.equal(res.body.status, 'failed');
  assert.equal(res.body.message, publicError.message);
  assert.deepEqual(res.body.error, publicError);
  assert.equal(res.body.acceptedQuestions, undefined);
});

test('another admin cannot read failed import details or retry metadata', async t => {
  t.mock.method(Job, 'findById', () => ({ lean: async () => ({
    _id: jobId, createdBy: owner, status: 'failed', error: providerFailure(),
  }) }));
  const res = response();
  await getAIImportJob({ params: { jobId }, user: { _id: otherAdmin, role: 'admin' } }, res);
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.success, false);
  assert.equal(res.body.error, undefined);
  assert.equal(res.body.progress, undefined);
  assert.equal(res.body.acceptedQuestions, undefined);
});
