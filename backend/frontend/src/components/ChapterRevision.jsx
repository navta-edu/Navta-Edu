import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { selectedInstitution } from '../utils/institutionAccess';
import { revisionApi } from '../utils/chapterRevisionApi';
import { importFailure, importRecoveryMessage } from '../utils/navtaImport';
import useImportCooldown from '../hooks/useImportCooldown';
import usePdfScanCheck from '../hooks/usePdfScanCheck';
import PdfScanCheck from './PdfScanCheck';
import MathTextField from './MathTextField';
import { PYQText } from './PYQQuestions';
import {
  EMPTY_REVISION, applyRevisionDraft, canEditRevision, canReadRevision, moveRevisionItem,
  revisionCardIndex, revisionContent, revisionFingerprint, revisionIdentity,
  revisionKey, revisionPdfError, revisionRangeError, revisionValidation, parseRevisionRecovery, serializeRevisionRecovery,
} from '../utils/chapterRevision';
import '../chapterRevision.css';

const input = 'revision-input';
const button = 'revision-button';
const renderText = text => <PYQText text={text} />;
const sourceChoices = [
  ['pdf', 'Upload PDF', 'Choose a PDF from your file manager'],
  ['manual', 'Create manually', 'Write your own cards and flowchart steps'],
  ['notes', 'Source notes', 'Create an AI draft from pasted notes'],
];
function RevisionSourcePicker({ mode = '', disabled = false, onChange }) {
  return <div className="revision-source-tabs" aria-label="Revision source">
    {sourceChoices.map(([value, label, description]) => <button key={value} type="button" className={button} aria-label={label} aria-pressed={mode === value} disabled={disabled} onClick={() => onChange?.(value)}><strong>{label}</strong><span className="revision-source-description">{description}</span></button>)}
  </div>;
}
let editorSequence = 0;
function editorDraft(value) {
  const draft = revisionContent(value);
  return {
    cards: draft.cards.map(card => ({ ...card, _key: 'card-' + (++editorSequence) })),
    flowcharts: draft.flowcharts.map(flow => ({ ...flow, _key: 'flow-' + (++editorSequence) })),
  };
}
function storedJob(key) {
  try { return sessionStorage.getItem(key) || ''; } catch { return ''; }
}
function rememberJob(key, value) {
  try { if (value) sessionStorage.setItem(key, value); else sessionStorage.removeItem(key); } catch { /* Storage is optional. */ }
}
function writeRecovery(key, value) {
  try {
    if (!value) sessionStorage.removeItem(key);
    else {
      const raw = serializeRevisionRecovery(value);
      if (!raw) return false;
      sessionStorage.setItem(key, raw);
    }
    return true;
  } catch { return false; }
}
export function RevisionPreview({ cards = [], flowcharts = [], editable = false }) {
  const [requestedIndex, setIndex] = useState(0);
  const [answerCard, setAnswerCard] = useState(null);
  const index = revisionCardIndex(requestedIndex, cards.length);
  if (requestedIndex !== index) setIndex(index);
  const currentCard = cards[index];
  const cardIdentity = currentCard?._key || JSON.stringify(currentCard);
  const flipped = answerCard === cardIdentity;
  function navigate(next) {
    setIndex(revisionCardIndex(next, cards.length));
    setAnswerCard(null);
  }
  return <div className="revision-preview">
    {cards.length > 0 && <section aria-label="Flashcard preview" className="revision-block">
      <h3>{editable ? 'Student preview — flashcards' : 'Flashcards'}</h3>
      <p aria-live="polite" className="revision-muted">Card {index + 1} of {cards.length}</p>
      <button type="button" className="revision-flashcard" aria-label={flipped ? 'Show question' : 'Reveal answer'} aria-pressed={flipped} onClick={() => setAnswerCard(flipped ? null : cardIdentity)}>
        <span className="revision-card-side">{flipped ? 'Answer' : 'Question'}</span>
        <PYQText text={currentCard?.[flipped ? 'back' : 'front'] || ''} />
      </button>
      <div className="revision-actions">
        <button type="button" className={button} disabled={index === 0} onClick={() => navigate(index - 1)}>Previous card</button>
        <button type="button" className={button} onClick={() => setAnswerCard(flipped ? null : cardIdentity)}>{flipped ? 'Show question' : 'Reveal answer'}</button>
        <button type="button" className={button} disabled={index >= cards.length - 1} onClick={() => navigate(index + 1)}>Next card</button>
        <button type="button" className={button} onClick={() => navigate(0)}>Start again</button>
      </div>
    </section>}
    {flowcharts.length > 0 && <section aria-label="Flowchart preview" className="revision-block">
      <h3>{editable ? 'Student preview — flowcharts' : 'Flowcharts'}</h3>
      {flowcharts.map((flow, flowIndex) => <article key={flow._key || flowIndex} className="revision-flow">
        <h4><PYQText text={flow.title} /></h4>
        <ol>{flow.steps.map((step, stepIndex) => <li key={stepIndex}>
          {stepIndex > 0 && <span className="revision-flow-arrow" aria-hidden="true">↓</span>}
          <div className="revision-flow-step"><span className="revision-step-number">Step {stepIndex + 1}</span><PYQText text={step} /></div>
        </li>)}</ol>
      </article>)}
    </section>}
  </div>;
}

export function RevisionDraftEditor({ draft, onChange, disabled = false }) {
  const { cards, flowcharts } = draft;
  const updateCard = (index, field, value) => onChange({ ...draft, cards: cards.map((card, item) => item === index ? { ...card, [field]: value } : card) });
  const updateFlow = (index, field, value) => onChange({ ...draft, flowcharts: flowcharts.map((flow, item) => item === index ? { ...flow, [field]: value } : flow) });
  return <fieldset disabled={disabled} className="revision-editor">
    <section className="revision-block">
      <h3>Flashcards <span className="revision-muted">({cards.length}/100)</span></h3>
      <p className="revision-muted">Write a short question on the front and its answer on the back.</p>
      {cards.map((card, index) => <article key={card._key || index} className="revision-editor-item">
        <label>Card {index + 1} — question<MathTextField className={input} renderText={renderText} rows={2} maxLength={2000} value={card.front} onChange={event => updateCard(index, 'front', event.target.value)} /></label>
        <label>Answer<MathTextField className={input} renderText={renderText} rows={3} maxLength={6000} value={card.back} onChange={event => updateCard(index, 'back', event.target.value)} /></label>
        <div className="revision-actions">
          <button type="button" className={button} disabled={index === 0} aria-label={'Move card ' + (index + 1) + ' up'} onClick={() => onChange({ ...draft, cards: moveRevisionItem(cards, index, index - 1) })}>↑ Up</button>
          <button type="button" className={button} disabled={index === cards.length - 1} aria-label={'Move card ' + (index + 1) + ' down'} onClick={() => onChange({ ...draft, cards: moveRevisionItem(cards, index, index + 1) })}>↓ Down</button>
          <button type="button" className={button} onClick={() => onChange({ ...draft, cards: cards.filter((_, item) => item !== index) })}>Remove card {index + 1}</button>
        </div>
      </article>)}
      <button type="button" className={button} disabled={cards.length >= 100} onClick={() => onChange({ ...draft, cards: [...cards, { front: '', back: '', _key: 'card-' + (++editorSequence) }] })}>+ Add flashcard</button>
    </section>
    <section className="revision-block">
      <h3>Flowcharts <span className="revision-muted">({flowcharts.length}/15)</span></h3>
      <p className="revision-muted">Add one idea per step. Use the arrows to change the order.</p>
      {flowcharts.map((flow, index) => <article key={flow._key || index} className="revision-editor-item">
        <label>Flowchart {index + 1} — title<MathTextField multiline={false} className={input} renderText={renderText} maxLength={200} value={flow.title} onChange={event => updateFlow(index, 'title', event.target.value)} /></label>
        <ol className="revision-step-editor">{flow.steps.map((step, stepIndex) => <li key={stepIndex}>
          <label>Step {stepIndex + 1}<MathTextField className={input} renderText={renderText} rows={2} maxLength={2000} value={step} onChange={event => updateFlow(index, 'steps', flow.steps.map((item, itemIndex) => itemIndex === stepIndex ? event.target.value : item))} /></label>
          <div className="revision-actions">
            <button type="button" className={button} disabled={stepIndex === 0} aria-label={'Move step ' + (stepIndex + 1) + ' up in flowchart ' + (index + 1)} onClick={() => updateFlow(index, 'steps', moveRevisionItem(flow.steps, stepIndex, stepIndex - 1))}>↑ Up</button>
            <button type="button" className={button} disabled={stepIndex === flow.steps.length - 1} aria-label={'Move step ' + (stepIndex + 1) + ' down in flowchart ' + (index + 1)} onClick={() => updateFlow(index, 'steps', moveRevisionItem(flow.steps, stepIndex, stepIndex + 1))}>↓ Down</button>
            <button type="button" className={button} disabled={flow.steps.length <= 2} aria-label={'Remove step ' + (stepIndex + 1) + ' from flowchart ' + (index + 1)} onClick={() => updateFlow(index, 'steps', flow.steps.filter((_, item) => item !== stepIndex))}>Remove step</button>
          </div>
        </li>)}</ol>
        <div className="revision-actions">
          <button type="button" className={button} disabled={flow.steps.length >= 30} onClick={() => updateFlow(index, 'steps', [...flow.steps, ''])}>+ Add step</button>
          <button type="button" className={button} onClick={() => onChange({ ...draft, flowcharts: flowcharts.filter((_, item) => item !== index) })}>Remove flowchart {index + 1}</button>
        </div>
      </article>)}
      <button type="button" className={button} disabled={flowcharts.length >= 15} onClick={() => onChange({ ...draft, flowcharts: [...flowcharts, { title: '', steps: ['', ''], _key: 'flow-' + (++editorSequence) }] })}>+ Add flowchart</button>
    </section>
  </fieldset>;
}

function DocumentSummary({ info }) {
  if (!info) return null;
  return <div className="revision-document" role="note">
    {info.fileName && <p><strong>{info.fileName}</strong></p>}
    <p>{info.scannedPages ?? info.renderedPages ?? 0} pages processed{info.totalPages ? ' of ' + info.totalPages : ''}{info.startPage ? ' · selected from page ' + info.startPage : ''}{info.endPage ? ' to ' + info.endPage : ''}.</p>
    {info.partial && <p role="alert">Scan stopped early. The recovered draft is kept. {importFailure(info.interruption || {}).message}</p>}
    {info.truncated && <p>Only the first 12 selected pages were imported. Select the remaining page range for another draft.</p>}
    {info.failedPages?.length > 0 && <p>Pages not imported: {info.failedPages.join(', ')}. Check these pages in the PDF before publishing.</p>}
    {info.contentTruncated && <p>The draft reached its content limit. Review the PDF for material that was not included.</p>}
  </div>;
}

function ChapterRevisionContent({ subject, classLevel, exam, chapter, editable = false, scope = '', onDirtyChange, showEmpty = false, preparedFile = null, preparedRange }) {
  const identity = useMemo(() => revisionIdentity({ subject, classLevel, exam, chapter }), [subject, classLevel, exam, chapter]);
  const valid = Object.values(identity).every(Boolean);
  const storageKey = 'navta-revision-import-' + revisionKey(identity, scope);
  const recoveryKey = 'navta-revision-draft-' + revisionKey(identity, scope);
  const [resource, setResource] = useState(null);
  const [draft, setDraft] = useState(() => editorDraft(EMPTY_REVISION));
  const [baseline, setBaseline] = useState(() => revisionFingerprint(EMPTY_REVISION));
  const [loading, setLoading] = useState(true);
  const [loadNonce, setLoadNonce] = useState(0);
  const [requestBusy, setRequestBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [mode, setMode] = useState('pdf');
  const [source, setSource] = useState('');
  const [file, setFile] = useState(preparedFile);
  const [range, setRange] = useState(preparedRange || { startPage: '', endPage: '' });
  const [output, setOutput] = useState('both');
  const [sourceDirty, setSourceDirty] = useState(Boolean(preparedFile));
  const [reviewOpen, setReviewOpen] = useState(false);
  const [jobId, setJobId] = useState(() => editable ? storedJob(storageKey) : '');
  const [job, setJob] = useState(null);
  const [pollNonce, setPollNonce] = useState(0);
  const [pollPaused, setPollPaused] = useState(false);
  const [recovery, setRecovery] = useState(() => editable ? parseRevisionRecovery(storedJob(recoveryKey)) : null);
  const [recoveryUnavailable, setRecoveryUnavailable] = useState(false);
  const [restoredFileName, setRestoredFileName] = useState('');
  const { retrySeconds, beginCooldown } = useImportCooldown();
  const pdfCheck = usePdfScanCheck(editable && valid ? file : null, { target: 'revision', subject, ...range });
  const mounted = useRef(true);
  const operation = useRef(null);
  const appliedJob = useRef('');
  const contentDirty = revisionFingerprint(draft) !== baseline;
  const activeJob = Boolean(jobId) && !['completed', 'failed'].includes(job?.status);
  const busy = requestBusy || activeJob;
  const dirty = editable && (contentDirty || sourceDirty || activeJob);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; operation.current?.abort(); };
  }, []);
  useEffect(() => {
    onDirtyChange?.(dirty);
    return () => onDirtyChange?.(false);
  }, [dirty, onDirtyChange]);
  useEffect(() => {
    if (!dirty) return;
    const warn = event => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  useEffect(() => {
    if (!editable || !valid || loading || recovery) return;
    const stored = writeRecovery(recoveryKey, dirty ? {
      draft, source, range, output, mode, sourceDirty,
      fileName: file?.name || restoredFileName, revision: resource?.revision || 0,
    } : null);
    setRecoveryUnavailable(!stored);
  }, [editable, valid, loading, recovery, dirty, recoveryKey, draft, source, range, output, mode, sourceDirty, file, restoredFileName, resource?.revision]);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(''); setMessage('');
    if (!valid) { setLoading(false); return () => controller.abort(); }
    revisionApi((editable ? '/admin?' : '/?') + new URLSearchParams(identity), { signal: controller.signal }).then(data => {
      if (controller.signal.aborted) return;
      const next = editorDraft(data.resource || EMPTY_REVISION);
      setResource(data.resource); setDraft(next); setBaseline(revisionFingerprint(next));
      setReviewOpen(Boolean(next.cards.length || next.flowcharts.length));
    }).catch(failure => { if (!controller.signal.aborted) setError(failure.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [identity, editable, valid, loadNonce]);

  useEffect(() => {
    if (!jobId || loading || !editable || recovery) return;
    const controller = new AbortController();
    let timer;
    async function poll() {
      try {
        const data = await revisionApi('/import-jobs/' + encodeURIComponent(jobId), { signal: controller.signal });
        if (controller.signal.aborted) return;
        setPollPaused(false);
        if (revisionKey(data.key) !== revisionKey(identity)) throw new Error('This import belongs to another chapter. Reload this chapter to continue.');
        setJob(data);
        if (data.status === 'completed') {
          if (appliedJob.current !== jobId) {
            appliedJob.current = jobId;
            setDraft(current => editorDraft(applyRevisionDraft(current, data.draft, data.output)));
            setSourceDirty(false); setReviewOpen(true); setError('');
            setMessage('Draft ready. Check the facts, formulas and step order, then save a draft or publish.');
          }
          return;
        }
        if (data.status === 'failed') {
          const failure = importFailure(data.error || data, { terminal: true });
          setError(importRecoveryMessage(failure, Boolean(file || source)));
          beginCooldown(failure.retryable ? failure.retryAfter : 0);
          return;
        }
        timer = setTimeout(poll, 1500);
      } catch (failure) {
        if (controller.signal.aborted) return;
        if ([400, 401, 403, 404, 410].includes(failure.status)) {
          rememberJob(storageKey, ''); setJobId(''); setJob({ status: 'failed' });
          setError(failure.status === 404 || failure.status === 410 ? 'This import is no longer available. Your current material is kept. Choose the source again to create a new draft.' : failure.message);
          return;
        }
        const normalized = importFailure(failure);
        beginCooldown(normalized.retryable ? normalized.retryAfter : 0);
        setPollPaused(true);
        setError('The import status could not be checked. Your current draft and selected source are kept. Check the same import again.');
      }
    }
    poll();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [jobId, loading, editable, pollNonce, identity, beginCooldown, file, source, storageKey, recovery]);

  async function startImport() {
    if (operation.current || busy || retrySeconds > 0) return;
    if (mode === 'pdf' && !pdfCheck.approved) { setError(pdfCheck.message); return; }
    const validation = mode === 'pdf' ? revisionPdfError(file) || revisionRangeError(range) : source.length > 30000 ? 'Use up to 30,000 characters of source notes.' : '';
    if (validation) { setError(validation); return; }
    if (contentDirty && (draft.cards.length || draft.flowcharts.length) && !window.confirm('Replace unsaved revision material with a new draft? Your saved version stays unchanged until you save again.')) return;
    const controller = new AbortController();
    operation.current = controller; setRequestBusy(true); setError(''); setMessage('');
    try {
      let body;
      if (mode === 'pdf') {
        body = new FormData();
        body.append('file', file);
        Object.entries({ ...identity, output, ...range }).forEach(([key, value]) => { if (value !== '') body.append(key, value); });
      } else body = JSON.stringify({ ...identity, source, output });
      const data = await revisionApi(mode === 'pdf' ? '/import-pdf' : '/generate', { method: 'POST', body, signal: controller.signal });
      if (!mounted.current || controller.signal.aborted) return;
      rememberJob(storageKey, data.jobId); setJob(data); setJobId(data.jobId); setPollNonce(value => value + 1);
      setMessage('Import started. You can follow its progress below.');
    } catch (failure) {
      if (!mounted.current || controller.signal.aborted) return;
      if (failure.jobId && revisionKey(failure.key) === revisionKey(identity)) {
        rememberJob(storageKey, failure.jobId); setJob({ ...failure, status: 'processing' }); setJobId(failure.jobId); setPollNonce(value => value + 1);
        setMessage('Your existing import is still running. Checking its progress.');
      } else {
        const normalized = importFailure(failure);
        setError(importRecoveryMessage(normalized, Boolean(file || source)));
        beginCooldown(normalized.retryable ? normalized.retryAfter : 0);
      }
    } finally {
      operation.current = null;
      if (mounted.current) setRequestBusy(false);
    }
  }
  async function save(published) {
    if (operation.current || busy) return;
    const validation = revisionValidation(draft, published);
    if (validation) { setError(validation); return; }
    const controller = new AbortController();
    operation.current = controller; setRequestBusy(true); setError(''); setMessage('');
    try {
      const data = await revisionApi('/', { method: 'PUT', body: JSON.stringify({ ...identity, ...revisionContent(draft), published, revision: resource?.revision || 0 }), signal: controller.signal });
      if (!mounted.current || controller.signal.aborted) return;
      const next = editorDraft(data.resource);
      setResource(data.resource); setDraft(next); setBaseline(revisionFingerprint(next)); setSourceDirty(false);
      writeRecovery(recoveryKey, null); setRestoredFileName('');
      rememberJob(storageKey, ''); setJobId(''); setJob(null);
      setMessage(published ? 'Published. Students can now use this chapter revision.' : 'Draft saved. Students cannot see this draft.');
    } catch (failure) { if (mounted.current && !controller.signal.aborted) setError(failure.message); }
    finally { operation.current = null; if (mounted.current) setRequestBusy(false); }
  }
  function reload() {
    if (dirty && !window.confirm('Discard unsaved changes and reload the saved chapter?')) return;
    rememberJob(storageKey, ''); setJobId(''); setJob(null); setSourceDirty(false);
    writeRecovery(recoveryKey, null); setRecovery(null); setRestoredFileName('');
    setFile(null); setSource(''); setLoadNonce(value => value + 1);
  }
  function restoreRecovery() {
    setDraft(editorDraft(recovery.draft)); setSource(recovery.source); setRange(recovery.range);
    setOutput(recovery.output); setMode(recovery.mode); setSourceDirty(recovery.sourceDirty);
    setRestoredFileName(recovery.fileName); setReviewOpen(true);
    setMessage('Unsaved edits restored. Review them before saving.' + (recovery.fileName ? ' Reselect ' + recovery.fileName + ' if you want to import it again.' : ''));
    setRecovery(null);
  }
  function discardRecovery() {
    writeRecovery(recoveryKey, null); rememberJob(storageKey, '');
    setRecovery(null); setJobId(''); setJob(null);
  }
  if (!valid) return editable ? <section className="chapter-revision"><h2>2. Create revision material</h2><p className="revision-muted">Choose the subject, preparation, class and chapter above to enable these options.</p><RevisionSourcePicker disabled /><p className="revision-muted">Manual creation works without AI credits.</p></section> : null;
  if (loading) return <p role="status" className="revision-empty">Loading chapter revision…</p>;
  if (!editable && !draft.cards.length && !draft.flowcharts.length && !error) return showEmpty ? <p className="revision-empty">No published flashcards or flowcharts for this chapter yet. Choose another chapter.</p> : null;
  return <section className="chapter-revision" data-unsaved={dirty ? 'true' : undefined}>
    <header><h2>{editable ? '2. Create revision material' : 'Chapter flashcards and flowcharts'}</h2><p className="revision-muted">{chapter} · {classLevel} · {exam}{editable ? resource?.published ? ' · Published' : ' · Draft' : ''}</p></header>
    {editable && recovery && <div className="revision-notice" role="status">
      <strong>Unsaved edits are available from this browser session.</strong>
      <p>{recovery.revision !== (resource?.revision || 0) ? 'The saved chapter has changed since these edits. Restore only if you want to review this older local draft; the newer saved version stays unchanged until you save.' : 'Restore your work from before you left this chapter, or keep the saved version.'}</p>
      <div className="revision-actions"><button type="button" className={button} onClick={restoreRecovery}>Restore unsaved edits</button><button type="button" className={button} onClick={discardRecovery}>Keep saved version</button></div>
    </div>}
    {error && <div className="revision-error" role="alert"><p>{error}</p>{pollPaused && <button type="button" className={button} disabled={retrySeconds > 0} onClick={() => { setError(''); setPollPaused(false); setPollNonce(value => value + 1); }}>{retrySeconds > 0 ? 'Retry in ' + retrySeconds + 's' : 'Check import again'}</button>}{!activeJob && <button type="button" className={button} disabled={requestBusy} onClick={reload}>Reload saved version</button>}</div>}
    {message && <p role="status" className="revision-notice">{message}</p>}
    {editable && !recovery && <>
      <p className="revision-muted">Upload a PDF from your device or create the material yourself. Imported material stays private until you publish it.</p>
      <RevisionSourcePicker mode={mode} disabled={busy} onChange={value => { setMode(value); setError(''); if (value === 'manual') setReviewOpen(true); }} />
      {mode === 'manual' && <p className="revision-notice">No AI is needed. Use “+ Add flashcard” for a question and answer, or “+ Add flowchart” for a title and its steps. Then save a draft or publish.</p>}
      {mode !== 'manual' && <fieldset disabled={busy} className="revision-source">
        {mode === 'pdf' ? <>
          <label>PDF from your device<input key={loadNonce} className={input} type="file" accept=".pdf,application/pdf" onChange={event => {
            const next = event.target.files?.[0];
            if (!next) return;
            const validation = revisionPdfError(next);
            if (validation) { setError(validation); event.target.value = ''; return; }
            setFile(next); setRestoredFileName(''); setSourceDirty(true); setError('');
          }} /></label>
          {file && <p className="revision-muted">Selected: {file.name} · {(file.size / 1024 / 1024).toFixed(1)} MB</p>}
          {!file && restoredFileName && <p className="revision-muted">Previously selected: {restoredFileName}. Choose it again to start another import.</p>}
          <p className="revision-muted">PDF up to 10 MB. Import up to 12 selected pages at a time, including scanned PDFs. The draft shows any skipped pages.</p>
          <div className="revision-grid">
            <label>First page (optional)<input className={input} type="number" min="1" step="1" value={range.startPage} onChange={event => { setRange({ ...range, startPage: event.target.value }); setSourceDirty(true); }} /></label>
            <label>Last page (optional)<input className={input} type="number" min="1" step="1" value={range.endPage} onChange={event => { setRange({ ...range, endPage: event.target.value }); setSourceDirty(true); }} /></label>
          </div>
        </> : <label>Source notes (optional)<MathTextField renderText={renderText} className={input} rows={6} maxLength={30000} value={source} onChange={event => { setSource(event.target.value); setSourceDirty(true); }} /><span className="revision-muted">Up to 30,000 characters. Leave empty to draft from the selected chapter.</span></label>}
        <label>Create<select className={input} value={output} onChange={event => { setOutput(event.target.value); setSourceDirty(true); }}><option value="both">Flashcards and flowcharts</option><option value="cards">Flashcards only</option><option value="flowcharts">Flowcharts only</option></select></label>
        {mode === 'pdf' && <PdfScanCheck file={file} target="revision" subject={subject} check={pdfCheck} metadata={{ ...identity, range }} disabled={busy || contentDirty} />}
        <button type="button" className={button + ' revision-primary'} disabled={busy || retrySeconds > 0 || mode === 'pdf' && (!file || !pdfCheck.approved)} onClick={startImport}>{retrySeconds > 0 ? 'Retry in ' + retrySeconds + 's' : mode === 'pdf' ? job?.status === 'failed' ? 'Retry PDF import' : 'Create draft from PDF' : job?.status === 'failed' ? 'Retry chapter draft' : 'Generate chapter draft'}</button>
      </fieldset>}
      {(activeJob || job) && <section className="revision-job" aria-label="Import progress" aria-live="polite">
        <strong>{activeJob ? 'Creating your draft…' : job?.status === 'completed' ? job?.documentInfo?.partial ? 'Partial import — review recovered material' : 'Import complete — review before saving' : 'Import needs attention'}</strong>
        {job?.progress?.message && <p>{job.progress.message}</p>}
        {pollPaused && <p>The source is retained. Use “Check import again” to resume checking this import.</p>}
        <DocumentSummary info={job?.documentInfo} />
      </section>}
      {(reviewOpen || draft.cards.length > 0 || draft.flowcharts.length > 0) && <section className="revision-review">
        <h2>3. Review and save</h2><p className="revision-muted">Check every answer and process against your source. Formulas are shown as students will see them.</p>
        {contentDirty && <p className="revision-unsaved">{recoveryUnavailable ? 'Unsaved changes. Browser backup is unavailable; save a draft before leaving.' : 'Unsaved changes · kept in this browser session until you save.'}</p>}
        <RevisionDraftEditor draft={draft} onChange={setDraft} disabled={busy} />
        <div className="revision-actions revision-save">
          <button type="button" className={button} disabled={busy} onClick={() => save(false)}>{resource?.published ? 'Save draft (unpublish)' : 'Save draft'}</button>
          <button type="button" className={button + ' revision-primary'} disabled={busy} onClick={() => save(true)}>Publish chapter revision</button>
        </div>
      </section>}
      {requestBusy && <p role="status">Saving your request…</p>}
    </>}
    <RevisionPreview cards={draft.cards} flowcharts={draft.flowcharts} editable={editable} />
  </section>;
}

export default function ChapterRevision(props) {
  const { user } = useAuth();
  const editable = Boolean(props.editable);
  if (editable && !canEditRevision(user)) return <p className="revision-empty">You need learning-content permission to manage chapter revision.</p>;
  if (!editable && !canReadRevision(user)) return null;
  const selected = typeof sessionStorage === 'undefined' ? '' : selectedInstitution();
  const institution = user?.role === 'admin' ? selected : String(user?.institution?._id || user?.institution || '');
  const scope = institution + ':' + String(user?._id || user?.id || '');
  return <ChapterRevisionContent key={revisionKey(props, scope)} {...props} editable={editable} scope={scope} />;
}
