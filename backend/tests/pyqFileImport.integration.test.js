const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const access = require('../services/institutionAccess');
const User = require('../models/User');
const Institution = require('../models/Institution');
const Subject = require('../models/Subject');
const Chapter = require('../models/Chapter');
const PYQ = require('../models/PYQ');
const Question = require('../models/NavtaQuestion');
const Job = require('../models/NavtaAIImportJob');
const paperBank = require('../services/pyqPaperBank');
const scanner = require('../services/navtaAIImportService');
const { COMBINED_SENIOR_CLASS } = require('../services/preparationScope');

const uri = process.env.TEST_MONGODB_URI;
const dbName = 'navta_team_test_pyq_files';

function assertDisposableDatabase() {
  const target = new URL(uri);
  assert.equal(target.protocol, 'mongodb:');
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname), 'PYQ integration tests require a disposable loopback replica set.');
  assert.equal(target.username, '');
  assert.equal(target.password, '');
  assert.equal(dbName, 'navta_team_test_pyq_files');
}

function syntheticPdf() {
  const stream = 'BT /F1 12 Tf 40 120 Td (Synthetic PYQ regression fixture) Tj ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 180] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((object, index) => { offsets.push(Buffer.byteLength(pdf)); pdf += `${index + 1} 0 obj\n${object}\nendobj\n`; });
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 6\n0000000000 65535 f \n${offsets.slice(1).map(offset => String(offset).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf);
}

const objective = (subject = 'Physics', classLevel = 'Class 11', extra = {}) => ({
  subject, classLevel, chapter: classLevel === 'Class 12' ? 'Current Electricity' : 'Units and Measurements',
  question: `Synthetic ${subject} ${classLevel} question?`, questionType: 'mcq', responseFormat: 'mcq',
  options: ['Metre', 'Second', 'Kilogram', 'Kelvin'], correctAnswer: 0, explanation: 'Synthetic reviewed solution.',
  maxMarks: 4, difficulty: 'Easy', sourcePage: 1, ...extra,
});

test('retained PYQ PDF uploads, scan provenance and Question Bank copies with real MongoDB', {
  skip: !uri && 'Set TEST_MONGODB_URI to a disposable loopback MongoDB replica set.', timeout: 90000,
}, async t => {
  assertDisposableDatabase();
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'local-pyq-file-regression-fixtures-only-2026';
  const bytes = syntheticPdf();
  let server;
  let scannedQuestions = [];
  const scanCalls = [];
  try {
    await mongoose.connect(uri, { dbName });
    assert.equal(mongoose.connection.name, dbName);
    await mongoose.connection.dropDatabase();
    const main = await access.system(() => User.create({ name: 'PYQ QA Main', email: 'main@pyq-fixture.test',
      password: 'Local-fixture-password-123!', role: 'admin', adminTier: 'main', isProfileComplete: true }));
    const features = require('../config/institutionFeatures.json');
    const featurePolicy = { student: features.filter(item => item.roles.includes('student')).map(item => item.id),
      faculty: features.filter(item => item.roles.includes('faculty')).map(item => item.id) };
    const [A, B] = await Institution.create([
      { name: 'PYQ QA A', code: 'PYQ_QA_A', createdBy: main._id, featurePolicy },
      { name: 'PYQ QA B', code: 'PYQ_QA_B', createdBy: main._id, featurePolicy },
    ]);
    const [senior, junior, classEleven, wrongSection, foreign, faculty, subA, contentOnly] = await access.system(() => User.create([
      ['senior', A, 'Class 12', 'A', 'student'], ['junior', A, 'Class 10', 'A', 'student'],
      ['eleven', A, 'Class 11', 'A', 'student'], ['section', A, 'Class 11', 'B', 'student'],
      ['foreign', B, 'Class 12', 'A', 'student'], ['faculty', A, 'Class 12', '', 'teacher'],
      ['sub', null, '', '', 'admin'], ['content', null, '', '', 'admin'],
    ].map(([name, institution, classLevel, section, role]) => ({ name, role, institution: institution?._id,
      email: `${name}@pyq-fixture.test`, password: 'Local-fixture-password-123!', memberId: name,
      classLevel, section, isProfileComplete: true,
      ...(['sub', 'content'].includes(name) ? { permissions: name === 'sub' ? ['content.manage', 'questions.manage', 'tests.manage'] : ['content.manage'], assignedInstitutions: [A._id] } : {}) }))));
    const physics = await Subject.create({ name: 'Physics', code: 'PYQ_QA_PHYSICS' });
    const chapter = await access.system(() => Chapter.create({ subject: physics._id, examination: 'Boards', classLevel: 'Class 12', title: 'Current Electricity' }));
    await Promise.all([User.init(), PYQ.init(), Question.init(), Job.init()]);

    t.mock.method(scanner, 'analyseNavtaImport', async input => {
      assert.deepEqual(Buffer.from(input.file.buffer), bytes, 'The scan must read the exact retained PDF, not a new upload or external URL.');
      assert.equal(input.file.mimetype, 'application/pdf');
      scanCalls.push({ subject: input.subject, exam: input.exam, classLevel: input.classLevel,
        startPage: input.startPage, endPage: input.endPage, size: input.file.size });
      await input.onProgress?.({ stage: 'analysing', message: 'Synthetic local scan fixture', completedPages: 1, totalPages: 1 });
      return { acceptedQuestions: structuredClone(scannedQuestions), droppedQuestions: [], documentInfo: { pageCount: 1 },
        summary: { detected: scannedQuestions.length, accepted: scannedQuestions.length, dropped: 0 } };
    });

    const app = express();
    app.use(express.json({ limit: '6mb' }));
    app.use((req, res, next) => access.storage.run({ institution: null }, next));
    app.use('/api/admin', require('../routes/adminRoutes'));
    app.use('/api/content', require('../routes/contentRoutes'));
    app.use('/api/navta-test', require('../routes/navtaTestRoutes'));
    server = http.createServer(app);
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const origin = `http://127.0.0.1:${server.address().port}/api`;
    async function request(user, path, { method = 'GET', body, scope } = {}) {
      const headers = {};
      if (user) headers.Authorization = 'Bearer ' + jwt.sign({ id: user.id, v: user.sessionVersion || 0 }, process.env.JWT_SECRET);
      if (scope) headers['X-Navta-Institution'] = String(scope);
      const multipart = body instanceof FormData;
      if (body && !multipart) headers['Content-Type'] = 'application/json';
      const response = await fetch(origin + path, { method, headers, body: multipart ? body : body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(20000) });
      const json = response.headers.get('content-type')?.includes('json');
      return { status: response.status, headers: response.headers, data: json ? await response.json() : Buffer.from(await response.arrayBuffer()) };
    }
    const metadata = extra => ({ title: 'Synthetic retained full NEET paper', paperKind: 'pyq', paperScope: 'full',
      examAuthority: 'NEET', examName: 'NEET', classLevel: COMBINED_SENIOR_CLASS, year: '2025', ...extra });
    function fileBody(fields = metadata(), buffer = bytes, filename = 'synthetic-pyq.pdf') {
      const form = new FormData();
      for (const [name, value] of Object.entries(fields)) if (value !== undefined && value !== null) form.set(name, String(value));
      form.set('file', new Blob([buffer], { type: 'application/pdf' }), filename);
      return form;
    }
    async function upload(fields = metadata(), { scope = A.id, as = main } = {}) {
      const response = await request(as, '/admin/pyqs/upload', { method: 'POST', body: fileBody(fields), scope });
      assert.equal(response.status, 201, JSON.stringify(response.data));
      return response.data;
    }
    async function scan(paper, questions, { scope = A.id, as = main, hints = {} } = {}) {
      scannedQuestions = questions;
      const response = await request(as, `/admin/pyqs/${paper.id}/scan`, { method: 'POST', body: { startPage: 1, endPage: 1, ...hints }, scope });
      assert.equal(response.status, 202, JSON.stringify(response.data));
      assert.equal(response.data.paperId, paper.id);
      let job;
      for (let attempt = 0; attempt < 100; attempt++) {
        job = await access.system(() => Job.findById(response.data.jobId).lean());
        if (['completed', 'failed'].includes(job?.status)) break;
        await new Promise(resolve => setTimeout(resolve, 20));
      }
      assert.equal(job?.status, 'completed', JSON.stringify(job?.error));
      assert.equal(String(job.paper), paper.id);
      assert.equal(String(job.createdBy), as.id);
      assert.equal(String(job.institution), scope || 'null');
      return { ...response.data, questions: job.result.acceptedQuestions };
    }
    const save = (paper, job, extra = {}, scope = A.id, actor = main) => request(actor, '/admin/pyqs/import', {
      method: 'POST', scope, body: { paperId: paper.id, jobId: job.jobId, version: job.version,
        questions: job.questions, addToQuestionBank: true, bankWorkflowStatus: 'published', ...extra },
    });

    await t.test('multipart upload validates file bytes, metadata and real admin access', async () => {
      for (const user of [null, senior, faculty]) {
        const response = await request(user, '/admin/pyqs/upload', { method: 'POST', body: fileBody(), scope: user === main ? A.id : undefined });
        assert.equal(response.status, user ? 403 : 401);
      }
      const before = await access.system(() => PYQ.countDocuments({}));
      assert.equal((await request(main, '/admin/pyqs/upload', { method: 'POST', body: fileBody(metadata(), Buffer.from('MZ fake executable')), scope: A.id })).status, 400);
      assert.equal((await request(main, '/admin/pyqs/upload', { method: 'POST', body: fileBody(metadata(), bytes, 'wrong.txt'), scope: A.id })).status, 400);
      assert.equal((await request(main, '/admin/pyqs/upload', { method: 'POST', body: fileBody(metadata({ examAuthority: 'CBSE', examName: 'CBSE', classLevel: 'Class 12' })), scope: A.id })).status, 400);
      assert.equal((await request(main, '/admin/pyqs/upload', { method: 'POST', body: fileBody(metadata({ paperKind: 'unclassified' })), scope: A.id })).status, 400);
      assert.equal(await access.system(() => PYQ.countDocuments({})), before);
    });

    await t.test('school catalogue subjects resolve to real IDs once during explicit concurrent PDF uploads', async () => {
      assert.equal(await Subject.countDocuments({ name: 'Science' }), 0);
      const fields = metadata({ title: 'Class 6 Science paper', paperScope: 'subject', subjectId: 'navta-subject-5',
        examAuthority: 'CBSE', examName: 'CBSE', classLevel: 'Class 6' });
      const uploads = await Promise.all([upload(fields), upload(fields), upload(fields)]);
      const science = await Subject.findOne({ name: 'Science' });
      assert.ok(science);
      assert.equal(await Subject.countDocuments({ name: 'Science' }), 1);
      for (const saved of uploads) assert.equal(String((await access.system(() => PYQ.findById(saved.id).lean())).subject), String(science._id));
      const sst = await Subject.create({ name: 'SST', code: 'QA_SST_ALIAS' });
      const social = await upload({ ...fields, title: 'Class 6 SST paper', subjectId: 'navta-subject-6' });
      assert.equal(String((await access.system(() => PYQ.findById(social.id).lean())).subject), String(sst._id));
      assert.equal(await Subject.countDocuments({ name: 'Social Science' }), 0, 'alias links remain intact');
      const subjects = await request(junior, '/content/navta-subjects');
      assert.ok(subjects.data.data.some(row => row.name === 'Science' && String(row._id) === String(science._id)));
      const before = await Subject.countDocuments();
      const invalid = await request(main, '/admin/pyqs/upload', { method: 'POST', body: fileBody({ ...fields, subjectId: 'navta-subject-99' }), scope: A.id });
      assert.equal(invalid.status, 400);
      assert.equal(await Subject.countDocuments(), before);
    });

    await t.test('retained PDF roundtrip excludes bytes from lists and enforces tenant, senior class and archive access', async () => {
      const paper = await upload();
      assert.equal(paper.paper.privateFile.data, undefined);
      assert.equal(paper.paper.privateFile.size, bytes.length);
      assert.equal(paper.paper.classLevel, COMBINED_SENIOR_CLASS);
      const raw = await access.system(() => PYQ.findById(paper.id).select('+privateFile.data').lean());
      assert.equal(String(raw.institution), A.id);
      const storedBytes = Buffer.isBuffer(raw.privateFile.data) ? raw.privateFile.data : Buffer.from(raw.privateFile.data.buffer || raw.privateFile.data);
      assert.deepEqual(storedBytes, bytes);
      for (const user of [senior, classEleven]) {
        const response = await request(user, `/content/pyqs/${paper.id}/file`);
        assert.equal(response.status, 200);
        assert.deepEqual(response.data, bytes);
        assert.match(response.headers.get('content-type'), /application\/pdf/);
        assert.equal(response.headers.get('cache-control'), 'private, no-store');
        assert.match(response.headers.get('content-disposition'), /attachment/);
      }
      assert.equal((await request(null, `/content/pyqs/${paper.id}/file`)).status, 401);
      for (const user of [foreign, junior]) assert.equal((await request(user, `/content/pyqs/${paper.id}/file`)).status, 404);
      assert.equal((await request(main, `/content/pyqs/${paper.id}/file`, { scope: B.id })).status, 404);
      const list = await request(senior, '/content/pyqs?exam=NEET');
      assert.equal(list.status, 200);
      assert.ok(list.data.data.some(row => row._id === paper.id));
      assert.ok(list.data.data.every(row => row.privateFile?.data === undefined));
      assert.ok(!(await request(null, '/content/pyqs?exam=NEET')).data.data.some(row => row._id === paper.id));
      await access.system(() => PYQ.updateOne({ _id: paper.id }, { $set: { section: 'A' } }));
      assert.equal((await request(wrongSection, `/content/pyqs/${paper.id}/file`)).status, 404);
      assert.equal((await request(main, `/admin/pyqs/${paper.id}/archive`, { method: 'PATCH', body: { archived: true }, scope: A.id })).status, 200);
      assert.equal((await request(senior, `/content/pyqs/${paper.id}/file`)).status, 404);
    });

    await t.test('an existing link paper accepts its original PDF once with a version guard and preserves it after scanning', async () => {
      const linked = await request(main, '/admin/pyqs', { method: 'POST', scope: A.id,
        body: metadata({ title: 'Existing synthetic link paper', pdfUrl: 'https://example.test/synthetic-paper.pdf' }) });
      assert.equal(linked.status, 201, JSON.stringify(linked.data));
      const paperId = String(linked.data.data._id);
      const stale = await request(main, `/admin/pyqs/${paperId}/file`, { method: 'POST', scope: A.id, body: fileBody({ version: 99 }) });
      assert.equal(stale.status, 409);
      const attached = await request(main, `/admin/pyqs/${paperId}/file`, { method: 'POST', scope: A.id, body: fileBody({ version: linked.data.data.__v || 0 }) });
      assert.equal(attached.status, 201, JSON.stringify(attached.data));
      assert.equal(attached.data.version, 1);
      assert.deepEqual((await request(senior, `/content/pyqs/${paperId}/file`)).data, bytes);
      const job = await scan(attached.data, [objective()]);
      const imported = await save(attached.data, job, { addToQuestionBank: false });
      assert.equal(imported.status, 201, JSON.stringify(imported.data));
      const version = imported.data.paper.__v;
      const replace = await request(main, `/admin/pyqs/${paperId}/file`, { method: 'POST', scope: A.id, body: fileBody({ version }) });
      assert.equal(replace.status, 409);
      assert.deepEqual((await request(senior, `/content/pyqs/${paperId}/file`)).data, bytes);
    });

    await t.test('scan reads retained original and publishes reviewed mixed-class copies with immutable source references', async () => {
      const paper = await upload();
      const job = await scan(paper, [objective(), objective('Biology', 'Class 12', { chapter: 'Biodiversity and Conservation' })]);
      assert.deepEqual(scanCalls.at(-1), { subject: '', exam: 'NEET', classLevel: '', startPage: 1, endPage: 1, size: bytes.length });
      const imported = await save(paper, job);
      assert.equal(imported.status, 201, JSON.stringify(imported.data));
      assert.equal(imported.data.imported, 2);
      assert.equal(imported.data.bankImported, 2);
      const stored = await access.system(() => PYQ.findById(paper.id).select('+questions +privateFile.data').lean());
      const copies = await access.system(() => Question.find({ 'sourceDocument.paperImport': paper.id }).sort({ subject: 1 }).lean());
      assert.equal(stored.questions.length, 2);
      assert.equal(stored.privateFile.size, bytes.length);
      assert.equal(copies.length, 2);
      for (const copy of copies) {
        assert.equal(String(copy.institution), A.id);
        assert.equal(copy.workflowStatus, 'published');
        assert.equal(copy.isActive, true);
        assert.equal(copy.exam, 'NEET');
        assert.equal(copy.sourceDocument.paperKind, 'pyq');
        assert.equal(String(copy.sourceDocument.paperImport), paper.id);
        assert.equal(copy.sourceDocument.year, 2025);
        assert.ok(stored.questions.some(question => String(question._id) === String(copy.sourceDocument.paperQuestion)));
      }
      assert.deepEqual(copies.map(copy => [copy.subject, copy.classLevel]), [['Biology', 'Class 12'], ['Physics', 'Class 11']]);
      const actualOnly = await access.storage.run({ institution: A.id }, () => paperBank.list({ pyqExam: 'NEET' }));
      assert.equal(actualOnly.questions.filter(question => String(question.sourceReference.paperId) === paper.id).length, 2);
      for (const version of [job.version, stored.__v]) {
        const retry = await save(paper, { ...job, version });
        assert.equal(retry.status, 409, JSON.stringify(retry.data));
      }
      assert.equal(await access.system(() => Question.countDocuments({ 'sourceDocument.paperImport': paper.id })), 2);
      assert.equal((await access.system(() => PYQ.findById(paper.id).select('+questions').lean())).questions.length, 2);
    });

    await t.test('sample question paper copies keep SQP provenance and never enter the actual-PYQ-only bank', async () => {
      const paper = await upload(metadata({ title: 'Synthetic CBSE sample question paper', paperKind: 'sample', paperScope: 'subject',
        examAuthority: 'CBSE', examName: 'CBSE', classLevel: 'Class 12', subjectId: physics.id, chapterId: chapter.id }));
      const job = await scan(paper, [objective('Physics', 'Class 12')]);
      assert.equal(scanCalls.at(-1).subject, 'Physics');
      assert.equal(scanCalls.at(-1).exam, 'Boards');
      assert.equal(scanCalls.at(-1).classLevel, 'Class 12');
      const saved = await save(paper, job);
      assert.equal(saved.status, 201, JSON.stringify(saved.data));
      const copy = await access.system(() => Question.findOne({ 'sourceDocument.paperImport': paper.id }).lean());
      assert.equal(copy.sourceDocument.paperKind, 'sample');
      assert.equal(copy.exam, 'Boards');
      const onlyPyq = await access.storage.run({ institution: A.id }, () => paperBank.list({}));
      assert.ok(onlyPyq.questions.every(question => String(question.sourceReference.paperId) !== paper.id));
      const read = await request(senior, `/content/pyqs/${paper.id}/file`);
      assert.equal(read.status, 200);
      assert.deepEqual(read.data, bytes);
    });

    await t.test('Question Bank failure rolls back paper append and successful earlier inserts; the same scan can be retried as drafts', async () => {
      const paper = await upload();
      const job = await scan(paper, [objective(), objective('Chemistry', 'Class 12', { correctAnswer: undefined, chapter: 'Solutions' })]);
      const before = await access.system(() => PYQ.findById(paper.id).select('+questions').lean());
      const failed = await save(paper, job);
      assert.equal(failed.status, 400, JSON.stringify(failed.data));
      const after = await access.system(() => PYQ.findById(paper.id).select('+questions').lean());
      assert.equal(after.__v, before.__v);
      assert.equal(after.questions?.length || 0, 0);
      assert.equal(after.importJobs?.length || 0, 0);
      assert.equal(await access.system(() => Question.countDocuments({ 'sourceDocument.paperImport': paper.id })), 0);
      const retry = await save(paper, job, { bankWorkflowStatus: 'draft' });
      assert.equal(retry.status, 201, JSON.stringify(retry.data));
      assert.equal(retry.data.bankImported, 1);
      assert.equal(retry.data.bankDuplicates, 1, 'The already-published Physics question must be reused.');
      const copies = await access.system(() => Question.find({ 'sourceDocument.paperImport': paper.id }).lean());
      assert.equal(copies.length, 1);
      assert.ok(copies.every(question => question.workflowStatus === 'draft' && !question.isActive));
      assert.ok(copies.some(question => question.correctAnswer === undefined));
      const canonical = await access.system(() => Question.findOne({ 'duplicateSources.paperImport': new mongoose.Types.ObjectId(paper.id) }).select('+duplicateSources').lean());
      assert.equal(canonical.subject, 'Physics');
      assert.equal(canonical.workflowStatus, 'published', 'Reusing a canonical question must preserve its review status.');
      assert.ok(canonical.duplicateSources.some(source => String(source.paperImport) === paper.id));
      assert.equal((await access.system(() => PYQ.findById(paper.id).select('+questions').lean())).questions.length, 2, 'Both paper-specific questions retain their provenance.');
    });

    await t.test('foreign tenants and scan owners cannot scan, download questions or attach another paper scan', async () => {
      const first = await upload();
      const second = await upload(metadata({ title: 'Other synthetic paper' }));
      const job = await scan(first, [objective()]);
      assert.equal((await request(main, `/admin/pyqs/${first.id}/scan`, { method: 'POST', body: {}, scope: B.id })).status, 404);
      assert.equal((await request(foreign, `/content/pyqs/${first.id}/questions`)).status, 404);
      assert.equal((await request(junior, `/content/pyqs/${first.id}/questions`)).status, 404);
      assert.equal((await save(first, job, {}, A.id, subA)).status, 404);
      assert.equal((await save(first, job, {}, B.id)).status, 404);
      assert.equal((await save(second, job)).status, 409);
      assert.equal(await access.system(() => Question.countDocuments({ 'sourceDocument.paperImport': { $in: [first.id, second.id] } })), 0);
      assert.equal((await access.system(() => PYQ.findById(first.id).select('+questions').lean())).questions?.length || 0, 0);
      const invalidHints = await request(main, `/admin/pyqs/${first.id}/scan`, { method: 'POST', body: { classLevel: 'Class 10' }, scope: A.id });
      assert.equal(invalidHints.status, 400);
    });

    await t.test('content-only delegated admins can retain and scan their paper but cannot publish Question Bank copies', async () => {
      const paper = await upload(metadata({ title: 'Content-only delegated upload' }), { as: contentOnly });
      const job = await scan(paper, [objective()], { as: contentOnly });
      const denied = await save(paper, job, {}, A.id, contentOnly);
      assert.equal(denied.status, 403, JSON.stringify(denied.data));
      assert.equal(await access.system(() => Question.countDocuments({ 'sourceDocument.paperImport': paper.id })), 0);
      assert.equal((await access.system(() => PYQ.findById(paper.id).select('+questions').lean())).questions?.length || 0, 0);
      const paperOnly = await save(paper, job, { addToQuestionBank: false }, A.id, contentOnly);
      assert.equal(paperOnly.status, 201, JSON.stringify(paperOnly.data));
      assert.equal(paperOnly.data.imported, 1);
      assert.equal(paperOnly.data.bankImported, 0);
      assert.equal(await access.system(() => Question.countDocuments({ 'sourceDocument.paperImport': paper.id })), 0);
    });

    await t.test('admin catalogue keeps mixed legacy and uploaded papers readable across pages and statuses', async () => {
      const base = { institution: A._id, uploadedBy: main._id, year: 2025, examName: 'Boards', classLevel: 'Class 12' };
      const date = day => new Date(Date.UTC(2099, 0, day));
      // Raw fixtures reproduce historical text labels that the current schema rejects on write.
      await PYQ.collection.insertMany([
        { ...base, createdAt: date(4), title: 'Foreign', institution: B._id },
        { ...base, createdAt: date(3), title: 'Legacy', subject: 'Physics', chapter: 'Current Electricity' },
        { ...base, createdAt: date(2), title: 'Archived', archivedAt: date(3), paperScope: 'full' },
        { ...base, createdAt: date(1), title: 'Uploaded', subject: physics._id, chapter: chapter._id,
          privateFile: { name: 'paper.pdf', size: bytes.length, data: bytes }, questions: [objective()], questionCount: 1 }
      ]);
      async function catalogue(status, page, actor = contentOnly) {
        const response = await request(actor, `/admin/pyqs?status=${status}&page=${page}&limit=2`, { scope: A.id });
        assert.equal(response.status, 200, JSON.stringify(response.data));
        assert.equal(response.data.pagination.page, page);
        return response.data;
      }
      const all = await catalogue('all', 1);
      assert.deepEqual(all.data.map(p => p.title), ['Legacy', 'Archived']);
      assert.equal(all.data[0].subject, null);
      assert.equal(all.data[0].chapter, null);
      const next = await catalogue('all', 2);
      const active = await catalogue('active', 1, main);
      assert.deepEqual(active.data.map(p => p.title), ['Legacy', 'Uploaded']);
      const uploaded = active.data[1];
      assert.equal(next.data[0]._id, uploaded._id);
      assert.equal(uploaded.subject.name, 'Physics');
      assert.equal(uploaded.chapter.title, 'Current Electricity');
      assert.deepEqual(uploaded.privateFile, { name: 'paper.pdf', size: bytes.length });
      assert.equal(uploaded.questionCount, 1);
      assert.equal(uploaded.questions, undefined);
      const archived = await catalogue('archived', 1);
      assert.equal(archived.data[0].title, 'Archived');
      assert.equal(all.pagination.total, active.pagination.total + archived.pagination.total);
      assert.equal((await request(senior, '/admin/pyqs')).status, 403);
    });
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    if (mongoose.connection.readyState) {
      assert.equal(mongoose.connection.name, dbName, 'Refuse cleanup outside the disposable PYQ test database.');
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    }
    if (previousSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = previousSecret;
  }
});
