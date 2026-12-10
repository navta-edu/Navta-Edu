const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const PYQ = require('../models/PYQ');
const Subject = require('../models/Subject');
const Chapter = require('../models/Chapter');
const Question = require('../models/NavtaQuestion');
const Job = require('../models/NavtaAIImportJob');
const AdminActivity = require('../models/AdminActivity');
const bank = require('../services/pyqPaperBank');
const { buildPYQFields } = require('../services/pyqMetadata');
const { normalizeQuestion, saveImport } = require('../controllers/pyqImportController');
const access = require('../services/institutionAccess');
const { COMBINED_SENIOR_CLASS } = require('../services/preparationScope');

const owner = '000000000000000000000001';
const stranger = '000000000000000000000002';
const jobId = '000000000000000000000003';
const paperId = '000000000000000000000004';
const institutionId = '000000000000000000000005';
const subjectId = '000000000000000000000006';
const chapterId = '000000000000000000000007';
const questionId = '000000000000000000000008';
const fullMetadata = (examAuthority = 'NEET') => ({
  title: `${examAuthority} complete paper`, paperKind: 'pyq', paperScope: 'full',
  examAuthority, examName: examAuthority, classLevel: COMBINED_SENIOR_CLASS, year: 2025,
  pdfUrl: 'https://example.test/paper.pdf',
});
const question = (subject = 'Physics', classLevel = 'Class 11') => ({
  question: 'Which option is correct?', questionType: 'mcq', options: ['One', 'Two', 'Three', 'Four'],
  correctAnswer: 0, subject, classLevel, maxMarks: 4, chapter: 'Units and Measurements',
});
const completedJob = (createdBy = owner) => ({
  _id: jobId, createdBy, status: 'completed', fileType: 'pdf', result: { acceptedQuestions: [] },
});
function response() {
  return { statusCode: 200, body: undefined,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}
function req(body = {}) { return { user: { _id: owner, role: 'admin' }, body: { ...fullMetadata(), jobId, questions: [question()], ...body } }; }
function queryChain(result) {
  const chain = { then(resolve, reject) { return Promise.resolve(result).then(resolve, reject); } };
  for (const name of ['select', 'populate', 'sort', 'skip', 'limit', 'lean']) chain[name] = () => chain;
  return chain;
}
function institutionHandler(path, method = 'get') {
  return require('../routes/institutionAuthoringRoutes').stack.find(layer => layer.route?.path === path && layer.route.methods[method]).route.stack.at(-1).handle;
}

test('NEET and JEE metadata support combined syllabus and board classes stay separate', () => {
  for (const examAuthority of ['NEET', 'JEE Main', 'JEE Advanced']) {
    assert.equal(bank.metadata({ ...fullMetadata(examAuthority), classLevel: '' }).classLevel, COMBINED_SENIOR_CLASS);
    assert.equal(bank.metadata({ ...fullMetadata(examAuthority), classLevel: 'Class 11 & 12' }).classLevel, COMBINED_SENIOR_CLASS);
    assert.equal(bank.metadata({ ...fullMetadata(examAuthority), paperScope: 'subject', classLevel: 'Class 12' }).classLevel, 'Class 12');
  }
  assert.throws(() => bank.metadata({ ...fullMetadata('CBSE'), classLevel: 'Class 12' }), /Full papers/);
  assert.throws(() => bank.metadata({ ...fullMetadata('CBSE'), paperScope: 'subject' }), /separate class/);
  assert.throws(() => bank.metadata({ ...fullMetadata(), classLevel: 'Class 10' }), /Class 11 and 12/);
  assert.equal(bank.metadata({ ...fullMetadata('CBSE'), paperScope: 'subject', classLevel: 'Class 11' }).classLevel, 'Class 11');
});

test('full-paper schema allows no subject; subject papers still require one', async () => {
  await access.system(async () => {
    await new PYQ({ ...fullMetadata(), uploadedBy: owner }).validate();
    await assert.rejects(new PYQ({ ...fullMetadata(), paperScope: 'subject', uploadedBy: owner }).validate(), /subject/);
    await new PYQ({ ...fullMetadata('CBSE'), paperScope: 'subject', classLevel: 'Class 12', subject: subjectId, uploadedBy: owner }).validate();
  });
});

test('full upload clears stale subject and chapter without querying subject catalog', async t => {
  t.mock.method(Subject, 'exists', () => { throw new Error('Full paper must not need a subject'); });
  const fields = await buildPYQFields({ ...fullMetadata(), subjectId, chapterId });
  assert.equal(fields.subject, null);
  assert.equal(fields.chapter, null);
  assert.equal(fields.classLevel, COMBINED_SENIOR_CLASS);
  assert.equal(fields.paperScope, 'full');
});

test('subject upload validates chapter ownership and keeps board class boundaries', async t => {
  t.mock.method(Subject, 'exists', async filter => { assert.equal(filter._id, subjectId); return true; });
  t.mock.method(Chapter, 'findOne', filter => {
    assert.deepEqual(filter, { _id: chapterId, subject: subjectId });
    return queryChain({ classLevel: 'Class 12' });
  });
  const input = { ...fullMetadata('CBSE'), paperScope: 'subject', classLevel: 'Class 12', subjectId, chapterId };
  assert.equal((await buildPYQFields(input)).subject, subjectId);
  await assert.rejects(buildPYQFields({ ...input, classLevel: 'Class 11' }), /chosen class/);
});

test('scanned full papers retain per-question subject and senior class', () => {
  for (const [examAuthority, subjects] of [['NEET', ['Physics', 'Chemistry', 'Biology']], ['JEE Main', ['Physics', 'Chemistry', 'Mathematics']]]) {
    for (const subject of subjects) for (const classLevel of ['11', 'XII']) {
      const output = normalizeQuestion(question(subject, classLevel), new Map(), fullMetadata(examAuthority));
      assert.equal(output.subject, subject === 'Mathematics' ? 'Maths' : subject);
      assert.equal(output.classLevel, classLevel === '11' ? 'Class 11' : 'Class 12');
      assert.equal(output.chapter, 'Units and Measurements');
      assert.equal(output.correctAnswer, 0);
    }
  }
  for (const [examAuthority, subject] of [['NEET', 'Maths'], ['JEE Advanced', 'Biology'], ['NEET', '']]) {
    assert.throws(() => normalizeQuestion(question(subject), new Map(), fullMetadata(examAuthority)), /subject/);
  }
  assert.throws(() => normalizeQuestion(question('Physics', 'Class 10'), new Map(), fullMetadata()), /Class 11 or Class 12/);
});

test('scan diagram references must belong to the same completed scan', () => {
  const url = 'https://example.test/approved-diagram.png';
  const raw = { ...question(), questionImage: { url, altText: 'Axis' } };
  assert.throws(() => normalizeQuestion(raw, new Map(), fullMetadata()), /this PDF scan/);
  const output = normalizeQuestion(raw, new Map([[url, { width: 240, height: 150 }]]), fullMetadata());
  assert.deepEqual(output.questionImages, [{ url, altText: 'Axis', width: 240, height: 150 }]);
});

test('question bank resolves full-paper subject and class from each question', async t => {
  t.mock.method(Question, 'find', () => queryChain([]));
  const filters = [];
  t.mock.method(PYQ, 'findOne', filter => {
    filters.push(filter);
    return queryChain({ ...fullMetadata('JEE Advanced'), _id: paperId, subject: null,
      questions: [{ ...question('Maths', 'Class 12'), _id: questionId }] });
  });
  const id = `pyq:${paperId}:${questionId}`;
  const resolved = (await bank.resolve([id])).get(id);
  assert.equal(resolved.subject, 'Maths');
  assert.equal(resolved.classLevel, 'Class 12');
  assert.equal(resolved.exam, 'JEE');
  assert.equal(resolved.sourceReference.paperId, paperId);
  assert.equal(filters[0].archivedAt, null);
  assert.equal(filters[0].paperKind, 'pyq');
});

test('scanner refuses a scan owned by another account before paper writes', async t => {
  t.mock.method(Job, 'findById', () => queryChain(completedJob(stranger)));
  t.mock.method(PYQ, 'create', () => { throw new Error('Must not write'); });
  const res = response();
  await saveImport(req(), res);
  assert.equal(res.statusCode, 404);
  assert.match(res.body.message, /scan not found/);
});

test('scanner refuses incomplete scans and non-PDF files', async t => {
  const found = t.mock.method(Job, 'findById', () => queryChain({ ...completedJob(), status: 'processing' }));
  let res = response();
  await saveImport(req(), res);
  assert.equal(res.statusCode, 400);
  found.mock.mockImplementation(() => queryChain({ ...completedJob(), fileType: 'docx' }));
  res = response();
  await saveImport(req(), res);
  assert.equal(res.statusCode, 400);
});

test('scanner rejects a stale paper version before changing questions', async t => {
  t.mock.method(Job, 'findById', () => queryChain(completedJob()));
  t.mock.method(PYQ, 'findById', () => queryChain({ __v: 4 }));
  t.mock.method(PYQ, 'findOneAndUpdate', () => { throw new Error('Stale versions must not write'); });
  const res = response();
  await saveImport(req({ paperId, version: 3 }), res);
  assert.equal(res.statusCode, 409);
  assert.match(res.body.message, /paper changed/);
});

test('scanner uses an atomic expected-version guard for simultaneous appends', async t => {
  const existing = new PYQ({ ...fullMetadata(), _id: paperId, uploadedBy: owner, __v: 4, questions: [] });
  t.mock.method(Job, 'findById', () => queryChain(completedJob()));
  t.mock.method(PYQ, 'findById', () => queryChain(existing));
  t.mock.method(PYQ, 'init', async () => {});
  let filter;
  t.mock.method(PYQ, 'findOneAndUpdate', async input => { filter = input; return null; });
  const res = response();
  await saveImport(req({ paperId, version: 4 }), res);
  assert.equal(res.statusCode, 409);
  assert.equal(filter.__v, 4);
  assert.equal(filter.archivedAt, null);
});

test('scanner saves a mixed-subject full paper with combined metadata', async t => {
  t.mock.method(Job, 'findById', () => queryChain(completedJob()));
  t.mock.method(PYQ, 'init', async () => {});
  t.mock.method(AdminActivity, 'create', async () => {});
  let saved;
  t.mock.method(PYQ, 'create', async fields => { saved = fields; return { ...fields, _id: paperId }; });
  const res = response();
  await saveImport(req({ questions: [question('Physics', 'Class 11'), question('Biology', 'Class 12')] }), res);
  assert.equal(res.statusCode, 201, JSON.stringify(res.body));
  assert.equal(saved.paperScope, 'full');
  assert.equal(saved.subject, null);
  assert.equal(saved.classLevel, COMBINED_SENIOR_CLASS);
  assert.deepEqual(saved.questions.map(row => [row.subject, row.classLevel]), [['Physics', 'Class 11'], ['Biology', 'Class 12']]);
  assert.deepEqual(saved.importJobs, [jobId]);
});

test('institution PYQ list applies real tenant hooks plus senior-class and section rules', async t => {
  const filters = [];
  t.mock.method(PYQ.collection, 'find', filter => { filters.push(filter); return { toArray: async () => [] }; });
  t.mock.method(PYQ.collection, 'countDocuments', async filter => { filters.push(filter); return 0; });
  const request = { user: { role: 'student', institution: institutionId, classLevel: 'Class 11', section: 'A' }, institution: { _id: institutionId }, features: ['pyqs'], query: {} };
  const res = response();
  await access.storage.run({ institution: institutionId }, () => institutionHandler('/pyqs')(request, res));
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  assert.equal(filters.length, 2);
  for (const scoped of filters) {
    const filter = scoped.$and[0];
    assert.equal(String(filter.institution), institutionId, 'private institute list excludes shared and foreign papers');
    const classRules = filter.$and[0].$or;
    assert.ok(classRules.some(rule => rule.classLevel === 'Class 11'));
    const combined = classRules.find(rule => rule.classLevel?.$in);
    assert.deepEqual(combined.classLevel.$in, ['Class 11', 'Class 12', COMBINED_SENIOR_CLASS]);
    assert.deepEqual(combined.$or[0].examAuthority.$in, ['NEET', 'JEE Main', 'JEE Advanced']);
    assert.deepEqual(filter.$and[1].$or.map(rule => rule.section), ['', null, 'A']);
    assert.deepEqual(scoped.$and[1].institution.$in.map(String), ['null', institutionId]);
  }
});

test('junior institute students are not widened to senior combined papers', async t => {
  let filter;
  t.mock.method(PYQ, 'find', input => { filter = input; return queryChain([]); });
  t.mock.method(PYQ, 'countDocuments', async () => 0);
  const res = response();
  await institutionHandler('/pyqs')({ user: { role: 'student', institution: institutionId, classLevel: 'Class 10', section: 'B' }, institution: { _id: institutionId }, features: ['pyqs'], query: {} }, res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(filter.$and[0].$or.map(rule => rule.classLevel), ['', null, 'Class 10']);
  assert.deepEqual(filter.$and[1].$or.map(rule => rule.section), ['', null, 'B']);
});

test('private institute file reads keep class, section and tenant filters', async t => {
  let filter;
  t.mock.method(PYQ, 'findOne', input => { filter = input; return queryChain(null); });
  const res = response();
  await institutionHandler('/pyqs/:id/file')({ params: { id: paperId }, user: { role: 'student', institution: institutionId, classLevel: 'Class 12', section: 'A' }, institution: { _id: institutionId }, features: ['pyqs'] }, res);
  assert.equal(res.statusCode, 404);
  assert.equal(filter._id, paperId);
  assert.equal(filter.institution, institutionId);
  assert.deepEqual(filter.$and[1].$or.map(rule => rule.section), ['', null, 'A']);
  assert.equal(filter.archivedAt, null);
});

test('institute list and file reads reject accounts without PYQ features', async t => {
  t.mock.method(PYQ, 'find', () => { throw new Error('Denied accounts must not query papers'); });
  t.mock.method(PYQ, 'findOne', () => { throw new Error('Denied accounts must not query files'); });
  for (const path of ['/pyqs', '/pyqs/:id/file']) {
    const res = response();
    await institutionHandler(path)({ params: { id: paperId }, user: { role: 'student', institution: institutionId, classLevel: 'Class 12' }, institution: { _id: institutionId }, features: [], query: {} }, res);
    assert.equal(res.statusCode, 403);
  }
});

test('scan-save routes retain authentication and administrator-only access', () => {
  const { protect } = require('../middleware/auth');
  const admin = require('../routes/adminRoutes');
  assert.equal(admin.stack[0].handle, protect);
  const roleGuard = admin.stack[1].handle;
  const denied = response();
  roleGuard({ user: { role: 'student' } }, denied, () => assert.fail('Student must not reach scanner save'));
  assert.equal(denied.statusCode, 403);
  let allowed = false;
  roleGuard({ user: { role: 'admin' } }, response(), () => { allowed = true; });
  assert.equal(allowed, true);
  const content = require('../routes/contentRoutes');
  const detail = content.stack.find(layer => layer.route?.path === '/pyqs/:id/questions');
  assert.equal(detail.route.stack[0].handle, protect);
});
