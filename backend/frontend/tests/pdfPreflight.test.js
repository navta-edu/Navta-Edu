import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';
import { PDFDocument, StandardFonts, rgb, degrees } from 'pdf-lib';
import {
  analyzePdf, bindPdfReport, canProceed, createSplitZip, getPdfCriteria, normalizePdfRange,
  normalizePdfSubject, PDF_DEVICE_LIMITS, splitPdf, targetForId,
} from '../src/utils/pdfPreflight.js';
import { buildPdfDestinationUrl, createPdfHandoffRepository, PDF_HANDOFF_TTL_MS, safePdfReturnTo } from '../src/utils/pdfPreflightHandoff.js';

async function pdfFile(count = 8, name = 'chapter.pdf') {
  const document = await PDFDocument.create();
  const font = await document.embedFont(StandardFonts.Helvetica);
  for (let number = 1; number <= count; number++) {
    const page = document.addPage([420, 300]);
    page.drawText('Source page ' + number + ': Explain the measurement and state its unit.', { x: 20, y: 255, size: 11, font });
    page.drawLine({ start: { x: 35, y: 50 }, end: { x: 145, y: 130 }, color: rgb(0, 0.25, 0.6), thickness: 3 });
    page.drawText('A labelled source diagram ' + number, { x: 30, y: 28, size: 10, font });
    if (number === 3) page.setRotation(degrees(90));
  }
  return new File([await document.save()], name, { type: 'application/pdf', lastModified: 1000 });
}
let source, report;
test.before(async () => { source = await pdfFile(); report = await analyzePdf(source, { target: 'question-studio', subject: 'Maths', startPage: 2, endPage: 7 }); });

test('destination policies retain actual caps and do not treat Tocho or manual tools as ordinary AI batches', () => {
  assert.equal(targetForId('question-studio').maxBytes, 30 * 1024 * 1024);
  assert.equal(targetForId('revision').maxPages, 12);
  assert.equal(targetForId('pyq').maxBytes, 10 * 1024 * 1024);
  assert.equal(targetForId('tocho').maxBytes, 250 * 1024 * 1024);
  assert.equal(getPdfCriteria('tocho', 'Physics').managedBatch, true);
  assert.equal(getPdfCriteria('cropper', 'Science').ai, false);
  assert.equal(getPdfCriteria('study-notes', 'SST').ai, false);
  assert.equal(getPdfCriteria('question-studio', 'Chemistry').recommendedPages, 3);
  assert.equal(normalizePdfSubject('SST'), 'Social Science');
  assert.equal(normalizePdfSubject('Mathematics'), 'Maths');
});

test('page ranges reject invalid inputs and clamp only the last page to actual PDF length', () => {
  assert.deepEqual(normalizePdfRange('', '', 8), { startPage: 1, endPage: 8 });
  assert.deepEqual(normalizePdfRange('2', '99', 8), { startPage: 2, endPage: 8 });
  for (const [start, end] of [['0', '2'], ['2.5', '3'], ['9', '10'], ['3', '2']]) assert.throws(() => normalizePdfRange(start, end, 8));
});

test('real PDF analysis reports sampled coverage and binds target, subject, range and immutable file bytes', async () => {
  assert.equal(report.checkCompleted, true, report.summary);
  assert.equal(report.pageCount, 8);
  assert.equal(report.sampledPages, 3);
  assert.equal(report.allSelectedPagesSampled, false);
  assert.ok(report.samples.every(sample => sample.textLayer));
  assert.ok(report.samples.every(sample => sample.characters > 20));
  assert.equal(report.status, 'review', 'long-but-allowed ranges are review, not a false upload blocker');
  assert.equal(report.splitRequired, false);
  assert.equal(report.splitRecommended, true);
  assert.equal(canProceed(report, source, { acknowledgeReview: true }), true);
  assert.equal(canProceed(report, source), false, 'warnings need explicit review acknowledgment');
  assert.equal(canProceed(report, source, { target: 'revision', acknowledgeReview: true }), false);
  assert.equal(canProceed(report, source, { subject: 'Biology', acknowledgeReview: true }), false);
  assert.equal(canProceed(report, source, { startPage: 1, endPage: 3, acknowledgeReview: true }), false);
  assert.equal(canProceed({ ...report, checkedAt: Date.now() - 2 * 3600000 }, source, { acknowledgeReview: true }), false);
  const identicalClone = new File([await source.arrayBuffer()], source.name, { type: source.type, lastModified: source.lastModified });
  assert.equal(canProceed(report, identicalClone, { acknowledgeReview: true }), false);
  assert.equal(await bindPdfReport(identicalClone, report), true);
  assert.equal(canProceed(report, identicalClone, { acknowledgeReview: true }), true);
  const changedBytes = new Uint8Array(await source.arrayBuffer()); changedBytes[25] ^= 1;
  const differentFile = new File([changedBytes], source.name, { type: source.type, lastModified: source.lastModified });
  assert.equal(await bindPdfReport(differentFile, report), false);
  assert.equal(canProceed(report, differentFile, { acknowledgeReview: true }), false);
});

test('corrupt, disguised, empty and device-heavy inputs cannot pass or silently claim OCR readiness', async () => {
  const values = [new File([], 'empty.pdf', { type: 'application/pdf' }), new File(['not a pdf'], 'fake.pdf', { type: 'application/pdf' }),
    new File(['%PDF-1.7\nbroken objects'], 'broken.pdf', { type: 'application/pdf' }), new File(['%PDF-1.4'], 'photo.png', { type: 'image/png' })];
  for (const value of values) {
    const result = await analyzePdf(value);
    assert.equal(result.status, 'blocked'); assert.equal(canProceed(result, value, { acknowledgeReview: true }), false);
  }
  const heavy = { name: 'large-book.pdf', type: 'application/pdf', size: PDF_DEVICE_LIMITS.maxBytes + 1, lastModified: 0 };
  const result = await analyzePdf(heavy, { target: 'tocho' });
  assert.equal(result.status, 'blocked'); assert.match(result.summary, /128 MB local preparation budget/);
});

test('an actually encrypted PDF is blocked with an unlocked-copy instruction', async () => {
  // Synthetic one-page pypdf fixture, encrypted using the password test-password.
  const encrypted = 'JVBERi0xLjMKJeLjz9MKMSAwIG9iago8PAovUHJvZHVjZXIgPDU3Y2IxNDc3NTI+Cj4+CmVuZG9iagoyIDAgb2JqCjw8Ci9UeXBlIC9QYWdlcwovQ291bnQgMQovS2lkcyBbIDQgMCBSIF0KPj4KZW5kb2JqCjMgMCBvYmoKPDwKL1R5cGUgL0NhdGFsb2cKL1BhZ2VzIDIgMCBSCj4+CmVuZG9iago0IDAgb2JqCjw8Ci9UeXBlIC9QYWdlCi9SZXNvdXJjZXMgPDwKPj4KL01lZGlhQm94IFsgMC4wIDAuMCA0MjAgMzAwIF0KL1BhcmVudCAyIDAgUgo+PgplbmRvYmoKNSAwIG9iago8PAovViAyCi9SIDMKL0xlbmd0aCAxMjgKL1AgNDI5NDk2NzI5MgovRmlsdGVyIC9TdGFuZGFyZAovTyA8YTgxN2MwMzIxY2ViOTJjMDQ3MDkyMDc2MTA0NjJkZjViZWIwMzJjYzBhYTQ4YTY3MGY5YWVmNTM3NTk2MzdkNj4KL1UgPDE3ODYxY2QyNjM3YTI5ZGE1YmNmN2UxNGE1ZGZhZmI2MjhiZjRlNWU0ZTc1OGE0MTY0MDA0ZTU2ZmZmYTAxMDg+Cj4+CmVuZG9iagp4cmVmCjAgNgowMDAwMDAwMDAwIDY1NTM1IGYgCjAwMDAwMDAwMTUgMDAwMDAgbiAKMDAwMDAwMDA1OSAwMDAwMCBuIAowMDAwMDAwMTE4IDAwMDAwIG4gCjAwMDAwMDAxNjcgMDAwMDAgbiAKMDAwMDAwMDI2MSAwMDAwMCBuIAp0cmFpbGVyCjw8Ci9TaXplIDYKL1Jvb3QgMyAwIFIKL0luZm8gMSAwIFIKL0lEIFsgPDY1NjU2MjY0NjEzMjM1NjEzNDM0MzgzNjM1MzIzMDMwMzAzMDYyNjYzNjY2MzMzNDM1NjEzNTM2MzMzMzY1NjI+IDw2NTY1NjI2NDYxMzIzNTYxMzQzNDM4MzYzNTMyMzAzMDMwMzA2MjY2MzY2NjMzMzQzNTYxMzUzNjMzMzM2NTYyPiBdCi9FbmNyeXB0IDUgMCBSCj4+CnN0YXJ0eHJlZgo0NzYKJSVFT0YK';
  const file = new File([Buffer.from(encrypted, 'base64')], 'locked.pdf', { type: 'application/pdf' });
  const result = await analyzePdf(file);
  assert.equal(result.status, 'blocked'); assert.equal(result.checkCompleted, false);
  assert.match(result.summary, /password protected.*unlocked copy/i);
});

test('hard destination page caps require preparation while managed Tocho books remain optional', async () => {
  const long = await pdfFile(13);
  const revision = await analyzePdf(long, { target: 'revision', subject: 'Biology' });
  assert.equal(revision.status, 'split'); assert.equal(revision.splitRequired, true);
  assert.ok(revision.warnings.some(warning => warning.code === 'PAGE_LIMIT'));
  const range = await analyzePdf(long, { target: 'revision', subject: 'Biology', startPage: 2, endPage: 5 });
  assert.equal(range.splitRequired, false); assert.equal(canProceed(range, long, { acknowledgeReview: true }), true);
  const book = await pdfFile(25);
  const tocho = await analyzePdf(book, { target: 'tocho', subject: 'Physics' });
  assert.equal(tocho.status, 'review'); assert.equal(tocho.splitRequired, false); assert.equal(tocho.splitRecommended, false);
  assert.equal(canProceed(tocho, book, { acknowledgeReview: true }), true);
  assert.ok(tocho.warnings.some(warning => /internally.*optional/.test(warning.message)));
});

test('split PDFs preserve selected page order, orientation and byte compliance; ZIP has a readable source manifest', async () => {
  const prepared = await splitPdf(source, report);
  assert.deepEqual(prepared.parts.map(part => [part.startPage, part.endPage]), [[2, 4], [5, 7]]);
  for (const part of prepared.parts) {
    assert.equal(part.file.size, part.bytes);
    assert.ok(part.bytes <= targetForId('question-studio').maxBytes);
    const document = await PDFDocument.load(await part.file.arrayBuffer());
    assert.equal(document.getPageCount(), part.pageCount);
    if (part.startPage === 2) assert.equal(document.getPage(1).getRotation().angle, 90);
    const checked = await analyzePdf(part.file, { target: 'question-studio', subject: 'Maths' });
    assert.equal(checked.checkCompleted, true, checked.summary);
    assert.equal(checked.allSelectedPagesSampled, true);
  }
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(await (await createSplitZip(prepared)).arrayBuffer());
  assert.equal(Object.keys(zip.files).length, 3);
  const manifest = JSON.parse(await zip.file('PDF-parts-manifest.json').async('string'));
  assert.equal(manifest.originalFingerprint, report.file.fingerprint);
  assert.deepEqual(manifest.parts.map(part => [part.startPage, part.endPage]), [[2, 4], [5, 7]]);
});

test('split output renders source diagrams and rotated pages identically', async () => {
  const require = createRequire(import.meta.url);
  const pdfRequire = createRequire(require.resolve('pdfjs-dist/package.json'));
  const { createCanvas } = pdfRequire('@napi-rs/canvas');
  const engine = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const fontRoot = path.dirname(require.resolve('pdfjs-dist/package.json')).replaceAll('\\', '/') + '/standard_fonts/';
  async function render(file, numbers) {
    const pdf = await engine.getDocument({ data: new Uint8Array(await file.arrayBuffer()), standardFontDataUrl: fontRoot }).promise;
    try {
      const result = [];
      for (const number of numbers) {
        const page = await pdf.getPage(number); const viewport = page.getViewport({ scale: 1.4 });
        const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
        await page.render({ canvasContext: canvas.getContext('2d'), viewport, background: 'rgb(255,255,255)' }).promise;
        const bytes = await canvas.encode('png'); result.push(bytes);
        if (process.env.PDF_TEST_RENDER_DIR) {
          const fs = require('node:fs'); fs.mkdirSync(process.env.PDF_TEST_RENDER_DIR, { recursive: true });
          fs.writeFileSync(path.join(process.env.PDF_TEST_RENDER_DIR, file.name + '-page-' + number + '.png'), bytes);
        }
      }
      return result;
    } finally { await pdf.destroy(); }
  }
  const prepared = await splitPdf(source, report);
  const original = await render(source, [2, 3, 4]);
  const copied = await render(prepared.parts[0].file, [1, 2, 3]);
  const hash = value => createHash('sha256').update(value).digest('hex');
  assert.equal(original.length, 3); assert.equal(copied.length, 3);
  for (let index = 0; index < 3; index++) assert.equal(hash(original[index]), hash(copied[index]), 'visible content and rotation of copied page ' + (index + 1));
});

test('one-page byte limits and cancellation fail explicitly without emitting an unusable part', async () => {
  await assert.rejects(splitPdf(source, report, { maxPartBytes: 256 }), /Source page 2 alone exceeds/);
  const cancelled = new AbortController(); cancelled.abort();
  await assert.rejects(analyzePdf(source, { signal: cancelled.signal }), error => error.name === 'AbortError');
  await assert.rejects(splitPdf(source, report, { signal: cancelled.signal }), error => error.name === 'AbortError');
  await assert.rejects(createSplitZip({ parts: [], manifest: {} }), /Prepare/);
  const duringZip = new AbortController();
  await assert.rejects(createSplitZip(await splitPdf(source, report), { signal: duringZip.signal,
    onProgress: () => duringZip.abort() }), error => error.name === 'AbortError');
});

function memoryRepository() {
  const records = new Map(); let time = Date.now(); let counter = 0;
  return { records, advance: value => { time += value; }, repository: createPdfHandoffRepository({ now: () => time,
    token: () => 'pdf-token-' + String(++counter).padStart(8, '0'),
    store: { get: async token => records.get(token), list: async () => [...records.values()], put: async value => records.set(value.token, value), remove: async token => records.delete(token) },
  }) };
}
test('handoffs require warning review and exact owner, institution, destination, bytes and one-time consumption', async () => {
  const { repository, records } = memoryRepository();
  const request = { file: source, target: 'question-studio', ownerId: 'admin-a', institutionId: 'school-a', report, metadata: { chapter: 'Measurement' } };
  await assert.rejects(repository.putPdfHandoff(request), /Review/);
  const token = await repository.putPdfHandoff({ ...request, acknowledgeReview: true });
  await assert.rejects(repository.consumePdfHandoff({ token, target: 'revision', ownerId: 'admin-a', institutionId: 'school-a' }), /another tool/);
  await assert.rejects(repository.consumePdfHandoff({ token, target: 'question-studio', ownerId: 'admin-b', institutionId: 'school-a' }), /unavailable/);
  await assert.rejects(repository.consumePdfHandoff({ token, target: 'question-studio', ownerId: 'admin-a', institutionId: 'school-b' }), /unavailable/);
  assert.equal(records.size, 1);
  const result = await repository.consumePdfHandoff({ token, target: 'question-studio', ownerId: 'admin-a', institutionId: 'school-a' });
  assert.equal(result.file.name, source.name); assert.equal(result.metadata.chapter, 'Measurement'); assert.equal(records.size, 0);
  await assert.rejects(repository.consumePdfHandoff({ token, target: 'question-studio', ownerId: 'admin-a', institutionId: 'school-a' }), /unavailable/);
});

test('preparation handoffs cannot be consumed as scan-ready and expired files are removed', async () => {
  const { repository, advance, records } = memoryRepository();
  const token = await repository.putPdfHandoff({ file: source, target: 'revision', ownerId: 'admin-a', institutionId: '', purpose: 'check' });
  await assert.rejects(repository.consumePdfHandoff({ token, target: 'revision', ownerId: 'admin-a', institutionId: '' }), /unavailable/);
  const value = await repository.consumePdfHandoff({ token, target: 'revision', ownerId: 'admin-a', institutionId: '', purpose: 'check' });
  assert.equal(value.file.name, source.name); assert.equal(value.report, null);
  const expired = await repository.putPdfHandoff({ file: source, target: 'question-studio', ownerId: 'admin-a', report, acknowledgeReview: true });
  advance(PDF_HANDOFF_TTL_MS + 1);
  await assert.rejects(repository.consumePdfHandoff({ token: expired, target: 'question-studio', ownerId: 'admin-a' }), /expired/);
  assert.equal(records.size, 0);
});

test('a busy receiver can retry a retained handoff until explicit acknowledgement', async () => {
  const { repository, records } = memoryRepository();
  const token = await repository.putPdfHandoff({ file: source, target: 'question-studio', ownerId: 'admin-a', institutionId: 'school-a', report, acknowledgeReview: true });
  const read = { token, target: 'question-studio', ownerId: 'admin-a', institutionId: 'school-a', retainUntilAcknowledged: true };
  assert.equal((await repository.consumePdfHandoff(read)).file.name, source.name);
  assert.equal(records.size, 1);
  assert.equal((await repository.consumePdfHandoff(read)).file.name, source.name);
  await assert.rejects(repository.acknowledgePdfHandoff({ ...read, institutionId: 'school-b' }), /unavailable/);
  await repository.acknowledgePdfHandoff(read);
  assert.equal(records.size, 0);
  await assert.rejects(repository.consumePdfHandoff(read), /unavailable/);
});

test('prepared part shelves retain original page mapping with institution isolation', async () => {
  const { repository } = memoryRepository();
  const prepared = await splitPdf(source, report);
  const token = await repository.savePreparedPdfSet({ prepared, target: 'question-studio', subject: 'Maths', ownerId: 'admin-a', institutionId: 'school-a' });
  await assert.rejects(repository.loadPreparedPdfSet({ token, ownerId: 'admin-a', institutionId: 'school-b' }), /unavailable/);
  const loaded = await repository.loadPreparedPdfSet({ token, ownerId: 'admin-a', institutionId: 'school-a' });
  assert.deepEqual(loaded.prepared.parts.map(part => [part.startPage, part.endPage]), [[2, 4], [5, 7]]);
  await repository.removePreparedPdfSet({ token, ownerId: 'admin-a', institutionId: 'school-a' });
  await assert.rejects(repository.loadPreparedPdfSet({ token, ownerId: 'admin-a', institutionId: 'school-a' }), /unavailable/);
});

test('destination URLs keep query before hash and reject foreign or wrong-tool redirects', () => {
  assert.equal(buildPdfDestinationUrl('pyq', 'token-12345678'), '/admin?pdfHandoff=token-12345678#pyq');
  assert.equal(buildPdfDestinationUrl('revision', 'token-12345678', { returnTo: '/admin/chapter-revision?chapter=Units' }), '/admin/chapter-revision?chapter=Units&pdfHandoff=token-12345678');
  for (const invalid of ['https://evil.example/steal', '//evil.example', '/admin#note', '/settings']) assert.equal(safePdfReturnTo('pyq', invalid), '/admin#pyq');
});
