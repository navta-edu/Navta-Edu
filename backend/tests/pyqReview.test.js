const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const PYQ = require('../models/PYQ');
const ReviewImage = require('../models/NavtaReviewImage');
const access = require('../services/institutionAccess');
const { normalizeQuestion, uniqueRows, updateQuestions } = require('../controllers/pyqImportController');

const question = {
  question: 'Match the following quantities to units.', subject: 'Physics', classLevel: 'Class 11',
  questionType: 'mcq', maxMarks: 3.5, customMarks: true, correctAnswer: 1,
  options: ['A–2, B–1', 'A–1, B–2', 'A–1, B–1', 'A–2, B–2'],
  matchColumns: {
    leftTitle: 'Quantities', rightTitle: 'Units',
    left: [{ label: 'A', text: 'Length' }, { label: 'B', text: 'Mass' }],
    right: [{ label: '1', text: 'm' }, { label: '2', text: 'kg' }],
  },
};

test('PYQ matching saves a complete table, marks and choices and rejects malformed columns', () => {
  const data = normalizeQuestion(question, new Map());
  assert.equal(data.responseFormat, 'matching');
  assert.equal(data.maxMarks, 3.5);
  assert.equal(data.customMarks, true);
  assert.deepEqual(data.matchColumns, question.matchColumns);
  assert.throws(() => normalizeQuestion({ ...question, matchColumns: { ...question.matchColumns, right: [] } }, new Map()), /matching|column/i);
  assert.throws(() => normalizeQuestion({ ...question, maxMarks: -1 }, new Map()), /marks/i);
  assert.throws(() => normalizeQuestion({ ...question, question: '[[NAVTA_VISUAL]]' }, new Map()), /text or an image/);
});

test('PYQ duplicate imports keep existing IDs, different marks, answers, images and cases', () => {
  const row = normalizeQuestion(question, new Map());
  const existing = { ...row, _id: new mongoose.Types.ObjectId() };
  const items = [
    existing, row, { ...row, question: 'Q1. ' + row.question },
    { ...row, maxMarks: 4 }, { ...row, correctAnswer: 2 },
    { ...row, questionImages: [{ url: 'https://example.invalid/review.png' }] },
    { ...row, caseParts: [{}] }, { ...row, caseParts: [{}] },
  ];
  const { rows, duplicates } = uniqueRows(items, [existing]);
  assert.equal(duplicates, 2);
  assert.equal(rows.length, 6);
  assert.equal(rows[0]._id, existing._id);
});

const uri = process.env.TEST_MONGODB_URI;
test('saved PYQ edits preserve source PDF, scope, marks, IDs and trusted images', {
  skip: !uri && 'Use disposable local MongoDB.',
}, async () => {
  const parsed = new URL(uri);
  assert.equal(parsed.protocol, 'mongodb:');
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname) && !parsed.username && !parsed.password);
  await mongoose.connect(uri, { dbName: 'navta_team_test_pyq_review' });
  try {
    const user = { _id: new mongoose.Types.ObjectId(), role: 'admin', adminTier: 'main' };
    const institution = new mongoose.Types.ObjectId();
    const foreign = new mongoose.Types.ObjectId();
    const scope = fn => access.storage.run({ institution }, fn);
    const A = 'https://example.invalid/source.png', B = 'https://example.invalid/replacement.png';
    const data = Buffer.from('synthetic pdf bytes');
    const paper = await scope(() => PYQ.create({
      uploadedBy: user._id, title: 'Practice', examName: 'NEET', paperScope: 'full', year: 2024,
      privateFile: { name: 'sample.pdf', size: data.length, data },
      questions: [{ ...question, questionImages: [{ url: A }] }, { ...question, question: 'Delete this row.' }],
      questionCount: 2,
    }));
    const call = async (body, tenant = institution) => {
      const res = { code: 200, status(n) { this.code = n; return this; }, json(value) { this.data = value; } };
      await access.storage.run({ institution: tenant }, () => updateQuestions({ body, user, params: { id: paper.id } }, res));
      return res;
    };
    const read = () => scope(() => PYQ.findById(paper.id).select('+questions +privateFile.data').lean().exec());
    const [first, second] = paper.questions.map(row => row.id);
    const next = { ...question, _id: first, maxMarks: 7, questionImages: [{ url: B }] };
    const body = { version: 0, questions: [next, question, question], removedIds: [second] };
    assert.equal((await call(body, foreign)).code, 404);
    assert.equal((await call(body)).code, 400, 'reject arbitrary image URLs');
    await scope(() => ReviewImage.create({ owner: user._id, url: B, expiresAt: new Date(Date.now() + 360000) }));
    assert.equal((await call({ ...body, removedIds: [] })).code, 400, 'silently omitted saved rows are rejected');
    const saved = await call(body);
    assert.equal(saved.code, 200, JSON.stringify(saved.data));
    assert.equal(saved.data.duplicates, 1);
    assert.equal(saved.data.questionCount, 2);
    const updated = await read();
    assert.equal(String(updated.questions[0]._id), first);
    assert.equal(updated.questions[0].maxMarks, 7);
    assert.equal(updated.questions[0].questionImages[0].url, B);
    assert.equal(updated.questions[0].responseFormat, 'matching');
    assert.equal(updated.questions[0].matchColumns.right[1].text, 'kg');
    assert.notEqual(String(updated.questions[1]._id), second);
    assert.deepEqual(Buffer.from(updated.privateFile.data.buffer), data);
    assert.equal((await call(body)).code, 409, 'stale editor cannot remove or overwrite rows');
    const removed = await call({ version: 1, questions: [{ ...next, questionImages: [] }], removedIds: [String(updated.questions[1]._id)] });
    assert.equal(removed.code, 200);
    assert.deepEqual((await read()).questions[0].questionImages, []);
    const empty = await call({ version: 2, questions: [], removedIds: [first] });
    assert.equal(empty.code, 200);
    assert.equal((await read()).questionCount, 0);
  } finally {
    await mongoose.disconnect();
  }
});
