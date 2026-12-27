const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const express = require('express');
const jwt = require('jsonwebtoken');
const { once } = require('node:events');
const { createCanvas } = require('@napi-rs/canvas');
const cloud = require('../config/cloudinary');
const access = require('../services/institutionAccess');
const Question = require('../models/NavtaQuestion');
const User = require('../models/User');
const { validateDetectedQuestion } = require('../services/navtaAIImportService');
const { validateMatchColumns } = require('../services/navtaMatching');
const { duplicateFingerprint, removeScanDuplicates } = require('../services/questionDuplicateKey');
const { snapshotQuestion, gradeQuestion } = require('../services/navtaScoring');
const { selectStandardQuestions, publicQuestion } = require('../services/navtaStandardQuestions');
const { reviewImageMap } = require('../services/navtaQuestionAttachments');

const table = (first = 'Length') => ({
  leftTitle: 'Quantity', rightTitle: 'Unit',
  left: [{ label: 'A', text: first }, { label: 'B', text: 'Time' }],
  right: [{ label: '1', text: 'Metre' }, { label: '2', text: 'Second' }],
});
const row = (overrides = {}) => ({
  subject: 'Physics', classLevel: 'Class 11', exam: 'JEE', chapter: 'Units and Measurements',
  difficulty: 'Easy', questionType: 'mcq', question: 'Match the following.',
  matchColumns: table(), options: ['A-1, B-2', 'A-2, B-1', 'A-1, B-1', 'A-2, B-2'],
  correctAnswer: 0, explanation: 'The metre measures length.', maxMarks: 3.5,
  ...overrides,
});

test('auto-scan keeps matching rows distinct from choices and retains incomplete tables for review', () => {
  const scan = validateDetectedQuestion(row({ questionType: 'matching', visualType: 'table' }));
  assert.equal(scan.valid, true, scan.reasons?.join(', '));
  assert.equal(scan.question.questionType, 'mcq');
  assert.equal(scan.question.responseFormat, 'matching');
  assert.deepEqual(scan.question.matchColumns, table());
  assert.equal(scan.question.maxMarks, 3.5);
  assert.equal(scan.question.hasVisual, false);
  const incomplete = validateDetectedQuestion(row({ options: [], correctAnswer: null }));
  assert.equal(incomplete.valid, true);
  assert.equal(incomplete.question.needsReview, true);
  assert.equal(incomplete.question.correctAnswer, null);
  const missingTable = validateDetectedQuestion(row({ responseFormat: 'matching', matchColumns: null }));
  assert.equal(missingTable.question.responseFormat, 'matching');
  assert.equal(missingTable.question.needsReview, true);
  assert.deepEqual(incomplete.question.options, ['', '', '', '']);
  assert.deepEqual(validateMatchColumns(JSON.stringify(table())), table());
  assert.throws(() => validateMatchColumns({ ...table(), left: [table().left[0]] }), /2 to 10/);
  assert.throws(() => validateMatchColumns({ ...table(), left: [table().left[0], table().left[0]] }), /unique label/);
});

test('pre-review deduplication preserves changed tables, answer keys, marks, signs and uncropped graphics', () => {
  const variants = [row(), row({ matchColumns: table('Mass') }), row({ correctAnswer: 1 }),
    row({ maxMarks: 4 }), row({ question: 'Match +5 V' }), row({ question: 'Match -5 V' }),
    row({ hasVisual: true }), row({ hasVisual: true })];
  assert.deepEqual(removeScanDuplicates([row(), ...variants]), variants);
  const crop = row({ question: '[[NAVTA_VISUAL]]', imageContentHash: 'a'.repeat(64) });
  assert.ok(duplicateFingerprint(crop));
  assert.notEqual(duplicateFingerprint(crop), duplicateFingerprint({ ...crop, imageContentHash: 'b'.repeat(64) }));
});

test('custom question marks are part of the attempt snapshot, while legacy MCQs use the exam policy', () => {
  const policy = { correctMarks: 4, incorrectPenalty: 1, partialCredit: false };
  const grade = (extra, selectedOption = 0) => gradeQuestion(snapshotQuestion(row(extra)), { selectedOption }, policy);
  assert.equal(grade({ maxMarks: 1 }).awardedMarks, 4);
  assert.equal(grade({ customMarks: true, maxMarks: 1 }).awardedMarks, 1);
  assert.equal(grade({ customMarks: true }).awardedMarks, 3.5);
  assert.deepEqual(grade({ customMarks: true }, 1), { awardedMarks: -1, maximumMarks: 3.5, isCorrect: false });
});

const uri = process.env.TEST_MONGODB_URI;
test('review, crop, replace, detach and bank edits on an isolated database', {
  skip: !uri && 'Requires disposable local MongoDB', timeout: 90000,
}, async t => {
  const target = new URL(uri);
  assert.equal(target.protocol, 'mongodb:');
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname));
  assert.equal(target.username + target.password, '');
  const dbName = 'navta_studio_scan_test_' + process.pid;
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'local-studio-scan-fixture-only';
  let server;
  try {
    await mongoose.connect(uri, { dbName });
    assert.equal(mongoose.connection.name, dbName);
    const main = await access.system(() => User.create({ name: 'Scan QA', email: 'scan@studio.test',
      password: 'Local-fixture-password-123!', role: 'admin', adminTier: 'main', isProfileComplete: true }));
    const app = express();
    app.use(express.json());
    app.use('/api/navta-test', require('../routes/navtaTestRoutes'));
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = 'http://127.0.0.1:' + server.address().port + '/api/navta-test';
    const auth = 'Bearer ' + jwt.sign({ id: main.id, v: main.sessionVersion || 0 }, process.env.JWT_SECRET);
    const send = async (path, body, method = 'POST') => {
      const multipart = body instanceof FormData;
      const response = await fetch(base + path, { method,
        headers: { Authorization: auth, ...(multipart ? {} : { 'Content-Type': 'application/json' }) },
        body: multipart ? body : JSON.stringify(body), signal: AbortSignal.timeout(15000),
      });
      return { status: response.status, data: await response.json() };
    };
    const edit = (question, changes) => send('/questions/' + question._id,
      { updatedAt: question.updatedAt, version: question.__v, changes }, 'PATCH');
    let uploads = 0;
    t.mock.method(cloud.uploader, 'upload_stream', (_options, finish) => ({
      on() { return this; },
      end() {
        const id = 'test-' + (++uploads);
        finish(null, { public_id: id, secure_url: 'https://assets.test/' + id + '.png', width: 5, height: 5 });
      },
    }));
    t.mock.method(cloud.uploader, 'destroy', async () => ({ result: 'ok' }));
    const picture = (field, color = 'blue') => {
      const canvas = createCanvas(5, 5);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 5, 5);
      const body = new FormData();
      body.append(field, new Blob([canvas.toBuffer('image/png')], { type: 'image/png' }), 'crop.png');
      return body;
    };
    await t.test('confirmation preserves rows and marks and reports exact duplicates plus invalid items', async () => {
      const incoming = [row(), row(), row({ correctAnswer: null }), row({ matchColumns: table('Distance') })];
      const result = await send('/import/confirm', { questions: incoming, workflowStatus: 'published' });
      assert.equal(result.status, 201, JSON.stringify(result.data));
      assert.equal(result.data.imported, 2);
      assert.equal(result.data.duplicates, 1);
      assert.equal(result.data.rejected, 1);
      assert.equal(result.data.rejectedQuestions[0].index, 2);
      const first = result.data.questions[0];
      assert.equal(first.responseFormat, 'matching');
      assert.equal(first.matchColumns.left[0].text, 'Length');
      assert.equal(first.customMarks, true);
      const selected = await selectStandardQuestions({ _id: new mongoose.Types.ObjectId(first._id) }, 1);
      const learner = publicQuestion(selected.questions[0]);
      assert.equal(learner.customMarks, true);
      assert.equal(learner.matchColumns.left[0].text, 'Length');
      assert.equal(learner.correctAnswer, undefined);
      const changed = await edit(first, { maxMarks: 2, matchColumns: table('Displacement') });
      assert.equal(changed.status, 200, JSON.stringify(changed.data));
      assert.equal(changed.data.question.maxMarks, 2);
      assert.equal(changed.data.question.matchColumns.left[0].text, 'Displacement');
      const plain = await edit(changed.data.question, { responseFormat: 'mcq', customMarks: false });
      assert.equal(plain.status, 200);
      assert.equal(plain.data.question.matchColumns?.left?.length || 0, 0);
      assert.equal(plain.data.question.customMarks, false);
    });
    await t.test('multipart matching crop, image replacement and image removal retain the rest of the question', async () => {
      const body = picture('questionImage');
      const data = row({ responseFormat: 'matching' });
      for (const [name, value] of Object.entries(data)) {
        if (name === 'options') value.forEach((option,i) => body.append('option' + 'ABCD'[i], option));
        else body.append(name, name === 'matchColumns' ? JSON.stringify(value) : String(value));
      }
      const created = await send('/questions/pdf-crop', body);
      assert.equal(created.status, 201, JSON.stringify(created.data));
      assert.equal(created.data.question.customMarks, true);
      assert.equal(created.data.question.maxMarks, 3.5);
      assert.equal(created.data.question.matchColumns.right[1].text, 'Second');
      assert.deepEqual(created.data.question.options, data.options);
      const again = await send('/questions/pdf-crop', body);
      assert.equal(again.status, 200);
      assert.equal(again.data.duplicateSkipped, true);
      const q = created.data.question;
      const replacement = picture('images', 'green');
      replacement.append('payload', JSON.stringify({ updatedAt: q.updatedAt, version: q.__v,
        changes: { attachments: [{ fileIndex: 0, altText: 'Revised unit diagram' }] } }));
      const changed = await send('/questions/' + q._id, replacement, 'PATCH');
      assert.equal(changed.status, 200, JSON.stringify(changed.data));
      assert.notEqual(changed.data.question.questionImage.url, q.questionImage.url);
      const detached = await edit(changed.data.question, { attachments: [], maxMarks: 5 });
      assert.equal(detached.status, 200, JSON.stringify(detached.data));
      assert.equal(detached.data.question.questionImages.length, 0);
      assert.ok(!detached.data.question.questionImage?.url);
      assert.equal(detached.data.question.maxMarks, 5);
    });
    await t.test('review attachments are verified for file type, uploader and institution', async () => {
      const bad = new FormData();
      bad.append('image', new Blob(['bad file'], { type: 'image/png' }), 'bad.png');
      assert.equal((await send('/import/image', bad)).status, 400);
      const uploaded = await send('/import/image', picture('image'));
      assert.equal(uploaded.status, 201, JSON.stringify(uploaded.data));
      const question = row({ questionImage: uploaded.data.questionImage });
      assert.equal((await reviewImageMap(main, [question])).size, 1);
      assert.equal((await reviewImageMap({ _id: new mongoose.Types.ObjectId() }, [question])).size, 0);
      assert.equal(await access.storage.run({ institution: new mongoose.Types.ObjectId() },
        async () => (await reviewImageMap(main, [question])).size), 0);
    });
  } finally {
    if (server) { server.close(); server.closeAllConnections(); }
    if (mongoose.connection.name === dbName && mongoose.connection.readyState === 1) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});
