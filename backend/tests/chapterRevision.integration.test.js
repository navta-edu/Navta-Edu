const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const access = require('../services/institutionAccess');
const User = require('../models/User');
const Institution = require('../models/Institution');
const Revision = require('../models/ChapterRevision');
const ai = require('../services/navtaAIQuestionService');

const uri = process.env.TEST_MONGODB_URI;
const dbName = 'navta_chapter_test_revision';
const key = { subject: 'Physics', classLevel: 'Class 11', exam: 'Boards', chapter: 'Units and Measurements' };
const draft = label => ({
  cards: [{ front: `What is the ${label} SI unit of length?`, back: 'The metre (m).' }],
  flowcharts: [{ title: `${label} measurement process`, steps: ['Select a suitable instrument.', 'Read and record its measurement.'] }],
});
const query = identity => '?' + new URLSearchParams(identity);

function assertDisposable() {
  const target = new URL(uri);
  assert.equal(target.protocol, 'mongodb:');
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname), 'Revision tests require an isolated loopback database.');
  assert.equal(target.username, '');
  assert.equal(target.password, '');
  assert.ok(decodeURIComponent(target.pathname).endsWith('_test'), 'The supplied local URI must name a disposable _test database.');
  assert.equal(dbName, 'navta_chapter_test_revision');
}

function syntheticPdf() {
  const stream = 'BT /F1 12 Tf 30 150 Td (Measurement notes: the SI unit of length is the metre.) Tj 0 -20 Td (Select an instrument, read its scale, and record the result.) Tj ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 420 220] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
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

test('chapter revision tenant ownership, publishing, version conflicts and asynchronous PDF drafts', {
  skip: !uri && 'Set TEST_MONGODB_URI to an isolated loopback _test MongoDB replica set.', timeout: 120000,
}, async t => {
  assertDisposable();
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'local-chapter-revision-regression-only-2026';
  let server;
  let Job;
  let aiResult = draft('AI fixture');
  let aiFailure;
  let analysisGate;
  let finishAnalysis;
  const aiCalls = [];
  try {
    await mongoose.connect(uri, { dbName, monitorCommands: true });
    assert.equal(mongoose.connection.name, dbName);
    await mongoose.connection.dropDatabase();
    const main = await access.system(() => User.create({
      name: 'Revision QA Main', email: 'main@revision-fixture.test', password: 'Local-fixture-password-123!',
      role: 'admin', adminTier: 'main', isProfileComplete: true,
    }));
    const [A, B] = await Institution.create([
      { name: 'Revision QA A', code: 'REVISION_QA_A', createdBy: main._id, featurePolicy: { student: ['revision'], faculty: ['revision'] } },
      { name: 'Revision QA B', code: 'REVISION_QA_B', createdBy: main._id, featurePolicy: { student: ['revision'], faculty: ['revision'] } },
    ]);
    const members = await access.system(() => User.create([
      { name: 'Delegated A', email: 'suba@revision-fixture.test', role: 'admin', permissions: ['content.manage'], assignedInstitutions: [A._id] },
      { name: 'Delegated B', email: 'subb@revision-fixture.test', role: 'admin', permissions: ['content.manage'], assignedInstitutions: [B._id] },
      { name: 'Reports only', email: 'reports@revision-fixture.test', role: 'admin', permissions: ['reports.view'], assignedInstitutions: [A._id] },
      { name: 'Student A', email: 'studenta@revision-fixture.test', role: 'student', institution: A._id, memberId: 'student-a' },
      { name: 'Student B', email: 'studentb@revision-fixture.test', role: 'student', institution: B._id, memberId: 'student-b' },
      { name: 'Global student', email: 'global@revision-fixture.test', role: 'student' },
      { name: 'Disabled revision', email: 'disabled@revision-fixture.test', role: 'student', institution: A._id, memberId: 'disabled', featureAccess: [] },
      { name: 'Faculty reader', email: 'faculty@revision-fixture.test', role: 'teacher', institution: A._id, memberId: 'faculty' },
    ].map(value => ({ password: 'Local-fixture-password-123!', isProfileComplete: true, ...value }))));
    const [subA, subB, reports, studentA, studentB, globalStudent, disabled, faculty] = members;
    Job = require('../models/ChapterRevisionImportJob');
    await Promise.all([User.init(), Revision.init(), Job.init()]);
    t.mock.method(ai, 'requestNavtaJson', async (...args) => {
      aiCalls.push(args);
      if (analysisGate) await analysisGate;
      if (aiFailure) throw aiFailure;
      return structuredClone(aiResult);
    });
    const app = express();
    app.use(express.json({ limit: '2mb' }));
    app.use((req, res, next) => access.storage.run({ institution: null }, next));
    app.use('/api/chapter-revision', require('../routes/chapterRevisionRoutes'));
    app.use((error, req, res, next) => res.status(error.statusCode || 500).json({ message: error.message }));
    server = http.createServer(app);
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const origin = `http://127.0.0.1:${server.address().port}/api/chapter-revision`;
    async function request(actor, path = '/', { method = 'GET', body, scope } = {}) {
      const headers = {};
      if (actor) headers.Authorization = 'Bearer ' + jwt.sign({ id: actor.id, v: actor.sessionVersion || 0 }, process.env.JWT_SECRET);
      if (scope) headers['X-Navta-Institution'] = String(scope);
      const multipart = body instanceof FormData;
      if (body && !multipart) headers['Content-Type'] = 'application/json';
      const response = await fetch(origin + path, {
        method, headers, body: multipart ? body : body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20000),
      });
      return { status: response.status, data: await response.json() };
    }
    const read = (actor, scope, admin = false) => request(actor, (admin ? '/admin' : '/') + query(key), { scope });
    const save = (actor, scope, value, revision = 0, published = false) => request(actor, '/', {
      method: 'PUT', scope, body: { ...key, ...value, revision, published },
    });
    async function completedJob(actor, id, scope) {
      let response;
      for (let attempt = 0; attempt < 200; attempt++) {
        response = await request(actor, '/import-jobs/' + id, { scope });
        assert.equal(response.status, 200, JSON.stringify(response.data));
        if (['completed', 'failed'].includes(response.data.status)) return response.data;
        await new Promise(resolve => setTimeout(resolve, 20));
      }
      assert.fail('The isolated revision draft job did not reach a terminal state.');
    }
    const uploadBody = (extra = {}, bytes = syntheticPdf(), filename = 'synthetic-revision.pdf') => {
      const form = new FormData();
      for (const [name, value] of Object.entries({ ...key, output: 'both', ...extra })) form.set(name, String(value));
      form.set('file', new Blob([bytes], { type: 'application/pdf' }), filename);
      return form;
    };

    await t.test('real authentication and content permissions guard reads and writes', async () => {
      assert.equal((await request(null, '/config')).status, 401);
      assert.equal((await request(disabled, '/config')).status, 403);
      assert.equal((await request(subA, '/config', { scope: A.id })).status, 200);
      assert.equal((await request(reports, '/config', { scope: A.id })).status, 403);
      for (const actor of [studentA, faculty]) {
        assert.equal((await read(actor, undefined, true)).status, 403);
        assert.equal((await save(actor, undefined, draft('not allowed'))).status, 403);
      }
      assert.equal((await save(subA, B.id, draft('foreign write'))).status, 403);
      assert.equal((await save(subA, undefined, draft('missing selection'))).status, 403);
    });

    await t.test('delegated admins manually save and publish cards-only and flowcharts-only with AI unavailable', async () => {
      const callsBefore = aiCalls.length;
      const previousFailure = aiFailure;
      aiFailure = Object.assign(new Error('AI is not configured; manual authoring must not call it.'), {
        code: 'NAVTA_AI_CONFIGURATION', statusCode: 503, retryable: false,
      });
      const examples = [
        { chapter: 'Motion in a Straight Line', content: { cards: [{ front: 'How is average speed defined?', back: 'Total distance divided by elapsed time.' }], flowcharts: [] } },
        { chapter: 'Motion in a Plane', content: { cards: [], flowcharts: [{ title: 'Resolve a vector', steps: ['Choose perpendicular coordinate axes.', 'Determine the component along each axis.'] }] } },
      ];
      try {
        for (const example of examples) {
          const identity = { ...key, chapter: example.chapter };
          const put = (content, revision, published) => request(subA, '/', {
            method: 'PUT', scope: A.id, body: { ...identity, ...content, revision, published },
          });
          const saved = await put(example.content, 0, false);
          assert.equal(saved.status, 200, JSON.stringify(saved.data));
          assert.equal(saved.data.resource.institution, A.id);
          assert.equal(saved.data.resource.revision, 1);
          assert.equal(saved.data.resource.published, false);
          assert.equal((await request(studentA, '/' + query(identity))).data.resource, null);
          const published = await put(example.content, saved.data.resource.revision, true);
          assert.equal(published.status, 200, JSON.stringify(published.data));
          assert.equal(published.data.resource.revision, 2);
          const correctStudent = await request(studentA, '/' + query(identity));
          assert.equal(correctStudent.status, 200);
          assert.equal(correctStudent.data.resource._id, saved.data.resource._id);
          assert.equal(correctStudent.data.resource.cards.length, example.content.cards.length);
          assert.equal(correctStudent.data.resource.flowcharts.length, example.content.flowcharts.length);
          assert.equal((await request(studentB, '/' + query(identity))).data.resource, null);
          assert.equal((await request(globalStudent, '/' + query(identity))).data.resource, null);
          const updated = structuredClone(example.content);
          if (updated.cards.length) updated.cards[0].back = 'Divide the total path length by the total elapsed time.';
          else updated.flowcharts[0].steps.push('Combine the perpendicular components to recover the vector.');
          assert.equal((await put(updated, saved.data.resource.revision, true)).status, 409);
          const freshUpdate = await put(updated, published.data.resource.revision, true);
          assert.equal(freshUpdate.status, 200, JSON.stringify(freshUpdate.data));
          assert.equal(freshUpdate.data.resource.revision, 3);
          const visibleUpdate = (await request(studentA, '/' + query(identity))).data.resource;
          if (updated.cards.length) assert.equal(visibleUpdate.cards[0].back, updated.cards[0].back);
          else assert.deepEqual(visibleUpdate.flowcharts[0].steps, updated.flowcharts[0].steps);
          assert.equal(aiCalls.length, callsBefore, 'Manual saving, publishing, and updating must never request AI.');
        }
      } finally {
        aiFailure = previousFailure;
      }
      assert.equal(aiCalls.length, callsBefore);
    });

    let shared;
    await t.test('shared draft remains private until published', async () => {
      const created = await save(main, undefined, draft('Global'));
      assert.equal(created.status, 200, JSON.stringify(created.data));
      shared = created.data.resource;
      assert.equal(shared.institution, null);
      assert.equal(shared.revision, 1);
      assert.equal((await read(globalStudent)).data.resource, null);
      const published = await save(main, undefined, draft('Global'), shared.revision, true);
      assert.equal(published.status, 200, JSON.stringify(published.data));
      shared = published.data.resource;
      const studentRead = await read(globalStudent);
      assert.equal(studentRead.status, 200);
      assert.equal(studentRead.data.resource._id, shared._id);
      assert.equal(studentRead.data.resource.updatedBy, undefined);
    });

    let ownA;
    let ownB;
    await t.test('institution editing never loads a shared fallback or changes another tenant', async () => {
      assert.equal((await read(subA, A.id, true)).data.resource, null, 'An administrator needs its exact editable scope, not a global fallback.');
      const createdA = await save(subA, A.id, draft('Institute A'));
      assert.equal(createdA.status, 200, JSON.stringify(createdA.data));
      ownA = createdA.data.resource;
      assert.equal(ownA.institution, A.id);
      assert.equal((await read(studentA)).data.resource._id, shared._id, 'An unpublished private draft must not hide published global revision.');
      assert.equal((await read(studentB)).data.resource._id, shared._id);
      const publishedA = await save(subA, A.id, draft('Institute A'), ownA.revision, true);
      assert.equal(publishedA.status, 200, JSON.stringify(publishedA.data));
      ownA = publishedA.data.resource;
      const createdB = await save(subB, B.id, draft('Institute B'), 0, true);
      assert.equal(createdB.status, 200, JSON.stringify(createdB.data));
      ownB = createdB.data.resource;
      assert.equal((await read(studentA)).data.resource._id, ownA._id);
      assert.equal((await read(studentB)).data.resource._id, ownB._id);
      assert.equal((await read(globalStudent)).data.resource._id, shared._id);
      assert.equal((await read(main, undefined, true)).data.resource._id, shared._id);
      const updatedGlobal = await save(main, undefined, draft('Global revised'), shared.revision, true);
      assert.equal(updatedGlobal.status, 200, JSON.stringify(updatedGlobal.data));
      shared = updatedGlobal.data.resource;
      assert.equal((await read(studentA)).data.resource.cards[0].front, draft('Institute A').cards[0].front);
      assert.equal((await read(studentB)).data.resource.cards[0].front, draft('Institute B').cards[0].front);
      assert.equal((await read(studentA)).data.resource.updatedBy, undefined);
    });

    await t.test('optimistic revision rejects duplicate creation and racing stale saves', async () => {
      assert.equal((await save(main, undefined, draft('duplicate'), 0, true)).status, 409);
      const revision = ownA.revision;
      const results = await Promise.all([
        save(subA, A.id, draft('First concurrent update'), revision, true),
        save(subA, A.id, draft('Second concurrent update'), revision, true),
      ]);
      assert.deepEqual(results.map(result => result.status).sort(), [200, 409]);
      ownA = results.find(result => result.status === 200).data.resource;
      assert.equal(ownA.revision, revision + 1);
      assert.equal((await save(subA, A.id, draft('stale'), revision, true)).status, 409);
      const unpublished = await save(subA, A.id, draft('Private draft'), ownA.revision, false);
      assert.equal(unpublished.status, 200);
      ownA = unpublished.data.resource;
      assert.equal((await read(studentA)).data.resource._id, shared._id);
      assert.equal((await read(studentB)).data.resource._id, ownB._id);
    });

    await t.test('invalid cards, flowcharts, identities and empty published resources never write', async () => {
      const before = await access.system(() => Revision.findById(shared._id).lean());
      for (const value of [
        { cards: [{ front: ' ', back: 'Answer' }], flowcharts: [] },
        { cards: [], flowcharts: [{ title: 'Missing steps', steps: ['Only one'] }] },
        { cards: [], flowcharts: [] },
        { cards: [{ front: 'Q'.repeat(2001), back: 'Answer' }], flowcharts: [] },
      ]) assert.equal((await save(main, undefined, value, shared.revision, true)).status, 400);
      assert.equal((await request(main, '/', { method: 'PUT', body: { ...key, subject: { $ne: null }, ...draft('bad identity'), revision: shared.revision, published: true } })).status, 400);
      const after = await access.system(() => Revision.findById(shared._id).lean());
      assert.equal(after.revision, before.revision);
      assert.deepEqual(after.cards, before.cards);
    });

    await t.test('PDF upload validates bytes and access before making paid analysis calls', async () => {
      const callsBefore = aiCalls.length;
      for (const actor of [null, studentA, faculty, reports]) {
        const response = await request(actor, '/import-pdf', { method: 'POST', scope: actor === reports ? A.id : undefined, body: uploadBody() });
        assert.equal(response.status, actor ? 403 : 401);
      }
      for (const body of [
        uploadBody({}, Buffer.from('MZ this is not a PDF')),
        uploadBody({}, syntheticPdf(), 'wrong.txt'),
        uploadBody({ startPage: '4', endPage: '2' }),
      ]) assert.equal((await request(main, '/import-pdf', { method: 'POST', body })).status, 400);
      assert.equal(aiCalls.length, callsBefore);
    });

    let pdfJobId;
    await t.test('PDF becomes an owner-scoped draft and never publishes without explicit save', async () => {
      const before = await access.system(() => Revision.countDocuments({}));
      const started = await request(subA, '/import-pdf', { method: 'POST', scope: A.id, body: uploadBody() });
      assert.equal(started.status, 202, JSON.stringify(started.data));
      pdfJobId = started.data.jobId;
      assert.match(pdfJobId, /^[a-f0-9]{24}$/);
      const completed = await completedJob(subA, pdfJobId, A.id);
      assert.equal(completed.status, 'completed', JSON.stringify(completed.error));
      assert.deepEqual(completed.draft, aiResult);
      assert.equal(completed.documentInfo.totalPages, 1);
      assert.equal(completed.documentInfo.scannedPages, 1);
      assert.equal(await access.system(() => Revision.countDocuments({})), before);
      assert.equal((await read(studentA)).data.resource._id, shared._id);
      const raw = await access.system(() => Job.findById(pdfJobId).lean());
      assert.equal(String(raw.createdBy), subA.id);
      assert.equal(String(raw.institution), A.id);
      assert.equal(raw.file?.buffer, undefined);
      for (const [actor, scope] of [[main, A.id], [subB, B.id], [subA, B.id]]) {
        assert.ok([403, 404].includes((await request(actor, '/import-jobs/' + pdfJobId, { scope })).status));
      }
      assert.equal((await request(studentA, '/import-jobs/' + pdfJobId)).status, 403);
    });

    await t.test('active jobs deduplicate repeated starts and preserve the eventual review result', async () => {
      analysisGate = new Promise(resolve => { finishAnalysis = resolve; });
      const started = await request(main, '/generate', { method: 'POST', body: { ...key, output: 'both', source: 'Synthetic local source notes.' } });
      assert.equal(started.status, 202, JSON.stringify(started.data));
      const active = await request(main, '/import-jobs/' + started.data.jobId);
      assert.equal(active.status, 200);
      assert.ok(['queued', 'processing'].includes(active.data.status));
      const duplicate = await request(main, '/generate', { method: 'POST', body: { ...key, output: 'both', source: 'Synthetic local source notes.' } });
      assert.ok([202, 409, 429].includes(duplicate.status), JSON.stringify(duplicate.data));
      if (duplicate.status === 202) assert.equal(duplicate.data.jobId, started.data.jobId);
      finishAnalysis(); analysisGate = null;
      assert.equal((await completedJob(main, started.data.jobId)).status, 'completed');
    });

    await t.test('temporary provider failure retains a safe actionable job error', async () => {
      aiFailure = Object.assign(new Error('The AI scanning limit was reached.'), { code: 'NAVTA_AI_RATE_LIMIT', statusCode: 429, retryable: true, retryAfter: 11 });
      const started = await request(main, '/generate', { method: 'POST', body: { ...key, output: 'cards', source: 'Synthetic local source notes.' } });
      assert.equal(started.status, 202, JSON.stringify(started.data));
      const failed = await completedJob(main, started.data.jobId);
      assert.equal(failed.status, 'failed');
      assert.equal(failed.error.code, 'NAVTA_AI_RATE_LIMIT');
      assert.equal(failed.error.statusCode, 429);
      assert.equal(failed.error.retryable, true);
      assert.equal(failed.error.retryAfter, 11);
      assert.ok(!failed.draft, 'A failed generation must not expose a successful revision draft.');
      aiFailure = undefined;
    });

    await t.test('a late worker cannot overwrite an interrupted job or block the next draft', async () => {
      const callsBefore = aiCalls.length;
      analysisGate = new Promise(resolve => { finishAnalysis = resolve; });
      const started = await request(main, '/generate', { method: 'POST', body: { ...key, source: 'Synthetic delayed source notes.' } });
      assert.equal(started.status, 202, JSON.stringify(started.data));
      const id = started.data.jobId;
      for (let attempt = 0; attempt < 200 && aiCalls.length === callsBefore; attempt++) {
        await new Promise(resolve => setTimeout(resolve, 20));
      }
      assert.equal(aiCalls.length, callsBefore + 1, 'The controlled worker must enter analysis before being interrupted.');
      await access.system(() => Job.updateOne({ _id: id }, { $set: { heartbeatAt: new Date(Date.now() - 10 * 60 * 1000) } }));
      const interrupted = await request(main, '/import-jobs/' + id);
      assert.equal(interrupted.data.status, 'failed');
      assert.equal(interrupted.data.error.code, 'NAVTA_IMPORT_INTERRUPTED');

      // Observe the actual MongoDB completion attempt without replacing its query.
      const client = mongoose.connection.getClient();
      let completionRequest;
      let resolveCompletion;
      const completedWrite = new Promise(resolve => { resolveCompletion = resolve; });
      const onStarted = event => {
        if (event.commandName === 'findAndModify' && event.command.findAndModify === Job.collection.name &&
            event.command.update?.$set?.status === 'completed' && JSON.stringify(event.command.query).includes(id)) {
          completionRequest = event.requestId;
        }
      };
      const onSucceeded = event => {
        if (completionRequest !== undefined && event.requestId === completionRequest) resolveCompletion();
      };
      client.on('commandStarted', onStarted);
      client.on('commandSucceeded', onSucceeded);
      let timeout;
      try {
        finishAnalysis(); analysisGate = null;
        await Promise.race([completedWrite, new Promise((resolve, reject) => {
          timeout = setTimeout(() => reject(new Error('The controlled late worker did not attempt its completion write.')), 5000);
        })]);
      } finally {
        clearTimeout(timeout);
        client.off('commandStarted', onStarted);
        client.off('commandSucceeded', onSucceeded);
      }
      const afterLateCompletion = await request(main, '/import-jobs/' + id);
      assert.equal(afterLateCompletion.data.status, 'failed');
      assert.equal(afterLateCompletion.data.error.code, 'NAVTA_IMPORT_INTERRUPTED');
      assert.equal(afterLateCompletion.data.draft, undefined);
      const next = await request(main, '/generate', { method: 'POST', body: { ...key, source: 'A fresh local draft after the interruption.' } });
      assert.equal(next.status, 202, JSON.stringify(next.data));
      assert.notEqual(next.data.jobId, id);
      assert.equal((await completedJob(main, next.data.jobId)).status, 'completed');
    });

    await t.test('stale processing jobs become retryable interruptions without changing completed or live jobs', async () => {
      const staleAt = new Date(Date.now() - 10 * 60 * 1000);
      const stale = await access.system(() => Job.create({
        createdBy: main._id, institution: null, key, kind: 'generate', output: 'cards',
        status: 'processing', active: true, heartbeatAt: staleAt,
      }));
      const interrupted = await request(main, '/import-jobs/' + stale.id);
      assert.equal(interrupted.status, 200, JSON.stringify(interrupted.data));
      assert.equal(interrupted.data.status, 'failed');
      assert.equal(interrupted.data.error.code, 'NAVTA_IMPORT_INTERRUPTED');
      assert.equal(interrupted.data.error.retryable, true);
      assert.equal((await access.system(() => Job.findById(stale._id).lean())).active, false);
      await access.system(() => Job.updateOne({ _id: pdfJobId }, { $set: { heartbeatAt: staleAt } }));
      assert.equal((await request(subA, '/import-jobs/' + pdfJobId, { scope: A.id })).data.status, 'completed');
      const live = await access.system(() => Job.create({
        createdBy: main._id, institution: null, key, kind: 'generate', output: 'cards',
        status: 'processing', active: true, heartbeatAt: new Date(),
      }));
      const stillWorking = await request(main, '/import-jobs/' + live.id);
      assert.equal(stillWorking.status, 200);
      assert.equal(stillWorking.data.status, 'processing');
      assert.equal((await access.system(() => Job.findById(live._id).lean())).active, true);
    });
  } finally {
    finishAnalysis?.();
    if (server) await new Promise(resolve => server.close(resolve));
    if (mongoose.connection.readyState) {
      assert.equal(mongoose.connection.name, dbName);
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    }
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});
