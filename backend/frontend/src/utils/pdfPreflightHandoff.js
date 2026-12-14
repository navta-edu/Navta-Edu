import { bindPdfReport, canProceed, fingerprintPdf, PDF_DEVICE_LIMITS, targetForId } from './pdfPreflight.js';

export const PDF_HANDOFF_TTL_MS = 60 * 60 * 1000;
const databaseName = 'navta-pdf-preparation-v1';
const storeName = 'preparedFiles';
let databasePromise;
const scope = value => String(value || '').trim().slice(0, 128);
function actor(ownerId, institutionId) {
  const owner = scope(ownerId);
  if (!owner) throw new Error('Sign in before preparing a PDF for another tool.');
  return { ownerId: owner, institutionId: scope(institutionId) };
}
function sameActor(record, value) { return record?.ownerId === value.ownerId && record?.institutionId === value.institutionId; }
function cleanMetadata(value = {}) {
  const raw = JSON.stringify(value);
  if (raw.length > 64000) throw new Error('The prepared PDF context is too large.');
  return JSON.parse(raw);
}
function database() {
  if (!globalThis.indexedDB) return Promise.reject(new Error('This browser cannot retain prepared PDFs. Download the files and select them in the destination instead.'));
  if (!databasePromise) databasePromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => { if (!request.result.objectStoreNames.contains(storeName)) request.result.createObjectStore(storeName, { keyPath: 'token' }); };
    request.onsuccess = () => { const db = request.result; db.onversionchange = () => { db.close(); databasePromise = null; }; resolve(db); };
    request.onerror = () => { databasePromise = null; reject(new Error('Prepared PDF storage is unavailable. Download the files and select them manually.')); };
    request.onblocked = () => { databasePromise = null; reject(new Error('Close older NAVTA tabs and try preparing this PDF again.')); };
  });
  return databasePromise;
}
function requestResult(request) { return new Promise((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); }); }
async function idbOperation(mode, work) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(storeName, mode);
    let result;
    transaction.oncomplete = () => resolve(result);
    transaction.onerror = () => reject(new Error('The prepared PDF could not be stored. Download it instead.'));
    transaction.onabort = () => reject(new Error('PDF storage was interrupted. Download the file instead.'));
    Promise.resolve(work(transaction.objectStore(storeName))).then(value => { result = value; }).catch(error => { try { transaction.abort(); } catch { /* The transaction may already be closed. */ } reject(error); });
  });
}
const indexedStore = {
  get: token => idbOperation('readonly', store => requestResult(store.get(token))),
  list: () => idbOperation('readonly', store => requestResult(store.getAll())),
  put: value => idbOperation('readwrite', store => requestResult(store.put(value))),
  remove: token => idbOperation('readwrite', store => requestResult(store.delete(token))),
};

// Storage is injected in tests; the production adapter above uses real IndexedDB.
export function createPdfHandoffRepository({ store = indexedStore, now = Date.now, token = () => crypto.randomUUID() } = {}) {
  async function save(record) {
    const records = await store.list();
    for (const previous of records) if (previous.expiresAt <= now()) await store.remove(previous.token);
    const current = records.filter(previous => previous.expiresAt > now());
    if (current.length >= 16 || current.reduce((sum, item) => sum + (item.totalBytes || 0), 0) + record.totalBytes > PDF_DEVICE_LIMITS.maxPreparedBytes) {
      throw new Error('Prepared PDF storage is full. Download the parts, or clear an earlier preparation first.');
    }
    const value = { ...record, token: token(), createdAt: now(), expiresAt: now() + PDF_HANDOFF_TTL_MS };
    await store.put(value);
    return value.token;
  }
  async function read(tokenValue, ownerId, institutionId, kind) {
    if (typeof tokenValue !== 'string' || !/^[A-Za-z0-9_-]{8,128}$/.test(tokenValue)) throw new Error('This prepared PDF is unavailable.');
    const record = await store.get(tokenValue);
    if (!record || !sameActor(record, actor(ownerId, institutionId)) || record.kind !== kind) throw new Error('This prepared PDF is unavailable for this account or institution.');
    if (!Number.isFinite(record.expiresAt) || record.expiresAt <= now()) { await store.remove(tokenValue); throw new Error('This PDF preparation expired. Check the file again.'); }
    return record;
  }
  return {
    async putPdfHandoff({ file, target, ownerId, institutionId, metadata = {}, report, acknowledgeReview = false, purpose = 'proceed' }) {
      const destination = targetForId(target);
      if (!destination || !['check', 'proceed'].includes(purpose)) throw new Error('Choose a PDF destination.');
      if (purpose === 'check') {
        if (!/\.pdf$/i.test(file?.name || '') || new TextDecoder().decode(await file.slice(0, 5).arrayBuffer()) !== '%PDF-') throw new Error('Choose a PDF file to check.');
        const fingerprint = await fingerprintPdf(file);
        return save({ ...actor(ownerId, institutionId), kind: 'source', target: destination.id, file, fingerprint,
          report: report && report.target === destination.id && await bindPdfReport(file, report) ? cleanMetadata(report) : null,
          metadata: cleanMetadata(metadata), totalBytes: file.size });
      }
      if (!report?.checkCompleted || report.target !== destination.id || !await bindPdfReport(file, report)) throw new Error('Check this PDF for the selected destination before proceeding.');
      if (!canProceed(report, file, { target: destination.id, acknowledgeReview })) throw new Error('Review the PDF checks or prepare smaller PDFs first.');
      return save({ ...actor(ownerId, institutionId), kind: 'handoff', target: destination.id, file, report: cleanMetadata(report), metadata: cleanMetadata(metadata), totalBytes: file.size });
    },
    async consumePdfHandoff({ token: tokenValue, target, ownerId, institutionId, purpose = 'proceed', retainUntilAcknowledged = false }) {
      if (!['check', 'proceed'].includes(purpose)) throw new Error('This prepared PDF is unavailable.');
      const record = await read(tokenValue, ownerId, institutionId, purpose === 'check' ? 'source' : 'handoff');
      if (record.target !== targetForId(target)?.id) throw new Error('This prepared PDF belongs to another tool.');
      const valid = purpose === 'check' ? await fingerprintPdf(record.file) === record.fingerprint : await bindPdfReport(record.file, record.report);
      if (!valid) { await store.remove(tokenValue); throw new Error('The prepared PDF did not match its check. Select and check the file again.'); }
      if (purpose === 'check' && record.report) await bindPdfReport(record.file, record.report);
      if (!retainUntilAcknowledged) await store.remove(tokenValue);
      return { file: record.file, report: record.report, metadata: record.metadata, expiresAt: record.expiresAt };
    },
    async acknowledgePdfHandoff({ token: tokenValue, target, ownerId, institutionId }) {
      const record = await read(tokenValue, ownerId, institutionId, 'handoff');
      if (record.target !== targetForId(target)?.id) throw new Error('This prepared PDF belongs to another tool.');
      await store.remove(tokenValue);
    },
    async savePreparedPdfSet({ prepared, target, subject, ownerId, institutionId }) {
      if (!targetForId(target) || !Array.isArray(prepared?.parts) || !prepared.parts.length || prepared.parts.length > PDF_DEVICE_LIMITS.maxParts) throw new Error('Prepare the PDF parts first.');
      const totalBytes = prepared.parts.reduce((sum, part) => sum + (part.file?.size || 0), 0);
      if (!totalBytes || totalBytes > PDF_DEVICE_LIMITS.maxPreparedBytes) throw new Error('The prepared PDFs exceed the local storage budget. Download smaller ranges instead.');
      return save({ ...actor(ownerId, institutionId), kind: 'parts', target: targetForId(target).id, subject,
        prepared, totalBytes });
    },
    async loadPreparedPdfSet({ token: tokenValue, ownerId, institutionId }) {
      const record = await read(tokenValue, ownerId, institutionId, 'parts');
      return { prepared: record.prepared, target: record.target, subject: record.subject, expiresAt: record.expiresAt };
    },
    async removePreparedPdfSet({ token: tokenValue, ownerId, institutionId }) {
      await read(tokenValue, ownerId, institutionId, 'parts');
      await store.remove(tokenValue);
    },
  };
}
const repository = createPdfHandoffRepository();
export const putPdfHandoff = value => repository.putPdfHandoff(value);
export const consumePdfHandoff = value => repository.consumePdfHandoff(value);
export const acknowledgePdfHandoff = value => repository.acknowledgePdfHandoff(value);
export const savePreparedPdfSet = value => repository.savePreparedPdfSet(value);
export const loadPreparedPdfSet = value => repository.loadPreparedPdfSet(value);
export const removePreparedPdfSet = value => repository.removePreparedPdfSet(value);
export function preparedPdfStorageKey(ownerId, institutionId) { return 'navta-prepared-pdf-set-' + JSON.stringify([scope(ownerId), scope(institutionId)]); }
export function rememberPreparedPdfSet(ownerId, institutionId, value) {
  try { const key = preparedPdfStorageKey(ownerId, institutionId); if (value) sessionStorage.setItem(key, value); else sessionStorage.removeItem(key); } catch { /* A direct ZIP download remains available. */ }
}
export function rememberedPreparedPdfSet(ownerId, institutionId) {
  try { return sessionStorage.getItem(preparedPdfStorageKey(ownerId, institutionId)) || ''; } catch { return ''; }
}

export function safePdfReturnTo(target, value) {
  const destination = targetForId(target);
  if (!destination) throw new Error('Choose a PDF destination.');
  const base = new URL(destination.path, 'https://navta.invalid');
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || value.length > 2048) return base.pathname + base.search + base.hash;
  try {
    const candidate = new URL(value, 'https://navta.invalid');
    if (candidate.origin !== base.origin || candidate.pathname !== base.pathname || base.hash && candidate.hash !== base.hash) return base.pathname + base.search + base.hash;
    candidate.searchParams.delete('pdfHandoff');
    return candidate.pathname + candidate.search + candidate.hash;
  } catch { return base.pathname + base.search + base.hash; }
}
export function buildPdfDestinationUrl(target, token, { returnTo } = {}) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{8,128}$/.test(token)) throw new Error('Prepare the PDF before proceeding.');
  const url = new URL(safePdfReturnTo(target, returnTo), 'https://navta.invalid');
  url.searchParams.set('pdfHandoff', token);
  return url.pathname + url.search + url.hash;
}
