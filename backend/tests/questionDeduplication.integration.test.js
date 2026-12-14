const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const access = require('../services/institutionAccess');
const User = require('../models/User');
const Institution = require('../models/Institution');
const Question = require('../models/NavtaQuestion');
const Batch = require('../models/QuestionDuplicateCleanup');
const { saveUniqueQuestion, findExact } = require('../services/questionDeduplication');
const { buildQuestionBankFilter } = require('../services/navtaQuestionBankService');
const { selectStandardQuestions } = require('../services/navtaStandardQuestions');
const paperBank = require('../services/pyqPaperBank');
const uri = process.env.TEST_MONGODB_URI;
const dbName = 'navta_question_duplicate_test';
const base = extra => ({ subject: 'Physics', exam: 'Boards', classLevel: 'Class 11', chapter: 'Units and Measurements',
  difficulty: 'Easy', questionType: 'mcq', question: 'Which is the SI base unit of length?',
  options: ['metre', 'second', 'kelvin', 'ampere'], correctAnswer: 0, explanation: 'Length is measured in metres.',
  workflowStatus: 'published', isActive: true, maxMarks: 1, ...extra });

test('strict duplicate prevention and recoverable cleanup with real isolated MongoDB and HTTP routes', {
  skip: !uri && 'Set TEST_MONGODB_URI to a disposable loopback MongoDB replica set.', timeout: 90000,
}, async t => {
  const target = new URL(uri);
  assert.equal(target.protocol, 'mongodb:');
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname), 'Only a fresh loopback database may be used.');
  assert.equal(target.username, ''); assert.equal(target.password, '');
  assert.equal(dbName, 'navta_question_duplicate_test');
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'local-synthetic-duplicate-regression-fixture-2026';
  let server;
  try {
    await mongoose.connect(uri, { dbName });
    assert.equal(mongoose.connection.name, dbName);
    await mongoose.connection.dropDatabase();
    const main = await access.system(() => User.create({ name: 'Duplicate QA Main', email: 'main@duplicate-fixture.test',
      password: 'Local-fixture-password-123!', role: 'admin', adminTier: 'main', isProfileComplete: true }));
    const [A, B] = await Institution.create([
      { name: 'Duplicate QA A', code: 'DUPLICATE_QA_A', createdBy: main._id },
      { name: 'Duplicate QA B', code: 'DUPLICATE_QA_B', createdBy: main._id },
    ]);
    const [subA, other, contentOnly] = await access.system(() => User.create(['questions', 'other', 'content'].map(name => ({
      name: `Duplicate QA ${name}`, email: `${name}@duplicate-fixture.test`, password: 'Local-fixture-password-123!',
      role: 'admin', assignedInstitutions: [A._id], permissions: [name === 'content' ? 'content.manage' : 'questions.manage'], isProfileComplete: true,
    }))));
    await Promise.all([User.init(), Question.init(), Batch.init()]);
    const scoped = (institution, fn) => access.storage.run({ institution: institution?._id || null }, async () => await fn());
    async function legacy(institution, fields) {
      const record = await scoped(institution, async () => {
        const document = new Question(base(fields)); await document.validate(); return document.toObject();
      });
      delete record.deduplicationHash;
      record.createdAt = new Date(); record.updatedAt = new Date(); record.__v = 0;
      await Question.collection.insertOne(record);
      return record;
    }
    const app = express(); app.use(express.json({ limit: '6mb' }));
    app.use((req, res, next) => access.storage.run({ institution: null }, next));
    app.use('/api/question-duplicates', require('../routes/questionDuplicateRoutes'));
    app.use('/api/navta-test', require('../routes/navtaTestRoutes'));
    server = http.createServer(app); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const origin = `http://127.0.0.1:${server.address().port}/api`;
    async function request(user, path, { method = 'GET', body, scope = A.id } = {}) {
      const headers = { 'Content-Type': 'application/json' };
      if (user) headers.Authorization = 'Bearer ' + jwt.sign({ id: user.id, v: user.sessionVersion || 0 }, process.env.JWT_SECRET);
      if (scope) headers['X-Navta-Institution'] = String(scope);
      const response = await fetch(origin + path, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15000) });
      return { status: response.status, data: await response.json() };
    }
    const preview = (body, user = subA, scope = A.id) => request(user, '/question-duplicates/preview', { method: 'POST', body, scope });
    const archive = (id, user = subA, scope = A.id) => request(user, '/question-duplicates/archive', { method: 'POST', body: { previewId: id }, scope });

    await t.test('parallel manual saves select one canonical record within each institution', async () => {
      const results = await Promise.all(Array.from({ length: 12 }, () => scoped(A, () => saveUniqueQuestion(base()))));
      assert.equal(results.filter(item => item.created).length, 1);
      assert.equal(new Set(results.map(item => String(item.question._id))).size, 1);
      assert.equal(await access.system(() => Question.countDocuments({ institution: A._id })), 1);
      assert.equal((await scoped(B, () => saveUniqueQuestion(base()))).created, true);
      assert.equal((await scoped(null, () => saveUniqueQuestion(base()))).created, true);
      assert.equal(await access.system(() => Question.countDocuments({ question: base().question })), 3);
      await assert.rejects(access.storage.run({ institutions: [A.id, B.id] }, () => saveUniqueQuestion(base())), /Select an institution/);
    });
    await t.test('answers, signs, formulas and images remain distinct; schema supports the school catalog', async () => {
      for (const extra of [{ correctAnswer: 1 }, { question: 'What is +2 V?' }, { question: 'What is -2 V?' },
        { question: 'What is $x^{-2}$?' }, { question: 'What is $x^2$?' },
        { hasVisual: true, questionImage: { url: 'https://fixture.test/a.png' }, imageContentHash: 'a'.repeat(64) },
        { hasVisual: true, questionImage: { url: 'https://fixture.test/b.png' }, imageContentHash: 'b'.repeat(64) }]) {
        assert.equal((await scoped(A, () => saveUniqueQuestion(base(extra)))).created, true);
      }
      for (const subject of ['Science', 'Social Science', 'Maths']) for (let grade = 6; grade <= 10; grade++) {
        const document = new Question(base({ subject, classLevel: `Class ${grade}`, chapter: 'Synthetic catalog fixture' }));
        await scoped(A, () => document.validate());
      }
      const alias = new Question(base({ subject: 'SST', classLevel: 'VIII', chapter: 'Synthetic catalog fixture' }));
      await scoped(A, () => alias.validate()); assert.equal(alias.subject, 'Social Science'); assert.equal(alias.classLevel, 'Class 8');
      await assert.rejects(scoped(A, () => new Question(base({ subject: 'Science', classLevel: 'Class 8', exam: 'NEET' })).validate()), /preparation|subject|class/i);
    });
    await t.test('new sources reuse a canonical question and retain their import provenance', async () => {
      const bookImport = new mongoose.Types.ObjectId(), paperImport = new mongoose.Types.ObjectId(), paperQuestion = new mongoose.Types.ObjectId();
      const reused = await scoped(A, () => saveUniqueQuestion(base({ sourceDocument: { bookImport, fileName: 'synthetic-book.pdf', importedByAI: true } })));
      assert.equal(reused.created, false);
      await scoped(A, () => saveUniqueQuestion(base({ sourceDocument: { paperImport, paperQuestion, paperKind: 'pyq', fileName: 'synthetic-paper.pdf', importedByAI: true } })));
      const canonical = await scoped(A, () => Question.findById(reused.question._id).select('+duplicateSources').lean());
      assert.equal(canonical.duplicateSources.length, 2);
      assert.equal(canonical.sourceDocument?.bookImport, undefined);
      assert.equal(await scoped(A, () => Question.countDocuments(buildQuestionBankFilter({ bookImport: String(bookImport) }))), 1);
    });
    let cleanup, oldCopy, keep;
    await t.test('preview is isolated, permissions enforced and case groups protected', async () => {
      keep = await legacy(A, { question: 'Which is the SI unit of time?', workflowStatus: 'published' });
      oldCopy = await legacy(A, { question: 'Which is the SI unit of time?', workflowStatus: 'draft', isActive: false });
      await legacy(B, { question: 'Which is the SI unit of time?' });
      await legacy(B, { question: 'Which is the SI unit of time?' });
      for (let order = 0; order < 2; order++) await legacy(A, { question: `Case question ${order}?`, caseStudy: { id: 'duplicate-case-fixture', passage: 'Synthetic source.', size: 2, order } });
      for (const [actor, status] of [[null, 401], [contentOnly, 403]]) assert.equal((await preview({}, actor)).status, status);
      assert.equal((await preview({}, subA, B.id)).status, 403);
      assert.equal((await preview({}, subA, null)).status, 403);
      const result = await preview({}); assert.equal(result.status, 200, JSON.stringify(result.data));
      cleanup = result.data;
      assert.equal(cleanup.duplicateCount, 1); assert.equal(cleanup.protectedGroups, 2);
      assert.equal(cleanup.groups[0].canonicalId, String(keep._id));
      assert.deepEqual(cleanup.groups[0].duplicateIds, [String(oldCopy._id)]);
      assert.equal((await preview({}, main, null)).data.duplicateCount, 0, 'Main All must not scan all institutions');
      assert.equal((await archive(cleanup.id, other)).status, 404);
    });
    await t.test('archive removes copies from new bank selections and Undo preserves original IDs and content', async () => {
      const archived = await archive(cleanup.id); assert.equal(archived.status, 200, JSON.stringify(archived.data));
      const stored = await scoped(A, () => Question.findById(oldCopy._id).lean());
      assert.equal((await scoped(A, () => Question.findById(keep._id))).__v, keep.__v + 1, 'The kept version participates in the cleanup transaction.');
      assert.equal(stored.workflowStatus, 'archived'); assert.equal(String(stored.duplicateOf), String(keep._id));
      assert.equal(stored.question, oldCopy.question); assert.deepEqual(stored.options, oldCopy.options);
      assert.ok(await scoped(A, () => Question.findById(oldCopy._id)), 'Historical references retain the archived document');
      const withdrawn = await legacy(A, { question: 'Manually withdrawn question?', workflowStatus: 'archived', isActive: false });
      const foreign = await legacy(B, { question: 'A foreign assigned question?' });
      const retained = await scoped(A, () => Question.find(require('../services/questionDeduplication').assignedQuestionFilter([keep._id, oldCopy._id, withdrawn._id, foreign._id])).lean());
      assert.deepEqual(retained.map(item => String(item._id)).sort(), [String(keep._id), String(oldCopy._id)].sort(), 'An owned attempt keeps archived copies without exposing withdrawn or foreign questions');
      const list = await request(subA, '/navta-test/questions?page=1&pageSize=100');
      assert.equal(list.status, 200); assert.ok(!list.data.questions.some(item => item._id === String(oldCopy._id)));
      await assert.rejects(scoped(A, () => paperBank.resolve([String(oldCopy._id)])), /unavailable/);
      const selection = await scoped(A, () => selectStandardQuestions({ institution: A._id, isActive: true }, 100));
      assert.ok(!selection.questions.some(item => String(item._id) === String(oldCopy._id)));
      assert.equal((await request(other, '/question-duplicates/undo', { method: 'POST', body: { batchId: cleanup.id } })).status, 404);
      const undone = await request(subA, '/question-duplicates/undo', { method: 'POST', body: { batchId: cleanup.id } });
      assert.equal(undone.status, 200, JSON.stringify(undone.data));
      const restored = await scoped(A, () => Question.findById(oldCopy._id).lean());
      assert.equal(restored.workflowStatus, 'draft'); assert.equal(restored.isActive, false); assert.ok(!restored.duplicateOf);
      assert.equal((await archive(cleanup.id)).status, 409);
      const history = await request(subA, '/question-duplicates/batches'); assert.equal(history.data.batches[0].status, 'undone');
    });
    await t.test('edited content makes a preview stale and a later Undo uses compare-and-swap', async () => {
      const result = await preview({}); assert.equal(result.data.duplicateCount, 1);
      await scoped(A, () => Question.updateOne({ _id: oldCopy._id }, { $set: { explanation: 'Reviewed later.' } }));
      assert.equal((await archive(result.data.id)).status, 409);
      assert.equal((await scoped(A, () => Question.findById(oldCopy._id))).workflowStatus, 'draft');
      await scoped(A, () => Question.updateOne({ _id: oldCopy._id }, { $set: { explanation: keep.explanation } }));
      const fresh = await preview({}); assert.equal((await archive(fresh.data.id)).status, 200);
      await scoped(A, () => Question.updateOne({ _id: oldCopy._id }, { $set: { explanation: 'A deliberate archived edit.' } }));
      assert.equal((await request(subA, '/question-duplicates/undo', { method: 'POST', body: { batchId: fresh.data.id } })).status, 409);
    });
    await t.test('manual and AI confirmation responses count reused questions accurately', async () => {
      const fields = base({ question: 'Synthetic manual API question?' });
      const first = await request(subA, '/navta-test/questions', { method: 'POST', body: fields });
      assert.equal(first.status, 201, JSON.stringify(first.data)); assert.equal(first.data.duplicateSkipped, false);
      const again = await request(subA, '/navta-test/questions', { method: 'POST', body: fields });
      assert.equal(again.status, 200, JSON.stringify(again.data)); assert.equal(again.data.duplicateSkipped, true);
      assert.equal(again.data.question._id, first.data.question._id);
      const result = await request(subA, '/navta-test/import/confirm', { method: 'POST', body: { questions: [fields, fields], workflowStatus: 'published' } });
      assert.equal(result.status, 200, JSON.stringify(result.data)); assert.equal(result.data.imported, 0); assert.equal(result.data.duplicates, 2);
    });
    await t.test('an edit invalidates its old hash and subsequent saves still reuse its current content', async () => {
      const initial = await scoped(A, () => saveUniqueQuestion(base({ question: 'Synthetic editable question?' })));
      await scoped(A, () => Question.updateOne({ _id: initial.question._id }, { $set: { question: 'Synthetic edited question?' } }));
      const changed = await scoped(A, () => Question.findById(initial.question._id).select('+deduplicationHash'));
      assert.equal(changed.deduplicationHash, undefined);
      const found = await scoped(A, () => findExact(base({ question: 'Synthetic edited question?' })));
      assert.equal(String(found._id), String(initial.question._id));
      assert.equal((await scoped(A, () => saveUniqueQuestion(base({ question: 'Synthetic edited question?' })))).created, false);
      assert.equal((await scoped(A, () => saveUniqueQuestion(base({ question: 'Synthetic editable question?' })))).created, true);
    });
    await t.test('concurrent reviewed edits use unique-index protection and reject a conflicting answer only as a review match', async () => {
      const [one, two] = await Promise.all(['one', 'two'].map(label => scoped(A, () => saveUniqueQuestion(base({ question: `Synthetic concurrent edit ${label}?` })))));
      const results = await Promise.all([one, two].map(item => request(subA, `/navta-test/questions/${item.question._id}`, { method: 'PATCH', body: {
        updatedAt: item.question.updatedAt.toISOString(), version: item.question.__v, changes: { question: 'Synthetic common edited question?' },
      } })));
      assert.deepEqual(results.map(result => result.status).sort(), [200, 409], JSON.stringify(results));
      assert.equal(await scoped(A, () => Question.countDocuments({ question: 'Synthetic common edited question?' })), 1);
      const conflicting = await request(subA, '/navta-test/questions', { method: 'POST', body: base({ correctAnswer: 2 }) });
      assert.equal(conflicting.status, 201, JSON.stringify(conflicting.data));
      assert.ok(conflicting.data.duplicates.length);
      assert.ok(conflicting.data.duplicates.every(match => match.match === 'review' && match.autoRemovable === false));
    });
    await t.test('changing a diagram cannot retain a stale hash for its previous image', async () => {
      const fields = base({ question: 'Synthetic image edit fixture?', questionImage: { url: 'https://fixture.test/old.png' }, imageContentHash: 'a'.repeat(64) });
      const saved = await scoped(A, () => saveUniqueQuestion(fields));
      await scoped(A, async () => {
        const document = await Question.findById(saved.question._id);
        document.questionImage = { url: 'https://fixture.test/new.png' };
        await document.save();
      });
      const edited = await scoped(A, () => Question.findById(saved.question._id).select('+imageContentHash'));
      assert.equal(edited.imageContentHash, undefined);
      assert.equal((await scoped(A, () => saveUniqueQuestion(fields))).created, true, 'The original diagram is a distinct question now.');
      await scoped(A, () => Question.updateOne({ _id: saved.question._id }, { $set: { questionImage: { url: 'https://fixture.test/another.png' } } }));
      assert.equal((await scoped(A, () => Question.findById(saved.question._id).select('+imageContentHash'))).imageContentHash, undefined);
    });
    await t.test('Tocho preserves global scope, provenance and archived IDs across routing retries without AI calls', async () => {
      const books = require('../services/tochoBooks');
      const jobs = mongoose.connection.db.collection('tochoJobs');
      const units = mongoose.connection.db.collection('tochoUnits');
      async function route(questionText, label) {
        const job = await books.createJob({ owner: main._id, fileName: `${label}.pdf`, title: label, size: 22, fingerprint: label.padEnd(64, '0'), hints: {} });
        const id = new mongoose.Types.ObjectId(job._id);
        await jobs.updateOne({ _id: id }, { $set: { scannedAll: true, status: 'failed' } });
        await units.insertOne({ _id: `${id}:0000000001`, book: id, number: 1, items: [{ _id: `${id}:0000000001:0`, unit: 1, index: 0,
          kind: 'question', text: questionText, classification: base({ question: undefined, workflowStatus: undefined, isActive: undefined }), number: '1', scope: 'Synthetic fixture' }] });
        await scoped(A, () => books.startJob(String(id), main._id));
        for (let i = 0; i < 100; i++) {
          const current = await jobs.findOne({ _id: id });
          if (['complete', 'failed'].includes(current.status)) { assert.equal(current.status, 'complete', current.error); return current; }
          await new Promise(resolve => setTimeout(resolve, 10));
        }
        throw new Error('Synthetic Tocho routing did not complete.');
      }
      const job = await route('Synthetic Tocho resumable question?', 'synthetic-tocho-fixture');
      const question = await access.system(() => Question.findOne({ 'sourceDocument.bookImport': job._id }));
      assert.ok(question); assert.equal(question.institution, null);
      await access.system(() => Question.updateOne({ _id: question._id }, { $set: { workflowStatus: 'archived', isActive: false } }));
      await jobs.updateOne({ _id: job._id }, { $set: { status: 'failed' } });
      await scoped(A, () => books.startJob(String(job._id), main._id));
      for (let i = 0; i < 100; i++) {
        const current = await jobs.findOne({ _id: job._id });
        if (['complete', 'failed'].includes(current.status)) { assert.equal(current.status, 'complete', current.error); break; }
        await new Promise(resolve => setTimeout(resolve, 10));
      }
      const restored = await access.system(() => Question.findById(question._id));
      assert.equal(restored.workflowStatus, 'archived'); assert.equal(restored.institution, null);
      assert.equal(await access.system(() => Question.countDocuments({ 'sourceDocument.bookImport': job._id })), 1);
    });
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    if (mongoose.connection.readyState) { assert.equal(mongoose.connection.name, dbName); await mongoose.connection.dropDatabase(); await mongoose.disconnect(); }
    if (previousSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = previousSecret;
  }
});
