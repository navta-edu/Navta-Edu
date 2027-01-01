const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const transport = require('../services/navtaAITransport');

const pages = Array.from({ length: 5 }, (_, index) => ({ pageNumber: index + 1, buffer: Buffer.from('synthetic-page-image') }));
const quotaFailure = (code = 'NAVTA_AI_QUOTA') => Object.assign(new Error('Raw provider details must not reach the partial review.'), {
  code, statusCode: 429, retryable: false,
  quota: { window: 'day', resource: 'requests', limit: code === 'NAVTA_AI_QUOTA_UNAVAILABLE' ? 0 : 20,
    model: 'synthetic-configured-model', privateProviderValue: 'must-be-excluded' },
  dailyResetAt: '2026-12-14T08:00:00.000Z',
});

function loadService(filename, overrides, env = {}) {
  const localRequire = createRequire(filename);
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), {
    module, exports: module.exports, Buffer,
    console: { log() {}, warn() {}, error() {} }, process: { env },
    require: name => Object.hasOwn(overrides, name) ? overrides[name] : localRequire(name),
  }, { filename });
  return module.exports;
}
function pageService(request, { concurrency = 2, verify = false } = {}) {
  return loadService(path.join(__dirname, '../services/navtaAIQuestionService.js'), {
    './navtaAITransport': { ...transport, createGeminiRequester: () => request },
  }, { NAVTA_AI_VERIFY_LOW_CONFIDENCE: String(verify), NAVTA_AI_PAGE_CONCURRENCY: String(concurrency) });
}
function pageNumber(args) {
  return Number(args.parts.find(part => part.text?.startsWith('ORIGINAL PDF PAGE ')).text.match(/PAGE (\d+)/)[1]);
}
function question(number, extra = {}) {
  return { sourcePage: number, questionNumber: String(number), question: `Explain the source measurement concept on page ${number}.`,
    questionType: 'short', subject: 'Physics', exam: 'Boards', classLevel: 'Class 12', chapter: 'Atoms', difficulty: 'Medium',
    modelAnswer: 'A supported synthetic source answer.', keyPoints: ['A supported source point.'], maxMarks: 2, ...extra };
}
const questionResponse = (number, extra) => JSON.stringify({ questions: [question(number, extra)] });

test('scan preserves spaces around inline variables in questions, options and answers', async () => {
  const service = pageService(async () => questionResponse(1, {
    question: 'A particle has velocity $\\vec{v}$ and acceleration $\\vec{a}$. Which is true?',
    questionType: 'mcq', correctAnswer: 3,
    options: [
      '$\\vec{v}$ is a constant, $\\vec{a}$ is a constant',
      'Velocity \\(\\vec{v}\\) is not a constant',
      'Compare $u$ $v$ and $w$.',
      'Both vary.\n$$a = v^2/r$$',
    ],
    modelAnswer: 'For $v$ fixed, $a$ changes direction.',
    keyPoints: ['Use $r$ and $v$.'],
  }));
  const result = await service.analyseRenderedPages({ pages: pages.slice(0, 1) });
  const [item] = result.questions;
  assert.equal(item.question, 'A particle has velocity $\\overrightarrow{v}$ and acceleration $\\overrightarrow{a}$. Which is true?');
  assert.deepEqual([...item.options], [
    '$\\overrightarrow{v}$ is a constant, $\\overrightarrow{a}$ is a constant',
    'Velocity \\(\\overrightarrow{v}\\) is not a constant',
    'Compare $u$ $v$ and $w$.',
    'Both vary.\n$$a = v^2/r$$',
  ]);
  assert.equal(item.modelAnswer, 'For $v$ fixed, $a$ changes direction.');
  assert.deepEqual([...item.keyPoints], ['Use $r$ and $v$.']);
});

test('daily quota retains genuine completed questions, waits for workers, and lists unread pages', async () => {
  const visited = [];
  let finishPageOne;
  const service = pageService(async input => {
    const number = pageNumber(input);
    visited.push(number);
    if (number === 1) return new Promise(resolve => { finishPageOne = () => resolve(questionResponse(number)); });
    throw quotaFailure();
  });
  let finished = false;
  const scanning = service.analyseRenderedPages({ pages }).then(result => { finished = true; return result; });
  await new Promise(setImmediate);
  assert.equal(finished, false, 'in-flight questions must settle before returning a partial review');
  finishPageOne();
  const result = await scanning;
  assert.deepEqual(visited, [1, 2]);
  assert.equal(result.questions.length, 1);
  assert.equal(result.questions[0].sourcePage, 1);
  assert.deepEqual([...result.failedPages], [2, 3, 4, 5]);
  assert.equal(result.interruption.code, 'NAVTA_AI_QUOTA');
  assert.equal(result.interruption.statusCode, 429);
  assert.equal(result.interruption.retryable, false);
  assert.equal(result.interruption.dailyResetAt, '2026-12-14T08:00:00.000Z');
  assert.equal(result.interruption.quota.window, 'day');
  assert.equal(result.interruption.quota.resource, 'requests');
  assert.equal(result.interruption.quota.limit, 20);
  assert.equal(result.interruption.quota.privateProviderValue, undefined);
  assert.doesNotMatch(result.interruption.message, /Raw provider/);
});

test('zero allowance also preserves partial extraction without promising a daily reset', async () => {
  const service = pageService(async input => pageNumber(input) === 1 ? questionResponse(1) : Promise.reject(quotaFailure('NAVTA_AI_QUOTA_UNAVAILABLE')), { concurrency: 1 });
  const result = await service.analyseRenderedPages({ pages });
  assert.equal(result.questions.length, 1);
  assert.equal(result.interruption.code, 'NAVTA_AI_QUOTA_UNAVAILABLE');
  assert.equal(result.interruption.retryable, false);
  assert.equal(result.interruption.quota.limit, 0);
  assert.equal(result.interruption.dailyResetAt, undefined);
  assert.deepEqual([...result.failedPages], [2, 3, 4, 5]);
});

test('quota still fails honestly when no question was recovered, including an empty cover page', async () => {
  for (const cover of [false, true]) {
    const failure = quotaFailure();
    const service = pageService(async input => cover && pageNumber(input) === 1 ? '{"questions":[]}' : Promise.reject(failure), { concurrency: 1 });
    await assert.rejects(service.analyseRenderedPages({ pages }), error => error === failure);
  }
});

test('a concurrent access failure cannot be disguised as a recoverable quota interruption', async () => {
  const configuration = Object.assign(new Error('AI access needs administrator attention.'), { code: 'NAVTA_AI_CONFIGURATION', retryable: false });
  const service = pageService(async input => {
    const number = pageNumber(input);
    if (number === 1) return questionResponse(number);
    throw number === 2 ? quotaFailure() : configuration;
  }, { concurrency: 3 });
  await assert.rejects(service.analyseRenderedPages({ pages }), error => error === configuration);
});

test('verification quota retains first-pass questions, flags manual review, and stops new pages', async () => {
  const calls = [];
  const service = pageService(async input => {
    const verification = input.parts[0].text.includes('SECOND-PASS VERIFIER');
    calls.push(verification ? 'verification' : pageNumber(input));
    if (verification) throw quotaFailure();
    return questionResponse(1, { questionType: 'mcq', options: ['One', 'Two', 'Three', 'Four'], correctAnswer: 0,
      needsReview: false, hasVisual: true, visualType: 'graph', visualBoundingBox: { x: 0.2, y: 0.2, width: 0.3, height: 0.3 },
      chapterConfidence: 1, answerConfidence: 1, classificationConfidence: 1, difficultyConfidence: 1 });
  }, { concurrency: 1, verify: true });
  const result = await service.analyseRenderedPages({ pages });
  assert.deepEqual(calls, [1, 'verification']);
  assert.equal(result.questions.length, 1);
  assert.equal(result.questions[0].correctAnswer, 0);
  assert.equal(result.questions[0].needsReview, true);
  assert.match(result.questions[0].verificationWarning, /verification did not finish/i);
  assert.match(result.questions[0].visualReviewReason, /diagram crop/i);
  assert.equal(result.verificationIncomplete, true);
  assert.equal(result.interruption.code, 'NAVTA_AI_QUOTA');
  assert.deepEqual([...result.failedPages], [2, 3, 4, 5]);
});

test('a quota in final-page verification remains explicit even when every page was extracted', async () => {
  const service = pageService(async input => input.parts[0].text.includes('SECOND-PASS VERIFIER')
    ? Promise.reject(quotaFailure()) : questionResponse(1, { needsReview: true }), { concurrency: 1, verify: true });
  const result = await service.analyseRenderedPages({ pages: pages.slice(0, 1) });
  assert.equal(result.questions.length, 1);
  assert.equal(result.failedPages.length, 0);
  assert.equal(result.verificationIncomplete, true);
  assert.equal(result.interruption.code, 'NAVTA_AI_QUOTA');
});

test('ordinary completed scans keep their existing result contract', async () => {
  const service = pageService(async input => {
    const number = pageNumber(input);
    return questionResponse(number, { question: number === 1 ? 'Describe the principal assumptions in the Rutherford atomic model.' : 'Calculate the wavelength of light emitted by a transition between energy levels.' });
  }, { concurrency: 1 });
  const result = await service.analyseRenderedPages({ pages: pages.slice(0, 2) });
  assert.equal(result.questions.length, 2);
  assert.equal(result.failedPages.length, 0);
  assert.equal(result.interruption, undefined);
  assert.equal(result.verificationIncomplete, undefined);
});

test('PDF scanner sends class-specific chapter titles for school hints, Auto Detect and entrance subjects', async () => {
  const prompts = [];
  const service = loadService(path.join(__dirname, '../services/navtaAIImportService.js'), {
    './navtaPdfVisualService': { renderPdfPages: async () => ({
      pages: pages.slice(0, 1), totalPages: 1, renderedPages: 1, startPage: 1, endPage: 1, failedPages: [], truncated: false,
    }) },
    './navtaAIQuestionService': pageService(async input => {
      prompts.push(input.parts[0].text.split('ADMIN HINTS:').at(-1));
      return questionResponse(1, { subject: 'Biology', classLevel: 'Class 9', exam: 'NEET',
        questionType: 'mcq', options: ['First', 'Second', 'Third', 'Fourth'], correctAnswer: 0,
        chapter: 'The Fundamental Unit of Life' });
    }),
  });
  const file = { originalname: 'school.pdf', buffer: Buffer.from('%PDF- synthetic source bytes') };
  const scan = hints => service.analyseNavtaImport({ file, ...hints });
  const fixed = await scan({ subject: 'Biology', classLevel: 'IX', chapter: 'The Fundamental Unit of Life' });
  const item = fixed.acceptedQuestions[0];
  assert.equal(item.subject, 'Science');
  assert.equal(item.exam, 'Boards');
  assert.equal(item.chapter, 'The Fundamental Unit of Life (Cell)');
  assert.match(prompts[0], /Subject:\s*Science\s*Exam:\s*Boards\s*Class:\s*Class 9/);
  assert.doesNotMatch(prompts[0], /Class 11|Polynomials/);
  const byClass = await scan({ classLevel: 'Class 9' });
  assert.equal(byClass.acceptedQuestions[0].subject, 'Science');
  for (const subject of ['Science', 'Social Science', 'Maths']) assert.ok(prompts[1].includes(`[Class 9 / ${subject}]`));
  assert.doesNotMatch(prompts[1], /Class 8|Class 10/);
  const bySubject = await scan({ subject: 'Biology', exam: 'Boards' });
  assert.equal(bySubject.acceptedQuestions[0].subject, 'Science');
  assert.match(prompts[2], /\[Class 9 \/ Science\]/);
  assert.match(prompts[2], /\[Class 11 \/ Biology\]/);
  await scan({ subject: 'Biology', exam: 'NEET' });
  assert.match(prompts[3], /\[Class 12 \/ Biology\]/);
  assert.doesNotMatch(prompts[3], /\/ Science\]/);
  assert.doesNotMatch(prompts.join('\n'), /\[object Object\]/);
  await assert.rejects(scan({ classLevel: 'Class 9', exam: 'JEE' }), /preparation/);
  assert.equal(prompts.length, 4, 'invalid hints must not consume AI quota');
});

test('PDF import propagates partial diagnostics and verification warning without claiming unread pages', async () => {
  const interruption = { code: 'NAVTA_AI_QUOTA', statusCode: 429, retryable: false, message: 'The AI daily quota was reached.', quota: { window: 'day', resource: 'requests', limit: 20 } };
  const warnings = [];
  const service = loadService(path.join(__dirname, '../services/navtaAIImportService.js'), {
    './navtaPdfVisualService': { renderPdfPages: async () => ({
      pages, totalPages: 5, renderedPages: 5, startPage: 1, endPage: 5, failedPages: [], truncated: false,
    }) },
    './navtaAIQuestionService': {
      analyseRenderedPages: async () => ({ questions: [question(1, { needsReview: true, verificationWarning: 'AI verification did not finish.' })],
        failedPages: [2, 3, 4, 5], interruption, verificationIncomplete: true }),
    },
    './navtaDiagramCropService': { createQuestionDiagram: async () => { throw new Error('Text-only fixture must not create a diagram.'); } },
    './navtaImageService': { uploadQuestionImage: async () => { throw new Error('Tests never upload source images.'); } },
  });
  const result = await service.analyseNavtaImport({
    file: { originalname: 'synthetic-quota.pdf', buffer: Buffer.from('%PDF- synthetic source bytes') },
    subject: 'Physics', exam: 'Boards', classLevel: 'Class 12', chapter: 'Atoms', onProgress: value => warnings.push(value),
  });
  assert.equal(result.acceptedQuestions.length, 1);
  assert.equal(result.acceptedQuestions[0].needsReview, true);
  assert.equal(result.acceptedQuestions[0].verificationWarning, 'AI verification did not finish.');
  assert.equal(result.documentInfo.partial, true);
  assert.equal(result.documentInfo.verificationIncomplete, true);
  assert.equal(result.documentInfo.scannedPages, 1);
  assert.deepEqual([...result.documentInfo.failedPages], [2, 3, 4, 5]);
  assert.deepEqual(result.documentInfo.interruption, interruption);
  assert.equal(warnings.find(value => value.stage === 'processing-visuals').completedPages, 1);
});
