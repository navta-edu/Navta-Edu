// A local PDF preparation check. It deliberately makes no OCR/AI accuracy claim.
const MiB = 1024 * 1024;
export const PDF_CHECK_VERSION = 1;
export const PDF_DEVICE_LIMITS = Object.freeze({ maxBytes: 128 * MiB, maxPages: 2000, samplePages: 3, maxParts: 100, maxPreparedBytes: 128 * MiB });
export const PDF_TARGETS = Object.freeze([
  { id: 'question-studio', label: 'Question Studio · AI questions', path: '/admin/navta-test#ai-import', maxBytes: 30 * MiB, maxPages: 100, ai: true, permission: 'questions.manage' },
  { id: 'pyq', label: 'PYQ / SQP · PDF question scanner', path: '/admin#pyq', maxBytes: 10 * MiB, maxPages: 100, ai: true, permission: 'content.manage' },
  { id: 'revision', label: 'Flashcards & Flowcharts · AI PDF draft', path: '/admin/chapter-revision', maxBytes: 10 * MiB, maxPages: 12, ai: true, permission: 'content.manage' },
  { id: 'tocho', label: 'Tocho · internally batched book import', path: '/admin/tocho', maxBytes: 250 * MiB, maxPages: null, ai: true, managedBatch: true, mainOnly: true },
  { id: 'cropper', label: 'PDF Question Cropper · manual cropping', path: '/admin/pdf-question-cropper', maxBytes: null, maxPages: null, ai: false, permission: 'questions.manage' },
  { id: 'study-notes', label: 'Study Notes · PDF attachment, no AI scan', path: '/admin#note', maxBytes: 25 * MiB, maxPages: null, ai: false, permission: 'content.manage' },
]);
export const PDF_SUBJECTS = ['Maths', 'Physics', 'Chemistry', 'Biology', 'Science', 'Social Science', 'Other / mixed'];
const fingerprints = new WeakMap();
let pdfjsPromise;

export function targetForId(value) { return PDF_TARGETS.find(target => target.id === (typeof value === 'object' ? value?.id : value)) || null; }
export function normalizePdfSubject(value = '') {
  const subject = String(value).trim().toLowerCase();
  if (/^(maths?|mathematics)$/.test(subject)) return 'Maths';
  if (/^(sst|social studies|social science|history|geography|civics|political science|economics)$/.test(subject)) return 'Social Science';
  return PDF_SUBJECTS.find(name => name.toLowerCase() === subject) || 'Other / mixed';
}
export function pdfFileIdentity(file) {
  return JSON.stringify([String(file?.name || ''), Number(file?.size || 0), Number(file?.lastModified || 0), String(file?.type || '')]);
}
export function getPdfCriteria(targetValue = 'question-studio', subjectValue = '') {
  const target = targetForId(targetValue);
  if (!target) throw new Error('Choose a supported PDF destination.');
  const subject = normalizePdfSubject(subjectValue);
  const detailed = ['Maths', 'Physics', 'Chemistry'].includes(subject);
  return {
    target: target.id, subject, maxBytes: target.maxBytes, maxPages: target.maxPages,
    recommendedPages: target.managedBatch ? 20 : target.ai ? detailed ? 3 : 5 : 25,
    preferredBytes: 5 * MiB, scanDpi: 300, ai: target.ai, managedBatch: Boolean(target.managedBatch),
    deviceMaxBytes: PDF_DEVICE_LIMITS.maxBytes,
    detail: detailed ? 'Keep fractions, powers, equations, units and every diagram label readable.'
      : subject === 'Biology' || subject === 'Science' ? 'Keep diagrams, labels, tables and all answer choices complete.'
        : subject === 'Social Science' ? 'Keep map labels, source passages, dates, legends and tables readable.'
          : 'Keep the complete question, its options and any referenced figure together.',
  };
}
function abortIfNeeded(signal) {
  if (signal?.aborted) throw new DOMException('PDF preparation cancelled.', 'AbortError');
}
function warn(code, message, page) { return { code, message, ...(page ? { page } : {}) }; }
export function normalizePdfRange(startValue, endValue, pageCount) {
  function number(value, fallback, label) {
    if (value === undefined || value === null || String(value).trim() === '') return fallback;
    if (!/^[1-9]\d*$/.test(String(value).trim()) || !Number.isSafeInteger(Number(value))) throw new Error(label + ' must be a positive whole page number.');
    return Number(value);
  }
  const startPage = number(startValue, 1, 'First page');
  const requestedEnd = number(endValue, pageCount, 'Last page');
  if (startPage > pageCount) throw new Error('The first page is beyond this PDF.');
  if (requestedEnd < startPage) throw new Error('The last page must be on or after the first page.');
  return { startPage, endPage: Math.min(requestedEnd, pageCount) };
}
export function pdfPageRanges(startPage, endPage, perPart) {
  const result = [];
  for (let page = startPage; page <= endPage; page += perPart) result.push({ startPage: page, endPage: Math.min(endPage, page + perPart - 1) });
  return result;
}
export async function fingerprintPdf(file, signal) {
  abortIfNeeded(signal);
  if (!file || typeof file.arrayBuffer !== 'function' || !Number.isSafeInteger(file.size) || file.size < 1) throw new Error('Choose a non-empty PDF file.');
  if (file.size > PDF_DEVICE_LIMITS.maxBytes) throw new Error('This PDF is too large for the local checker. Export a smaller page range on your device first.');
  const bytes = await file.arrayBuffer();
  abortIfNeeded(signal);
  const hash = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  const value = [...new Uint8Array(hash)].map(byte => byte.toString(16).padStart(2, '0')).join('');
  fingerprints.set(file, value);
  return value;
}
async function loadPdfJs() {
  if (!pdfjsPromise) pdfjsPromise = import('pdfjs-dist/legacy/build/pdf.mjs').then(async engine => {
    if (typeof window === 'undefined') {
      engine.GlobalWorkerOptions.workerSrc = import.meta.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs');
    } else {
      // A source-relative asset URL also works when local dependencies are linked.
      engine.GlobalWorkerOptions.workerSrc = new URL('../../node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs', import.meta.url).href;
    }
    return engine;
  });
  return pdfjsPromise;
}
export function inspectPdfText(items = []) {
  const text = items.filter(item => typeof item.str === 'string').map(item => item.str).join(' ').trim();
  const sizes = items.filter(item => item.str?.trim() && Array.isArray(item.transform)).map(item => Math.abs(Number(item.transform[3]) || 0)).filter(Boolean).sort((a, b) => a - b);
  return { characters: text.length, textLayer: text.length >= 20, replacementCharacters: (text.match(/�/g) || []).length,
    medianFontSize: sizes.length ? sizes[Math.floor(sizes.length / 2)] : null };
}
async function inspectPage(page, signal) {
  abortIfNeeded(signal);
  const viewport = page.getViewport({ scale: 1 });
  const text = inspectPdfText((await page.getTextContent()).items);
  const result = { page: page.pageNumber, width: viewport.width, height: viewport.height, rotation: page.rotate || 0, ...text, visualChecked: false };
  if (typeof document === 'undefined') return result;
  const canvas = document.createElement('canvas');
  const scale = Math.min(1.8, 1400 / Math.max(viewport.width, viewport.height));
  const visual = page.getViewport({ scale });
  canvas.width = Math.max(1, Math.ceil(visual.width)); canvas.height = Math.max(1, Math.ceil(visual.height));
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return result;
  const rendering = page.render({ canvasContext: context, viewport: visual, background: 'rgb(255,255,255)' });
  const cancel = () => rendering.cancel();
  signal?.addEventListener('abort', cancel, { once: true });
  try {
    await rendering.promise;
    abortIfNeeded(signal);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    let count = 0, sum = 0, squares = 0, ink = 0;
    const stride = Math.max(4, Math.floor(pixels.length / 80000 / 4) * 4);
    for (let index = 0; index < pixels.length; index += stride) {
      const shade = (pixels[index] + pixels[index + 1] + pixels[index + 2]) / 3;
      count += 1; sum += shade; squares += shade * shade; if (shade < 225) ink += 1;
    }
    return { ...result, visualChecked: true, inkCoverage: ink / count, contrast: Math.sqrt(Math.max(0, squares / count - (sum / count) ** 2)) };
  } finally {
    signal?.removeEventListener('abort', cancel); canvas.width = 1; canvas.height = 1;
  }
}
function baseReport(file, target, subject) {
  return { version: PDF_CHECK_VERSION, checkedAt: Date.now(), status: 'blocked', checkCompleted: false, target, subject,
    file: { name: file?.name || '', size: file?.size || 0, lastModified: file?.lastModified || 0, identity: pdfFileIdentity(file) },
    pageCount: null, selectedRange: null, samples: [], warnings: [], suggestedParts: [], splitRequired: false, splitRecommended: false };
}

export async function analyzePdf(file, { target = 'question-studio', subject = '', startPage, endPage, signal, onProgress = () => {} } = {}) {
  const destination = targetForId(target);
  const normalizedSubject = normalizePdfSubject(subject);
  const report = baseReport(file, destination?.id || '', normalizedSubject);
  const progress = (phase, message) => { abortIfNeeded(signal); onProgress({ phase, message }); };
  let loadingTask, pdf;
  const destroy = () => { void loadingTask?.destroy().catch(() => {}); };
  try {
    if (!destination) throw new Error('Choose the PDF tool you want to use.');
    report.criteria = getPdfCriteria(destination.id, normalizedSubject);
    if (!file || !/\.pdf$/i.test(file.name || '') || file.type && !['application/pdf', 'application/octet-stream'].includes(file.type)) throw new Error('Choose a PDF file. DOCX and text files do not use this PDF checker.');
    if (!file.size) throw new Error('This PDF is empty.');
    if (file.size > PDF_DEVICE_LIMITS.maxBytes) throw new Error('This file exceeds the 128 MB local preparation budget. Export a smaller PDF/page range on your device first. The destination upload limit is separate from this device-safety limit.');
    if (new TextDecoder().decode(await file.slice(0, 5).arrayBuffer()) !== '%PDF-') throw new Error('This file is not a readable PDF. Export it as a PDF again.');
    progress('loading', 'Reading the PDF locally. No pages are sent to AI.');
    report.file.fingerprint = await fingerprintPdf(file, signal);
    const engine = await loadPdfJs();
    abortIfNeeded(signal);
    loadingTask = engine.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false, stopAtErrors: true,
      maxImageSize: 12_000_000, canvasMaxAreaInBytes: 16_000_000 });
    signal?.addEventListener('abort', destroy, { once: true });
    pdf = await loadingTask.promise;
    abortIfNeeded(signal);
    report.pageCount = pdf.numPages;
    if (!Number.isSafeInteger(pdf.numPages) || pdf.numPages < 1 || pdf.numPages > PDF_DEVICE_LIMITS.maxPages) throw new Error('Choose a PDF with 1–2,000 pages for local preparation.');
    report.selectedRange = normalizePdfRange(startPage, endPage, pdf.numPages);
    const range = report.selectedRange;
    const sampleNumbers = [...new Set([range.startPage, Math.floor((range.startPage + range.endPage) / 2), range.endPage])];
    for (const number of sampleNumbers) {
      progress('sampling', 'Checking sample page ' + number + ' of ' + pdf.numPages + '.');
      const page = await pdf.getPage(number);
      try { report.samples.push(await inspectPage(page, signal)); } finally { page.cleanup(); }
    }
    const selectedPages = range.endPage - range.startPage + 1;
    report.checkCompleted = true;
    report.sampledPages = report.samples.length;
    report.allSelectedPagesSampled = selectedPages === report.samples.length;
    for (const sample of report.samples) {
      if (!sample.textLayer) report.warnings.push(warn('SCANNED_PAGE', 'Page ' + sample.page + ' has little usable text. It may need visual OCR; check its text, equations and labels yourself.', sample.page));
      if (sample.medianFontSize && sample.medianFontSize < 7) report.warnings.push(warn('SMALL_PRINT', 'Page ' + sample.page + ' contains small print. Check superscripts, fractions and figure labels at normal reading size.', sample.page));
      if (sample.replacementCharacters > 2) report.warnings.push(warn('TEXT_ENCODING', 'The text layer on page ' + sample.page + ' contains unreadable characters. Its visible page must be reviewed.', sample.page));
      if (sample.visualChecked && sample.inkCoverage < 0.001 && sample.characters < 20) report.warnings.push(warn('BLANK_OR_SPARSE', 'Page ' + sample.page + ' looks blank or very sparse. Exclude covers or blank pages if they are not needed.', sample.page));
      else if (sample.visualChecked && sample.contrast < 16) report.warnings.push(warn('LOW_CONTRAST', 'Page ' + sample.page + ' has low visual contrast. Check for faded text or heavy compression.', sample.page));
      if (Math.max(sample.width, sample.height) > 1700 || Math.max(sample.width, sample.height) / Math.min(sample.width, sample.height) > 3) report.warnings.push(warn('LARGE_LAYOUT', 'Page ' + sample.page + ' has an unusually large or long layout. Small text may need a clearer export or manual crop.', sample.page));
    }
    if (!report.samples.every(sample => sample.visualChecked)) report.warnings.push(warn('VISUAL_REVIEW', 'A visual quality check could not run here. Review the sample pages yourself.'));
    if (report.samples.some(sample => sample.characters > 12000) && !destination.managedBatch) {
      report.criteria.recommendedPages = Math.max(1, Math.floor(report.criteria.recommendedPages / 2));
      report.warnings.push(warn('DENSE_PAGES', 'The sampled pages contain dense text. Smaller batches are recommended.'));
    }
    if (file.size > report.criteria.preferredBytes) report.warnings.push(warn('LARGE_FILE', 'This file is larger than the preferred 5 MB preparation size. Splitting may reduce upload and retry work; do not blur text to make it smaller.'));
    if (selectedPages > report.criteria.recommendedPages && destination.ai) {
      report.warnings.push(warn('MANY_PAGES', destination.managedBatch
        ? 'Tocho processes book pages internally. Keep the full book when questions and solutions continue across pages; splitting is optional.'
        : selectedPages + ' selected pages can require multiple AI requests. Suggested batches are ' + report.criteria.recommendedPages + ' pages; splitting does not increase daily quota.'));
      report.splitRecommended = !destination.managedBatch;
    }
    const tooLarge = Boolean(destination.maxBytes && file.size > destination.maxBytes);
    const tooMany = Boolean(destination.maxPages && selectedPages > destination.maxPages);
    report.splitRequired = tooLarge || tooMany;
    report.splitRecommended ||= tooLarge || tooMany;
    if (tooLarge) report.warnings.push(warn('UPLOAD_LIMIT', 'The destination accepts files up to ' + Math.round(destination.maxBytes / MiB) + ' MB. Prepare smaller PDFs before proceeding.'));
    if (tooMany) report.warnings.push(warn('PAGE_LIMIT', 'The destination can process at most ' + destination.maxPages + ' selected pages in one scan. Prepare smaller parts or choose a smaller range.'));
    report.suggestedParts = pdfPageRanges(range.startPage, range.endPage, report.criteria.recommendedPages);
    report.status = report.splitRequired ? 'split' : report.warnings.length ? 'review' : 'ready';
    report.summary = report.status === 'split' ? 'Prepare smaller PDFs before using this destination.' : report.status === 'review'
      ? 'The PDF opens, but the listed checks need your review before you proceed.' : 'The PDF opens and the sampled checks passed. You can proceed.';
    return report;
  } catch (error) {
    if (signal?.aborted || error?.name === 'AbortError' || error?.name === 'RenderingCancelledException') throw new DOMException('PDF preparation cancelled.', 'AbortError');
    report.summary = error?.name === 'PasswordException' ? 'This PDF is password protected. Export an unlocked copy before checking it.'
      : /invalid pdf|invalidpdf|invalid xref|formaterror/i.test(error?.message || error?.name || '') ? 'This PDF is damaged or unreadable. Export it as a new PDF and try again.'
        : error?.message || 'This PDF could not be checked. Export a readable PDF and try again.';
    report.warnings.push(warn('CHECK_BLOCKED', report.summary));
    return report;
  } finally {
    signal?.removeEventListener('abort', destroy);
    try { if (pdf) await pdf.destroy(); else if (loadingTask) await loadingTask.destroy(); } catch { /* A cancelled PDF task may already be destroyed. */ }
  }
}
function matchesReport(report, file, options = {}) {
  try {
    const target = targetForId(options.target ?? report.target);
    const subject = normalizePdfSubject(options.subject ?? report.subject);
    const range = normalizePdfRange(options.startPage ?? report.selectedRange?.startPage, options.endPage ?? report.selectedRange?.endPage, report.pageCount);
    return report.version === PDF_CHECK_VERSION && report.checkCompleted === true && Number.isFinite(report.checkedAt) && report.checkedAt <= Date.now() + 60000 && Date.now() - report.checkedAt <= 60 * 60 * 1000 &&
      report.file.identity === pdfFileIdentity(file) && fingerprints.get(file) === report.file.fingerprint && Boolean(report.file.fingerprint) &&
      target?.id === report.target && subject === report.subject && range.startPage === report.selectedRange.startPage && range.endPage === report.selectedRange.endPage;
  } catch { return false; }
}
export function canProceed(report, file, options = {}) {
  return Boolean(report && matchesReport(report, file, options) && (report.status === 'ready' || report.status === 'review' && options.acknowledgeReview === true));
}
export async function bindPdfReport(file, report, signal) {
  if (!report?.file || report.file.identity !== pdfFileIdentity(file)) return false;
  const hash = await fingerprintPdf(file, signal);
  return hash === report.file.fingerprint;
}
function safeName(value) { return String(value || 'document').replace(/\.pdf$/i, '').replace(/[^A-Za-z0-9._-]+/g, '-').slice(0, 100) || 'document'; }

export async function splitPdf(file, report, { signal, onProgress = () => {}, maxPartBytes } = {}) {
  if (!report || !matchesReport(report, file)) throw new Error('Check this exact PDF and range again before preparing parts.');
  const target = targetForId(report.target);
  const cap = Math.min(target.maxBytes || PDF_DEVICE_LIMITS.maxPreparedBytes, Number.isSafeInteger(maxPartBytes) && maxPartBytes > 0 ? maxPartBytes : Infinity);
  const { PDFDocument } = await import('pdf-lib');
  abortIfNeeded(signal);
  let source;
  try { source = await PDFDocument.load(await file.arrayBuffer(), { updateMetadata: false, throwOnInvalidObject: true }); }
  catch { throw new Error('This PDF cannot be split safely. Export an unlocked, readable copy first.'); }
  const parts = [];
  let totalBytes = 0;
  const makePart = async (startPage, endPage) => {
    abortIfNeeded(signal);
    if (parts.length >= PDF_DEVICE_LIMITS.maxParts) throw new Error('Select a smaller page range. A preparation can contain up to 100 PDF parts.');
    onProgress({ phase: 'splitting', message: 'Preparing source pages ' + startPage + '–' + endPage + '.' });
    const document = await PDFDocument.create();
    const copied = await document.copyPages(source, Array.from({ length: endPage - startPage + 1 }, (_, index) => startPage - 1 + index));
    copied.forEach(page => document.addPage(page));
    const bytes = await document.save({ useObjectStreams: true, addDefaultPage: false });
    abortIfNeeded(signal);
    if (bytes.byteLength > cap) {
      if (startPage === endPage) throw new Error('Source page ' + startPage + ' alone exceeds the destination file limit. Lossless page splitting cannot make it small enough; export that page with readable image compression first.');
      const middle = Math.floor((startPage + endPage) / 2);
      await makePart(startPage, middle); await makePart(middle + 1, endPage); return;
    }
    totalBytes += bytes.byteLength;
    if (totalBytes > PDF_DEVICE_LIMITS.maxPreparedBytes) throw new Error('The prepared parts exceed the local 128 MB output budget. Select a smaller page range.');
    const filename = safeName(file.name) + '-pages-' + startPage + '-' + endPage + '.pdf';
    parts.push({ file: new File([bytes], filename, { type: 'application/pdf', lastModified: Date.now() }), startPage, endPage,
      pageCount: endPage - startPage + 1, bytes: bytes.byteLength });
  };
  const range = report.selectedRange;
  const perPart = Math.min(report.criteria.recommendedPages, target.maxPages || Infinity);
  for (const part of pdfPageRanges(range.startPage, range.endPage, perPart)) await makePart(part.startPage, part.endPage);
  return { parts, warnings: ['Parts keep page order, page rotation and visible PDF content. Check part boundaries: a question, diagram, or solution may continue on the next part.', 'Keep the original PDF. Document-level bookmarks, signatures and interactive forms are not guaranteed to carry into split copies.'],
    manifest: { version: 1, originalFile: file.name, originalFingerprint: report.file.fingerprint, target: target.id, subject: report.subject,
      originalPageCount: report.pageCount, selectedRange: range, createdAt: new Date().toISOString(), totalBytes,
      parts: parts.map(part => ({ name: part.file.name, startPage: part.startPage, endPage: part.endPage, pageCount: part.pageCount, bytes: part.bytes })) } };
}
export async function createSplitZip(prepared, { signal, onProgress = () => {} } = {}) {
  if (!prepared?.parts?.length || prepared.parts.length > PDF_DEVICE_LIMITS.maxParts) throw new Error('Prepare the PDF parts first.');
  abortIfNeeded(signal);
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  for (const part of prepared.parts) { abortIfNeeded(signal); zip.file(part.file.name, await part.file.arrayBuffer()); }
  zip.file('PDF-parts-manifest.json', JSON.stringify(prepared.manifest, null, 2));
  // JSZip's generateAsync update callback does not safely turn a thrown abort
  // into a rejection. Pause its public stream and release chunks explicitly.
  const bytes = await new Promise((resolve, reject) => {
    const stream = zip.generateInternalStream({ type: 'uint8array', compression: 'STORE' });
    let chunks = [], length = 0, settled = false;
    const stop = error => {
      if (settled) return;
      settled = true; stream.pause(); chunks = []; signal?.removeEventListener('abort', cancel); reject(error);
    };
    const cancel = () => stop(new DOMException('PDF preparation cancelled.', 'AbortError'));
    signal?.addEventListener('abort', cancel, { once: true });
    stream.on('data', (chunk, update) => {
      if (settled) return;
      try {
        abortIfNeeded(signal); chunks.push(chunk); length += chunk.length;
        if (length > PDF_DEVICE_LIMITS.maxPreparedBytes + MiB) throw new Error('The ZIP exceeds the local output budget. Download smaller ranges instead.');
        onProgress({ phase: 'zipping', message: 'Preparing download: ' + Math.round(update.percent) + '%.' });
        abortIfNeeded(signal);
      } catch (error) { stop(error); }
    }).on('error', stop).on('end', () => {
      if (settled) return;
      try {
        abortIfNeeded(signal);
        const result = new Uint8Array(length); let offset = 0;
        for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.length; }
        settled = true; chunks = []; signal?.removeEventListener('abort', cancel); resolve(result);
      } catch (error) { stop(error); }
    });
    if (signal?.aborted) cancel(); else stream.resume();
  });
  abortIfNeeded(signal);
  return new File([bytes], safeName(prepared.manifest.originalFile) + '-prepared-pdfs.zip', { type: 'application/zip' });
}
export function downloadPreparedFile(file) {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a'); link.href = url; link.download = file.name; link.rel = 'noopener'; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
