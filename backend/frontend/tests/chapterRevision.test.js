import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';

let server, helpers, api, RevisionPreview, RevisionDraftEditor;
before(async () => {
  server = await createServer({ root: path.resolve(import.meta.dirname, '..'), configFile: false, plugins: [react()], server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  helpers = await server.ssrLoadModule('/src/utils/chapterRevision.js');
  ({ revisionApi: api } = await server.ssrLoadModule('/src/utils/chapterRevisionApi.js'));
  ({ RevisionPreview, RevisionDraftEditor } = await server.ssrLoadModule('/src/components/ChapterRevision.jsx'));
});
after(async () => { await server?.close(); });

const sample = {
  cards: [{ front: 'Find $K_p$ for $\\text{NOBr}$.', back: '$K_p = 0.30\\text{ atm}$' }],
  flowcharts: [{ title: 'Calculate $K_p$', steps: ['Find $p_{\\text{NOBr}}$.', 'Apply $K_p$.'] }],
};
function visible(markup) {
  return markup.replace(/<textarea\b[^>]*\bhidden=""[^>]*>[\s\S]*?<\/textarea>/g, '')
    .replace(/<input\b[^>]*\bhidden=""[^>]*>/g, '').replace(/<annotation\b[^>]*>[\s\S]*?<\/annotation>/g, '').replace(/<[^>]+>/g, '');
}
test('delegated content admins can edit revision without learner feature flags', () => {
  assert.equal(helpers.canEditRevision({ role: 'admin', permissions: ['content.manage'] }), true);
  assert.equal(helpers.canReadRevision({ role: 'admin', permissions: ['content.manage'], institution: 'school', features: [] }), true);
  for (const user of [null, { role: 'admin', permissions: [] }, { role: 'student', permissions: ['content.manage'] }, { role: 'teacher', permissions: ['content.manage'] }]) assert.equal(helpers.canEditRevision(user), false);
  assert.equal(helpers.canReadRevision(null), false);
  assert.equal(helpers.canReadRevision({ role: 'student', institution: 'school', features: ['revision'] }), true);
  assert.equal(helpers.canReadRevision({ role: 'student', institution: 'school', features: [] }), false);
});
test('entrance chapter choices include both classes and retain their resource identity', () => {
  const config = { chapters: { Physics: { 'Class 11': ['Shared chapter', 'Mechanics'], 'Class 12': ['Shared chapter', 'Current Electricity'] } } };
  const entrance = helpers.revisionChapterOptions(config, { subject: 'Physics', classLevel: 'Class 12', exam: 'NEET' }, true);
  assert.deepEqual(entrance.map(item => [item.classLevel, item.chapter]), [['Class 11', 'Shared chapter'], ['Class 11', 'Mechanics'], ['Class 12', 'Shared chapter'], ['Class 12', 'Current Electricity']]);
  assert.deepEqual(helpers.revisionChapterOptions(config, { subject: 'Physics', classLevel: 'Class 12', exam: 'Boards' }, true).map(item => item.classLevel), ['Class 12', 'Class 12']);
  assert.notEqual(helpers.revisionKey(entrance[0]), helpers.revisionKey(entrance[2]));
  assert.notEqual(helpers.revisionKey(entrance[0], 'institution-a'), helpers.revisionKey(entrance[0], 'institution-b'));
});
test('PDF output selection preserves the other revision type and exact formula source', () => {
  const incoming = { cards: [{ front: 'New', back: 'Answer' }], flowcharts: [{ title: 'New flow', steps: ['First', 'Second'] }] };
  assert.deepEqual(helpers.applyRevisionDraft(sample, incoming, 'cards'), { cards: incoming.cards, flowcharts: sample.flowcharts });
  assert.deepEqual(helpers.applyRevisionDraft(sample, incoming, 'flowcharts'), { cards: sample.cards, flowcharts: incoming.flowcharts });
  assert.deepEqual(helpers.applyRevisionDraft(sample, incoming), incoming);
  assert.equal(sample.cards[0].front, 'Find $K_p$ for $\\text{NOBr}$.');
  assert.equal(helpers.revisionFingerprint({ ...sample, cards: sample.cards.map(card => ({ ...card, _key: 'client-only' })) }), helpers.revisionFingerprint(sample));
});
test('save validation identifies incomplete cards, flow steps and publishing empty material', () => {
  assert.equal(helpers.revisionValidation(sample, true), '');
  assert.match(helpers.revisionValidation({ cards: [{ front: 'Question', back: ' ' }], flowcharts: [] }), /card 1/);
  assert.match(helpers.revisionValidation({ cards: [], flowcharts: [{ title: 'Title', steps: ['One'] }] }), /2–30/);
  assert.match(helpers.revisionValidation({ cards: [], flowcharts: [{ title: 'Title', steps: ['One', ' '] }] }), /each step/);
  assert.match(helpers.revisionValidation({ cards: [], flowcharts: [] }, true), /before publishing/);
  assert.equal(helpers.revisionValidation({ cards: [], flowcharts: [] }), '');
});
test('step movement is immutable and card navigation clamps after removing items', () => {
  const steps = ['First', 'Second', 'Third'];
  assert.deepEqual(helpers.moveRevisionItem(steps, 2, 0), ['Third', 'First', 'Second']);
  assert.deepEqual(steps, ['First', 'Second', 'Third']);
  assert.equal(helpers.moveRevisionItem(steps, 0, -1), steps);
  assert.equal(helpers.revisionCardIndex(4, 2), 1);
  assert.equal(helpers.revisionCardIndex(-1, 2), 0);
  assert.equal(helpers.revisionCardIndex(4, 0), 0);
});
test('PDF validation rejects oversized or disguised uploads and invalid ranges', () => {
  assert.equal(helpers.revisionPdfError({ name: 'chapter.pdf', type: 'application/pdf', size: 10 * 1024 * 1024 }), '');
  assert.match(helpers.revisionPdfError({ name: 'chapter.pdf', type: 'application/pdf', size: 10 * 1024 * 1024 + 1 }), /10 MB/);
  assert.match(helpers.revisionPdfError({ name: 'chapter.pdf', type: 'image/png', size: 20 }), /PDF file/);
  assert.match(helpers.revisionRangeError({ startPage: '2', endPage: '1' }), /after the first/);
  assert.match(helpers.revisionRangeError({ startPage: '1.2', endPage: '' }), /whole numbers/);
  assert.equal(helpers.revisionRangeError({ startPage: '', endPage: '' }), '');
});
test('session recovery retains unfinished source and exact formulas without client editor IDs', () => {
  const now = Date.now();
  const raw = helpers.serializeRevisionRecovery({
    savedAt: now, revision: 7, draft: { ...sample, cards: sample.cards.map(card => ({ ...card, _key: 'temporary-key' })) },
    source: 'Reference notes', range: { startPage: '2', endPage: '5' }, mode: 'pdf', output: 'cards', sourceDirty: true, fileName: 'chapter.pdf',
  });
  const recovered = helpers.parseRevisionRecovery(raw, now);
  assert.deepEqual(recovered.draft, sample);
  assert.equal(recovered.revision, 7, 'the saved revision is retained so a newer remote version can be identified before explicit restore');
  assert.equal(recovered.source, 'Reference notes');
  assert.equal(recovered.fileName, 'chapter.pdf');
  assert.deepEqual(recovered.range, { startPage: '2', endPage: '5' });
  assert.doesNotMatch(raw, /temporary-key/);
  assert.notEqual(helpers.revisionKey({ chapter: 'Shared' }, 'school-a:owner-a'), helpers.revisionKey({ chapter: 'Shared' }, 'school-a:owner-b'));
});
test('session recovery rejects expired, oversized and malformed browser copies', () => {
  const now = Date.now();
  assert.equal(helpers.parseRevisionRecovery('not-json', now), null);
  assert.equal(helpers.parseRevisionRecovery('x'.repeat(1800001), now), null);
  assert.equal(helpers.parseRevisionRecovery(helpers.serializeRevisionRecovery({ draft: sample, savedAt: now - 25 * 60 * 60 * 1000 }), now), null);
  const malformed = JSON.parse(helpers.serializeRevisionRecovery({ draft: sample, savedAt: now }));
  malformed.draft.cards[0].front = { unsafe: 'not text' };
  assert.equal(helpers.parseRevisionRecovery(JSON.stringify(malformed), now), null);
});
test('student preview renders formulas and exposes accessible card navigation and flow steps', () => {
  const markup = renderToStaticMarkup(React.createElement(RevisionPreview, sample));
  assert.match(markup, /aria-label="Reveal answer" aria-pressed="false"/);
  assert.match(markup, />Previous card<\/button>/);
  assert.match(markup, /disabled=""[^>]*>Previous card/);
  assert.match(markup, /Step 1/);
  assert.match(markup, /class="katex"/);
  assert.doesNotMatch(visible(markup), /\\text|\\frac|\$/);
});
test('revision editor formats each field by default and provides explicit step controls', () => {
  const markup = renderToStaticMarkup(React.createElement(RevisionDraftEditor, { draft: sample, onChange() {} }));
  assert.equal((markup.match(/aria-label="Formatted text"/g) || []).length, 5);
  assert.match(markup, /Move step 2 up in flowchart 1/);
  assert.match(markup, /Remove step 1 from flowchart 1/);
  assert.doesNotMatch(visible(markup), /\\text|\\frac|\$/);
});
test('revision API sends FormData without a JSON content type and retains active job recovery', async () => {
  const originalFetch = globalThis.fetch;
  const descriptors = ['localStorage', 'sessionStorage'].map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]);
  const calls = [];
  try {
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: key => key === 'token' ? 'local-test-token' : '' } });
    Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: { getItem: () => '' } });
    globalThis.fetch = async (url, options) => { calls.push({ url, options }); return { ok: true, json: async () => ({ jobId: 'local-job' }) }; };
    const form = new FormData(); form.append('file', new Blob(['%PDF-1.4']), 'chapter.pdf');
    await api('/import-pdf', { method: 'POST', body: form });
    assert.equal(calls[0].options.headers['Content-Type'], undefined);
    assert.equal(calls[0].options.body, form);
    await api('/generate', { method: 'POST', body: JSON.stringify({ source: 'Notes' }) });
    assert.equal(calls[1].options.headers['Content-Type'], 'application/json');
    globalThis.fetch = async () => ({ ok: false, status: 429, json: async () => ({ jobId: 'existing-job', key: { chapter: 'Saved chapter' }, error: { code: 'NAVTA_REVISION_ACTIVE', message: 'Import already running.' } }) });
    await assert.rejects(api('/generate', { method: 'POST', body: '{}' }), failure => failure.jobId === 'existing-job' && failure.status === 429 && failure.key.chapter === 'Saved chapter');
  } finally {
    globalThis.fetch = originalFetch;
    for (const [name, descriptor] of descriptors) { if (descriptor) Object.defineProperty(globalThis, name, descriptor); else delete globalThis[name]; }
  }
});
