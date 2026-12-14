import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { selectedInstitution } from '../utils/institutionAccess';
import { analyzePdf, canProceed, createSplitZip, downloadPreparedFile, getPdfCriteria, normalizePdfSubject, PDF_SUBJECTS, PDF_TARGETS, splitPdf, targetForId } from '../utils/pdfPreflight';
import { buildPdfDestinationUrl, consumePdfHandoff, loadPreparedPdfSet, putPdfHandoff, rememberedPreparedPdfSet, rememberPreparedPdfSet, removePreparedPdfSet, savePreparedPdfSet } from '../utils/pdfPreflightHandoff';
import '../pdfPreflight.css';

const megabytes = bytes => (bytes / 1024 / 1024).toFixed(1) + ' MB';
function canUsePdfTarget(user, target, institutionId = '') {
  if (!user || user.role !== 'admin') return false;
  if (target.mainOnly) return Boolean(user.isMainAdmin && !institutionId);
  return Boolean(user.isMainAdmin || user.permissions?.includes(target.permission));
}
function contextFromSearch(params) {
  let result = {};
  const raw = params.get('context') || params.get('metadata');
  if (raw && raw.length <= 10000) {
    try { const value = JSON.parse(raw); if (value && typeof value === 'object' && !Array.isArray(value)) result = value; } catch { /* Plain query parameters remain supported. */ }
  }
  for (const name of ['subject', 'classLevel', 'exam', 'chapter', 'paperId', 'startPage', 'endPage', 'returnTo']) {
    const value = params.get(name);
    if (value !== null && value.length <= 2048) result[name] = value;
  }
  return result;
}
function PdfCheckResult({ report }) {
  if (!report) return null;
  const labels = { ready: 'Checks passed', review: 'Review needed', split: 'Smaller PDFs required', blocked: 'PDF cannot proceed' };
  return <section className={'pdf-check-result pdf-check-' + report.status} aria-label="PDF check result">
    <h2>{labels[report.status]}</h2>
    <p role={report.status === 'blocked' ? 'alert' : 'status'}>{report.summary}</p>
    {report.pageCount && <p>{report.pageCount} pages in the file{report.selectedRange ? ' · selected pages ' + report.selectedRange.startPage + '–' + report.selectedRange.endPage : ''} · {megabytes(report.file.size)}</p>}
    {report.checkCompleted && <p>Sampled {report.sampledPages} page(s){report.allSelectedPagesSampled ? ' covering the selected range' : ' across the selected range; other pages were not visually checked'}.</p>}
    {report.warnings.length > 0 && <ul>{report.warnings.map((warning, index) => <li key={warning.code + '-' + index}>{warning.message}</li>)}</ul>}
    {report.samples.length > 0 && <details><summary>Sample details</summary><ul>{report.samples.map(sample => <li key={sample.page}>Page {sample.page}: {sample.textLayer ? 'text layer found' : 'visual OCR may be needed'}{sample.medianFontSize ? ' · approximate median text size ' + Math.round(sample.medianFontSize) + ' pt' : ''}{sample.visualChecked ? ' · visual sample rendered' : ' · visual review not available'}.</li>)}</ul></details>}
  </section>;
}

export default function PDFPreflight() {
  const { user } = useAuth();
  const ownerId = String(user?._id || user?.id || '');
  const institutionId = typeof sessionStorage === 'undefined' ? '' : selectedInstitution();
  // A changed account/scope gets a fresh workspace, including cancellation and files.
  return <PDFPreflightWorkspace key={JSON.stringify([ownerId, institutionId])} user={user} ownerId={ownerId} institutionId={institutionId} />;
}

function PDFPreflightWorkspace({ user, ownerId, institutionId }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const queryContext = useMemo(() => contextFromSearch(params), [params]);
  const [sourceContext, setSourceContext] = useState(null);
  const context = sourceContext || queryContext;
  const destinations = useMemo(() => PDF_TARGETS.filter(target => canUsePdfTarget(user, target, institutionId)), [user, institutionId]);
  const [target, setTarget] = useState(() => destinations.some(item => item.id === params.get('target')) ? params.get('target') : destinations[0]?.id || '');
  const [subject, setSubject] = useState(() => normalizePdfSubject(context.subject));
  const [range, setRange] = useState(() => ({ startPage: String(context.startPage || context.range?.startPage || ''), endPage: String(context.endPage || context.range?.endPage || '') }));
  const [file, setFile] = useState(null);
  const [report, setReport] = useState(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const [prepared, setPrepared] = useState(null);
  const [preparedContext, setPreparedContext] = useState(null);
  const [preparedToken, setPreparedToken] = useState('');
  const [partOrigin, setPartOrigin] = useState(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const operation = useRef(null);
  const mounted = useRef(true);
  const sequence = useRef(0);
  const sourceRequests = useRef(new Map());
  const sourceApplied = useRef(new Set());
  const shelfRequests = useRef(new Map());
  const shelfApplied = useRef(new Set());
  const destination = targetForId(target);
  const allowed = Boolean(destination && destinations.some(item => item.id === target));
  const criteria = destination ? getPdfCriteria(target, subject) : null;
  const ready = allowed && canProceed(report, file, { target, subject, ...range, acknowledgeReview: acknowledged });
  const sourceToken = params.get('sourceHandoff');
  const sourceTarget = params.get('target') || '';

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; sequence.current += 1; operation.current?.abort(); }; }, []);
  useEffect(() => {
    if (!ownerId || sourceToken) return;
    const token = rememberedPreparedPdfSet(ownerId, institutionId);
    if (!token || shelfApplied.current.has(token)) return;
    let cancelled = false;
    const run = sequence.current;
    if (!shelfRequests.current.has(token)) shelfRequests.current.set(token, loadPreparedPdfSet({ token, ownerId, institutionId }));
    shelfRequests.current.get(token).then(value => {
      if (cancelled) return;
      shelfApplied.current.add(token);
      if (!cancelled && run === sequence.current && PDF_TARGETS.some(item => item.id === value.target && canUsePdfTarget(user, item, institutionId))) {
        setPrepared(value.prepared); setPreparedToken(token); setPreparedContext({ target: value.target, subject: value.subject });
        setMessage('Your earlier prepared PDF parts are available from this browser. Each chosen part is checked again for the current destination and subject.');
      }
    }).catch(() => { if (!cancelled) rememberPreparedPdfSet(ownerId, institutionId, ''); });
    return () => { cancelled = true; };
  }, [ownerId, institutionId, sourceToken, user]);
  useEffect(() => {
    if (!sourceToken || !ownerId || !PDF_TARGETS.some(item => item.id === sourceTarget && canUsePdfTarget(user, item, institutionId))) return;
    let cancelled = false;
    const run = sequence.current;
    const key = JSON.stringify([sourceToken, sourceTarget, ownerId, institutionId]);
    if (sourceApplied.current.has(key)) return;
    if (!sourceRequests.current.has(key)) sourceRequests.current.set(key, consumePdfHandoff({ token: sourceToken, target: sourceTarget, ownerId, institutionId, purpose: 'check' }));
    sourceRequests.current.get(key).then(value => {
      if (cancelled || run !== sequence.current) return;
      sourceApplied.current.add(key);
      operation.current?.abort(); sequence.current += 1;
      const metadata = value.metadata || {};
      setFile(value.file); setSourceContext(metadata); setTarget(sourceTarget); setSubject(normalizePdfSubject(metadata.subject));
      setRange({ startPage: String(metadata.startPage || metadata.range?.startPage || ''), endPage: String(metadata.endPage || metadata.range?.endPage || '') });
      // Context may have changed since the inline check; always check the received range here.
      setReport(null); setAcknowledged(false); setPrepared(null); setPreparedContext(null); setPreparedToken(''); setPartOrigin(null); setBusy(false); setProgress('');
      setMessage('The selected PDF is ready to check or prepare here. No AI scan has started.');
    }).catch(failure => { if (!cancelled && run === sequence.current) setError(failure.message); });
    return () => { cancelled = true; };
  }, [sourceToken, sourceTarget, ownerId, institutionId, user]);

  function invalidate() { operation.current?.abort(); sequence.current += 1; setReport(null); setAcknowledged(false); setBusy(false); setProgress(''); setError(''); setMessage(''); }
  function clearPrepared() {
    const token = preparedToken;
    if (token) shelfApplied.current.add(token);
    setPrepared(null); setPreparedContext(null); setPreparedToken('');
    rememberPreparedPdfSet(ownerId, institutionId, '');
    if (token) void removePreparedPdfSet({ token, ownerId, institutionId }).catch(() => {});
  }
  async function check(nextFile = file, nextRange = range) {
    if (!allowed || !nextFile) return;
    operation.current?.abort();
    const controller = new AbortController(); operation.current = controller;
    const run = ++sequence.current;
    setBusy(true); setReport(null); setAcknowledged(false); setMessage(''); setError('');
    try {
      const result = await analyzePdf(nextFile, { target, subject, ...nextRange, signal: controller.signal,
        onProgress: value => { if (mounted.current && run === sequence.current) setProgress(value.message); } });
      if (mounted.current && run === sequence.current) setReport(result);
    } catch (failure) { if (failure.name !== 'AbortError' && mounted.current && run === sequence.current) setError(failure.message); }
    finally { if (mounted.current && run === sequence.current) { setBusy(false); setProgress(''); } }
  }
  async function prepareParts() {
    if (!file || !report?.checkCompleted || busy) return;
    operation.current?.abort();
    const controller = new AbortController(); operation.current = controller;
    const run = ++sequence.current;
    const current = () => mounted.current && run === sequence.current && !controller.signal.aborted;
    setBusy(true); setError(''); setMessage('');
    try {
      const result = await splitPdf(file, report, { signal: controller.signal, onProgress: value => { if (current()) setProgress(value.message); } });
      if (!current()) return;
      setPrepared(result); setPreparedContext({ target, subject });
      let saved = '';
      try {
        if (preparedToken) await removePreparedPdfSet({ token: preparedToken, ownerId, institutionId });
        if (!current()) return;
        saved = await savePreparedPdfSet({ prepared: result, target, subject, ownerId, institutionId });
        if (!current()) { void removePreparedPdfSet({ token: saved, ownerId, institutionId }).catch(() => {}); return; }
        rememberPreparedPdfSet(ownerId, institutionId, saved); setPreparedToken(saved);
      } catch { if (current()) { setPreparedToken(''); rememberPreparedPdfSet(ownerId, institutionId, ''); } }
      if (!current()) return;
      const zip = await createSplitZip(result, { signal: controller.signal, onProgress: value => { if (current()) setProgress(value.message); } });
      if (!current()) return;
      downloadPreparedFile(zip);
      setMessage(result.parts.length + ' PDF part(s) prepared. The ZIP download has started; check your browser Downloads.' + (saved ? ' The parts are also retained in this browser for up to one hour.' : ' Browser retention is unavailable, so keep the downloaded ZIP.'));
    } catch (failure) { if (failure.name !== 'AbortError' && current()) setError(failure.message); }
    finally { if (current()) { setBusy(false); setProgress(''); } }
  }
  async function downloadZip() {
    if (!prepared || busy) return;
    operation.current?.abort();
    const controller = new AbortController(); operation.current = controller; setBusy(true); setError('');
    const run = ++sequence.current;
    const current = () => mounted.current && run === sequence.current && !controller.signal.aborted;
    try { const zip = await createSplitZip(prepared, { signal: controller.signal, onProgress: value => { if (current()) setProgress(value.message); } }); if (current()) downloadPreparedFile(zip); }
    catch (failure) { if (failure.name !== 'AbortError' && current()) setError(failure.message); }
    finally { if (current()) { setBusy(false); setProgress(''); } }
  }
  async function choosePart(index) {
    const part = prepared.parts[index];
    const nextRange = { startPage: '1', endPage: String(part.pageCount) };
    setFile(part.file); setPartOrigin({ file: part.file, startPage: part.startPage, endPage: part.endPage, originalFile: prepared.manifest.originalFile, preparedSet: preparedToken }); setRange(nextRange);
    await check(part.file, nextRange);
  }
  async function proceed() {
    if (!ready || busy) return;
    operation.current?.abort();
    const controller = new AbortController(); operation.current = controller;
    const run = ++sequence.current;
    const current = () => mounted.current && run === sequence.current && !controller.signal.aborted;
    setBusy(true); setError('');
    try {
      const part = partOrigin?.file === file ? partOrigin : null;
      const metadata = { ...context, subject: subject === 'Other / mixed' ? normalizePdfSubject(context.subject) === subject ? context.subject || '' : '' : subject,
        range: report.selectedRange, ...report.selectedRange, preflightAcknowledged: acknowledged,
        ...(part ? { sourceRange: { startPage: part.startPage + report.selectedRange.startPage - 1, endPage: part.startPage + report.selectedRange.endPage - 1 }, originalFile: part.originalFile, preparedSet: part.preparedSet, newPaperForPreparedPart: target === 'pyq' } : {}) };
      const token = await putPdfHandoff({ file, target, ownerId, institutionId, metadata, report, acknowledgeReview: acknowledged });
      if (current()) navigate(buildPdfDestinationUrl(target, token, { returnTo: context.returnTo }));
    } catch (failure) { if (current()) { setError(failure.message + ' You can download the PDF and select it manually instead.'); setBusy(false); } }
  }
  function cancel() { sequence.current += 1; operation.current?.abort(); setBusy(false); setProgress(''); setMessage('PDF preparation cancelled. No AI scan was started.'); }

  return <main className="pdf-check-page">
    <header><h1>PDF Check &amp; Prepare</h1><p>Choose where the PDF will be used. Check its size, page range and sample readability before scanning or uploading.</p><p className="pdf-check-muted">The check runs on this device and uses no AI quota. A passed check is an estimate, not a promise that AI will read every question correctly.</p></header>
    {!destinations.length ? <p role="alert" className="pdf-check-alert">Your account does not have access to a PDF destination.</p> : <>
      <fieldset className="pdf-check-panel" disabled={busy}>
        <legend>1. Choose destination and source</legend>
        <div className="pdf-check-grid"><label>Use this PDF in<select value={target} onChange={event => { invalidate(); setTarget(event.target.value); }}><option value="">Choose a tool</option>{destinations.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
          <label>Subject<select value={subject} onChange={event => { invalidate(); setSubject(event.target.value); }}>{PDF_SUBJECTS.map(value => <option key={value}>{value}</option>)}</select></label></div>
        <label>PDF from your device<input type="file" accept=".pdf,application/pdf" onChange={event => { const next = event.target.files?.[0]; if (next) { invalidate(); clearPrepared(); setPartOrigin(null); setFile(next); } }} /></label>
        {file && <p>{file.name} · {megabytes(file.size)}</p>}
        <div className="pdf-check-grid"><label>First page (optional)<input type="number" min="1" step="1" value={range.startPage} onChange={event => { invalidate(); setRange({ ...range, startPage: event.target.value }); }} /></label><label>Last page (optional)<input type="number" min="1" step="1" value={range.endPage} onChange={event => { invalidate(); setRange({ ...range, endPage: event.target.value }); }} /></label></div>
        {criteria && <div className="pdf-check-guidance"><strong>{destination.label}</strong><p>{criteria.maxBytes ? 'Destination file limit: ' + megabytes(criteria.maxBytes) + '.' : 'This manual tool has no configured PDF upload limit.'} Local preparation is limited to 128 MB per source.</p><p>{criteria.managedBatch ? 'Tocho batches book pages internally; keep the whole book when questions and solutions continue across pages.' : criteria.ai ? 'Suggested AI batch: ' + criteria.recommendedPages + ' pages; a clear PDF around 2–5 MB is preferred.' : 'This destination does not scan the PDF with AI.'}</p><p>{criteria.detail} For scans, aim around 300 DPI without blurry compression, shadows or cropped content.</p></div>}
        <button type="button" className="pdf-check-primary" disabled={!file || !allowed} onClick={() => check()}>Check PDF</button>
      </fieldset>
      {busy && <div className="pdf-check-progress" role="status"><p>{progress || 'Preparing the PDF…'}</p><button type="button" onClick={cancel}>Cancel</button></div>}
      {error && <p className="pdf-check-alert" role="alert">{error}</p>}
      {message && <p className="pdf-check-notice" role="status">{message}</p>}
      <PdfCheckResult report={report} />
      {report?.checkCompleted && <section className="pdf-check-panel"><h2>2. Prepare or proceed</h2><p>Splitting preserves visible pages; it does not sharpen blurry scans or increase the provider's daily quota. Check part boundaries before scanning.</p>
        {target === 'pyq' && partOrigin?.file === file && <p className="pdf-check-notice">A prepared part starts a new paper upload. It does not replace the original full-paper PDF attached to an existing PYQ/SQP.</p>}
        {report.status === 'review' && <label className="pdf-check-ack"><input type="checkbox" checked={acknowledged} disabled={busy} onChange={event => setAcknowledged(event.target.checked)} />I reviewed the warnings and the source pages.</label>}
        <div className="pdf-check-actions"><button type="button" disabled={busy} onClick={prepareParts}>Split and download ZIP</button><button type="button" className="pdf-check-primary" disabled={busy || !ready} onClick={proceed}>Proceed to {destination?.label.split(' · ')[0]}</button></div>
        <p className="pdf-check-muted">Proceed transfers the selected PDF to that tool on this browser. It does not start an AI scan or publish anything.</p>
      </section>}
      {prepared && <section className="pdf-check-panel"><h2>Prepared PDFs · {prepared.manifest.originalFile}</h2><p>Prepared for {targetForId(preparedContext?.target)?.label || 'a PDF destination'} · {preparedContext?.subject || 'mixed subjects'}. Each chosen part is checked for the current destination and subject.</p><p>Download the ZIP to your file manager/Downloads, or check and use a part directly. Browser-retained parts expire after one hour.</p>{prepared.warnings.map(value => <p className="pdf-check-muted" key={value}>{value}</p>)}
        <div className="pdf-check-actions"><button type="button" disabled={busy} onClick={downloadZip}>Download all parts as ZIP</button><button type="button" disabled={busy} onClick={clearPrepared}>Clear prepared parts</button></div>
        <ul className="pdf-check-parts">{prepared.parts.map((part, index) => <li key={part.file.name}><div><strong>{part.file.name}</strong><p>Original pages {part.startPage}–{part.endPage} · {megabytes(part.bytes)}</p></div><div className="pdf-check-actions"><button type="button" disabled={busy} onClick={() => choosePart(index)}>Check and use this part</button><button type="button" disabled={busy} onClick={() => downloadPreparedFile(part.file)}>Download PDF</button></div></li>)}</ul>
      </section>}
    </>}
  </main>;
}
