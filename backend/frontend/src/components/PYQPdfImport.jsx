import { useEffect, useRef, useState } from "react";
import { getAuthenticatedHeaders } from "../utils/portalTest";
import { PYQQuestionBody, PYQText } from "./PYQQuestions";
import MathTextField from './MathTextField';
import { uploadPaperPdf } from '../utils/pyqFiles';
import { useAuth } from '../context/AuthContext';
import { COMBINED_SENIOR_CLASS } from '../utils/preparationScope';
import { importFailure, importRecoveryMessage } from '../utils/navtaImport';
import useImportCooldown from '../hooks/useImportCooldown';
import usePdfScanCheck from '../hooks/usePdfScanCheck';
import PdfScanCheck from './PdfScanCheck';
import QuestionAttachments from './QuestionAttachments';
import MatchColumnsEditor from './MatchColumnsEditor';
import { reviewQuestion, changeReviewType, pyqReviewError, serializeReview, savedPaperCopies } from '../utils/pyqReview';
import useReviewDraft, { ReviewDraftBar } from '../hooks/useReviewDraft';
import { uploadReviewImage } from '../utils/scanReview';
import { selectedInstitution } from '../utils/institutionAccess';

const field = "w-full rounded-lg border border-slate-300 bg-transparent p-2 text-sm dark:border-slate-600";
const button = "rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold disabled:opacity-50 dark:border-slate-600";
const renderQuestionText = text => <PYQText text={text} />;
async function request(path, options = {}) {
  const response = await fetch("/api/" + path, { ...options, headers: getAuthenticatedHeaders(
    options.body && !(options.body instanceof FormData) ? { "Content-Type": "application/json" } : {}) });
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.message || "The PDF import could not be completed."), { status: response.status });
  return data;
}

export default function PYQPdfImport({ metadata: form, startEditing = false, onClose, onRetained, subjectName, chapterName = "", paperId, hasSavedFile = false, onSaved, onBusy, preparedFile = null, preparedRange = null }) {
  const { user } = useAuth();
  const canAddToBank = Boolean(user?.isMainAdmin || user?.permissions?.includes('questions.manage'));
  const [file, setFile] = useState(preparedFile);
  const [retainedScanFile, setRetainedScanFile] = useState(null);
  const [loadingSaved, setLoadingSaved] = useState(false);
  const [range, setRange] = useState(preparedRange || { startPage: "", endPage: "" });
  const scanFile = file || retainedScanFile;
  const pdfCheck = usePdfScanCheck(scanFile, { target: 'pyq', subject: subjectName, ...range });
  const [classLevel, setClassLevel] = useState("");
  const ownerId = String(user?._id || user?.id || '');
  const institutionId = selectedInstitution();
  const [retainedPaperId, setRetainedPaperId] = useState(paperId || '');
  const [hasRetainedFile, setHasRetainedFile] = useState(hasSavedFile);
  const [savedPaper, setSavedPaper] = useState(null);
  const metadata = savedPaper?.metadata && !file ? savedPaper.metadata : form;
  const [addToBank, setAddToBank] = useState(canAddToBank);
  const [bankStatus, setBankStatus] = useState("draft");
  const [jobId, setJobId] = useState('');
  const [processing, setProcessing] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanTerminal, setScanTerminal] = useState(false);
  const { retrySeconds, beginCooldown } = useImportCooldown();
  const [saving, setSaving] = useState(false);
  const [version, setVersion] = useState(null);
  const [questions, setQuestions] = useState([]);
  const [mode, setMode] = useState('');
  const [cursor, setCursor] = useState(0);
  const [removedIds, setRemovedIds] = useState([]);
  const [expired, setExpired] = useState(false);
  const autoOpen = useRef(startEditing);
  const uploadCache = useRef(new WeakMap());
  const [info, setInfo] = useState(null);
  const [dropped, setDropped] = useState([]);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  const busy = processing || scanning || saving || loadingSaved;
  const fullPaper = metadata.paperScope === 'full';
  const competitive = /\b(neet|jee)\b/i.test(metadata.examAuthority || metadata.examName || '');
  const questionSubjects = /\bneet\b/i.test(metadata.examAuthority || metadata.examName || '') ? ['Physics', 'Chemistry', 'Biology'] : ['Physics', 'Chemistry', 'Maths'];
  const draft = useReviewDraft({
    ownerId, institutionId, scope: retainedPaperId ? 'pyq:' + retainedPaperId : '',
    value: { title: metadata.title, version, mode, questions, cursor, removedIds, jobId, scanTerminal, info, dropped, range, classLevel, addToBank, bankStatus },
    active: !!retainedPaperId && !!mode && version !== null,
    async onRestore(state) {
      if (!savedPaper || savedPaper.version !== state.version) throw new Error('This paper changed after the draft was saved. The draft has been kept. Open the latest paper before making changes.');
      setMode(state.mode); setQuestions(state.questions); setCursor(state.cursor);
      setRemovedIds(state.removedIds); setJobId(state.jobId); setScanTerminal(state.scanTerminal);
      setInfo(state.info); setDropped(state.dropped); setRange(state.range); setClassLevel(state.classLevel);
      setAddToBank(canAddToBank && state.addToBank); setBankStatus(state.bankStatus);
      setScanning(!!state.jobId && !state.scanTerminal);
      autoOpen.current = false; setError(''); setMessage('Draft restored. Check the paper before saving your changes.');
    },
  });
  const pending = !!draft.pending;
  const working = mode === 'edit' || mode === 'manual' || mode === 'scan' && scanTerminal;
  const selected = questions.filter(row => row.include);
  const defaults = {
    subject: fullPaper ? '' : subjectName, chapter: chapterName,
    classLevel: metadata.classLevel === COMBINED_SENIOR_CLASS ? '' : metadata.classLevel || classLevel,
  };

  useEffect(() => {
    onBusy(busy || !!mode);
    return () => onBusy(false);
  }, [busy, mode, onBusy]);

  useEffect(() => {
    if (!retainedPaperId) return;
    const controller = new AbortController();
    request('admin/pyqs/' + retainedPaperId + '/questions', { signal: controller.signal })
      .then(data => {
        if (!controller.signal.aborted) {
          setSavedPaper(data);
          setVersion(current => current ?? data.version);
        }
      })
      .catch(failure => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [retainedPaperId]);

  function editSaved() {
    if (!savedPaper || busy || mode || pending) return;
    autoOpen.current = false;
    setQuestions(savedPaper.questions.map(row => reviewQuestion(row)));
    setCursor(0); setVersion(savedPaper.version); setRemovedIds([]); setError(''); setMode('edit');
  }

  useEffect(() => {
    if (autoOpen.current && draft.ready && savedPaper && !pending && !mode) editSaved();
  }, [draft.ready, savedPaper, pending, mode]);


  useEffect(() => {
    if (!jobId || !scanning) return;
    let stopped = false;
    let timer;
    let failures = 0;
    const poll = async () => {
      try {
        const data = await request(`navta-test/import/jobs/${jobId}`);
        if (stopped) return;
        failures = 0;
        setMessage(data.message || "Scanning PDF…");
        if (data.status === "failed") throw importFailure(data, { terminal: true });
        if (data.status === "completed") {
          setScanTerminal(true);
          setMode('scan');
          setQuestions((data.acceptedQuestions || []).map(question => reviewQuestion(question, defaults)));
          setCursor(0);
          setInfo(data.documentInfo);
          setDropped(data.droppedQuestions || []);
          setScanning(false);
          return;
        }
      } catch (failure) {
        if (stopped) return;
        failures++;
        if (failure.terminal || failures >= 3) {
          if (failure.terminal) setScanTerminal(true);
          if (failure.status === 404) setExpired(true);
          const normalized = importFailure(failure);
          beginCooldown(normalized.retryable ? normalized.retryAfter : 0);
          setError(importRecoveryMessage(failure) + (failure.terminal ? " The saved PDF is still available." : " Recheck the scan to continue polling without starting another job."));
          setScanning(false);
          return;
        }
      }
      if (!stopped) timer = setTimeout(poll, 2500);
    };
    void poll();
    return () => { stopped = true; clearTimeout(timer); };
  }, [jobId, scanning, chapterName, metadata.classLevel, classLevel, beginCooldown]);

  async function loadSavedPdf() {
    if (busy || !retainedPaperId) return;
    setLoadingSaved(true); setError('');
    try {
      const response = await fetch(`/api/content/pyqs/${retainedPaperId}/file`, { headers: getAuthenticatedHeaders() });
      if (!response.ok) throw new Error('The saved PDF could not be loaded for checking.');
      const blob = await response.blob();
      setRetainedScanFile(new File([blob], 'saved-paper.pdf', { type: 'application/pdf' }));
    } catch (failure) { setError(failure.message); }
    finally { setLoadingSaved(false); }
  }

  async function scan() {
    if (inFlight.current || retrySeconds > 0 || mode || pending) return;
    setError("");
    if (jobId && !scanTerminal) {
      setError("Recheck the existing scan before starting another analysis."); return;
    }
    if (!scanFile || !pdfCheck.approved) { setError(pdfCheck.message || 'Load and check the PDF before scanning.'); return; }
    if ((!file && !hasRetainedFile) || file && (!/\.pdf$/i.test(file.name) || !file.size || file.size > 10 * 1024 * 1024)) {
      setError("Choose a PDF up to 10 MB."); return;
    }
    if ((!fullPaper && !metadata.subjectId) || !metadata.title.trim() || !metadata.examName.trim() || !metadata.year) {
      setError("Fill in the paper title, examination source, year, class and subject for subject-wise papers."); return;
    }
    if ((!retainedPaperId || file) && (!metadata.classLevel || metadata.paperKind === 'unclassified')) {
      setError('Choose the paper class and mark it as an actual PYQ, SQP or practice paper.'); return;
    }
    if (Object.values(range).some(value => value && !/^[1-9]\d*$/.test(value)) ||
        (range.startPage && range.endPage && Number(range.endPage) < Number(range.startPage))) {
      setError("Enter a valid first and last page."); return;
    }
    if (questions.length || dropped.length) {
      setError('Save the recovered questions or clear this scan review before starting another scan. Your review and its original PDF are kept.');
      return;
    }
    inFlight.current = true; setProcessing(true); setMessage("");
    try {
      let id = retainedPaperId;
      if (file) {
        if (id && version === null) throw new Error("Wait for the paper to load before replacing its PDF.");
        const uploaded = await uploadPaperPdf(file, metadata, id, version);
        id = uploaded.id; setRetainedPaperId(id); setVersion(uploaded.version); setHasRetainedFile(true); setRetainedScanFile(file); setFile(null);
        onRetained?.();
      }
      const data = await request("admin/pyqs/" + id + "/scan", { method: "POST", body: JSON.stringify({ ...range, classLevel }) });
      setMode('scan');
      setJobId(data.jobId); if (Number.isInteger(data.version)) setVersion(data.version); setScanTerminal(false); setScanning(true);
    } catch (failure) { setError(failure.message); } finally { inFlight.current = false; setProcessing(false); }
  }

  function change(patch) {
    setQuestions(current => current.map((row, i) => i === cursor ? { ...row, ...patch } : row));
    setError('');
  }

  function addQuestion() {
    setQuestions(current => [...current, reviewQuestion({}, defaults)]);
    setCursor(questions.length);
    setError('');
  }

  function removeQuestion() {
    const row = questions[cursor];
    if (!window.confirm('Delete question ' + (cursor + 1) + ' from this review? Changes take effect when you save.')) return;
    if (row._id) setRemovedIds(current => [...current, row._id]);
    setQuestions(current => current.filter((_, i) => i !== cursor));
    setCursor(Math.max(0, Math.min(cursor, questions.length - 2)));
    setError('');
  }

  const copies = mode === 'edit' ? savedPaperCopies(questions) : [];
  function removeCopies() {
    const ids = new Set(copies.map(copy => copy.id));
    const kept = questions.filter(q => !ids.has(q._id));
    const selectedId = questions[cursor]?.reviewId;
    setRemovedIds(current => [...current, ...ids]);
    setQuestions(kept);
    setCursor(Math.max(0, kept.findIndex(q => q.reviewId === selectedId)));
    setError('');
    setMessage('Copies removed from this draft. Save paper changes to confirm or discard the draft to cancel.');
  }

  function reset() {
    setQuestions([]); setJobId(''); setInfo(null); setDropped([]); setError(''); setMessage('');
    setScanTerminal(false); setMode(''); setCursor(0); setRemovedIds([]); setExpired(false);
    draft.discard();
  }

  async function save() {
    if (inFlight.current || busy || pending || !retainedPaperId || version === null) return;
    if ((!selected.length && !(mode === 'edit' && removedIds.length)) || selected.length > 200) return setError('Choose up to 200 questions to save.');
    const copy = mode === 'scan' && canAddToBank && addToBank;
    for (const row of selected) {
      const reason = pyqReviewError(row, copy) ||
        (fullPaper && !questionSubjects.includes(row.subject) && 'Select the question subject.') ||
        (copy && (!row.classLevel || !row.chapter?.trim()) && 'Choose an individual class and chapter for the Question Bank.');
      if (reason) {
        const index = questions.indexOf(row);
        setCursor(index);
        return setError('Question ' + (index + 1) + ' · ' + reason);
      }
    }
    if (removedIds.length && !window.confirm('Remove ' + removedIds.length + ' saved question(s) from this paper? The original PDF and separate Question Bank copies will stay unchanged.')) return;
    inFlight.current = true;
    setSaving(true);
    setError('');
    try {
      const rows = await serializeReview(selected, file => uploadReviewImage(file, '/api/admin/pyqs/review-image'), uploadCache.current);
      const data = mode === 'scan'
        ? await request('admin/pyqs/import', { method: 'POST', body: JSON.stringify({
            ...metadata, jobId, paperId: retainedPaperId, version,
            addToQuestionBank: copy, bankWorkflowStatus: bankStatus, questions: rows,
          }) })
        : await request('admin/pyqs/' + retainedPaperId + '/questions', { method: 'PUT', body: JSON.stringify({
            version, removedIds, questions: rows, appendOnly: mode === 'manual',
          }) });
      reset();
      onSaved(data.questionCount ?? data.imported, data.bankImported || 0, data);
    } catch (failure) {
      setError(failure.message);
      if (mode === 'scan' && failure.status === 404) setExpired(true);
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  const row = questions[cursor];
  const choices = row?.responseFormat === 'true-false-objective' ? [0, 1] : [0, 1, 2, 3];
  const type = row?.responseFormat === 'matching' ? 'matching' : row?.questionType;
  const totalMarks = selected.reduce((sum, question) => sum + (Number(question.maxMarks) || 0), 0);
  const canStart = !retainedPaperId || (version !== null && draft.ready && !pending);

  return <section aria-label="PYQ PDF question scanner" className="space-y-4 border-t border-slate-200 pt-4 dark:border-slate-700">
    <ReviewDraftBar draft={draft} disabled={busy || !savedPaper} subtitle={draft.pending?.value?.title || metadata.title} />
    {retainedPaperId && !mode && !pending && <button type="button" className={button} disabled={busy || !canStart || !savedPaper} onClick={editSaved}>Edit or add paper questions</button>}
    {!pending && !mode && <>
    <p className="text-sm text-slate-500">Upload and scan a PDF up to 10 MB. The whole PDF is kept with this paper for download. School subjects for Classes 6–10 and senior subjects for Classes 11–12 are supported.</p>
    {preparedFile && <p role="note" className="text-sm">This prepared PDF starts a new paper. Earlier uploads and scan sessions are kept separately; reopen their paper from the catalogue to continue.</p>}
    <fieldset disabled={busy || !canStart} className="space-y-3">
      <label className="grid gap-1 text-sm font-semibold">PYQ PDF file<input type="file" accept=".pdf,application/pdf" className={field} onChange={event => setFile(event.target.files[0] || null)} /></label>
      {file && <p className="break-all text-sm">Selected: {file.name}</p>}
      {hasRetainedFile && !file && !retainedScanFile && <button type="button" className={button} onClick={loadSavedPdf}>Load saved PDF for checking</button>}
      <label className="grid gap-1 text-sm font-semibold">Class hint<select className={field} value={classLevel} onChange={event => setClassLevel(event.target.value)}>
        <option value="">Auto detect</option>{["Class 6","Class 7","Class 8","Class 9","Class 10","Class 11","Class 12"].map(level=><option key={level}>{level}</option>)}
      </select></label>
      <div className="grid grid-cols-2 gap-2">
        {Object.entries({ startPage: "First page", endPage: "Last page" }).map(([key, label]) => (
          <label className="grid gap-1 text-sm" key={key}>{label}<input className={field} inputMode="numeric" value={range[key]} placeholder="Optional" onChange={event => setRange({ ...range, [key]: event.target.value })} /></label>
        ))}
      </div>
      <PdfScanCheck file={scanFile} target="pyq" subject={subjectName} check={pdfCheck} metadata={{ ...metadata, range }} disabled={busy || questions.length > 0 || dropped.length > 0} />
      <button type="button" className={button} disabled={!scanFile || !pdfCheck.approved || Boolean(jobId && !scanTerminal) || retrySeconds > 0} onClick={scan}>{retrySeconds > 0 ? `Retry in ${retrySeconds}s` : hasRetainedFile && !file ? scanTerminal && !questions.length ? "Retry saved PDF scan" : "Scan saved PDF for questions" : "Upload PDF and scan questions"}</button>
    </fieldset>
    </>}
    {message && <p role="status" className="text-sm">{message}</p>}
    {info && <p className="text-sm">Scanned {info.scannedPages ?? info.renderedPages} of {info.totalPages} pages.{info.truncated && " The scan reached its page limit. Scan the remaining range separately."}{info.failedPages?.length > 0 && ` Failed pages · ${info.failedPages.join(", ")}`}</p>}
    {info?.partial && <p role="alert" className="text-sm text-amber-700 dark:text-amber-300">Partial scan. Recovered questions are kept for review. {importFailure(info.interruption || {}).message}</p>}
    {info?.verificationIncomplete && <p role="note" className="text-sm">AI verification did not finish. Check the recovered questions and answers against the PDF before saving.</p>}
    {jobId && !busy && !questions.length && !scanTerminal && !expired && <button type="button" className={button} onClick={() => { setError(""); setScanning(true); }}>Recheck scan</button>}
    {dropped.length > 0 && <details className="text-sm"><summary>{dropped.length} questions could not be accepted</summary>
      {dropped.map((question, index) => <p key={index} className="mt-2">{question.questionNumber || index + 1}. {question.dropReason || question.reasons?.join(" ") || "Review this question in the source PDF."}</p>)}
    </details>}
    {working && <>
      <h3 className="font-bold">{mode === 'edit' ? 'Edit paper questions' : 'Review scanned questions'}</h3>
      <p className="text-sm">Selected {selected.length} of {questions.length} · {Number(totalMarks.toFixed(2))} marks. Exact new duplicates are skipped on save.</p>
      {mode === 'edit' && <p className="text-sm">Updates apply to this paper. Its original PDF and separate Question Bank copies stay unchanged.</p>}
      {mode === 'scan' && canAddToBank && <fieldset disabled={busy} className="space-y-2">
        <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={addToBank} onChange={event => setAddToBank(event.target.checked)} />Also add selected questions to Question Bank</label>
        {addToBank && <label className="grid gap-1 text-sm">Question Bank status<select className={field} value={bankStatus} onChange={event => setBankStatus(event.target.value)}><option value="draft">Drafts — review and publish in Question Studio</option><option value="published">Published — available for practice</option></select></label>}
      </fieldset>}
      <fieldset disabled={busy} className="min-w-0 space-y-4">
        <div className="flex flex-wrap gap-2">
          <button type="button" className={button} disabled={cursor === 0} onClick={() => setCursor(cursor - 1)}>Previous</button>
          {!!row && <select aria-label="Go to question" className="min-w-0 rounded-lg border bg-transparent p-2 text-sm" value={cursor} onChange={e => setCursor(Number(e.target.value))}>
            {questions.map((q, i) => <option key={q.reviewId} value={i}>Q {i + 1} / {questions.length}{!q.include ? ' · skipped' : ''}</option>)}
          </select>}
          <button type="button" className={button} disabled={cursor >= questions.length - 1} onClick={() => setCursor(cursor + 1)}>Next</button>
          <button type="button" className={button} disabled={questions.length >= 200} onClick={addQuestion}>+ Add question</button>
        </div>
        {copies.length > 0 && <div className="space-y-2 rounded-xl border border-amber-400 p-3 text-sm">
          <strong>Exact copies in this paper</strong>
          <p>{copies.map(copy => 'Q' + copy.number + ' repeats Q' + copy.original).join(' · ')}</p>
          <button type="button" className={button} onClick={removeCopies}>Remove exact copies ({copies.length})</button>
        </div>}
        {!!row && <article key={row.reviewId} className="min-w-0 space-y-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {mode !== 'edit' ? <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={row.include} onChange={e => change({ include: e.target.checked })} />Include question {cursor + 1}</label> : <strong>Question {cursor + 1}</strong>}
            <button type="button" className="text-sm font-semibold text-red-700 dark:text-red-300" onClick={removeQuestion}>Delete question</button>
          </div>
          <PYQQuestionBody number={cursor + 1} question={row} />
          {(row.visualWarning || row.visualReviewReason) && <p className="text-sm text-amber-700">{row.visualWarning || row.visualReviewReason}</p>}
          <div className="grid gap-2 sm:grid-cols-2">
            {fullPaper && <label className="grid gap-1 text-sm">Question subject<select className={field} value={row.subject} onChange={e => change({ subject: e.target.value })}>
              <option value="">Choose subject</option>{questionSubjects.map(name => <option key={name}>{name}</option>)}
            </select></label>}
            <label className="grid gap-1 text-sm">Question class<select className={field} value={row.classLevel} onChange={e => change({ classLevel: e.target.value })}>
              <option value="">Choose class</option>{(competitive ? ["Class 11", "Class 12"] : ["Class 6", "Class 7", "Class 8", "Class 9", "Class 10", "Class 11", "Class 12"]).map(level => <option key={level}>{level}</option>)}
            </select></label>
            <label className="grid gap-1 text-sm">Chapter<input className={field} value={row.chapter} onChange={e => change({ chapter: e.target.value })} /></label>
            <label className="grid gap-1 text-sm">Question type<select className={field} value={type} disabled={!!row.caseParts?.length} onChange={e => change(changeReviewType(row, e.target.value))}>
              <option value="mcq">MCQ</option><option value="matching">Match the Following</option><option value="short">Short answer</option><option value="long">Long answer</option>
            </select></label>
            <label className="grid gap-1 text-sm">Marks<input className={field} type="number" min="0.01" step="any" value={row.maxMarks} disabled={!!row.caseParts?.length} onChange={e => change({ maxMarks: e.target.value, customMarks: row.questionType === 'mcq' })} /></label>
          </div>
          <label className="grid gap-1 text-sm">Question text<MathTextField renderText={renderQuestionText} className={field} rows={3} value={row.question} onChange={e => change({ question: e.target.value })} /></label>
          {type === 'matching' && <MatchColumnsEditor value={row.matchColumns} onChange={matchColumns => change({ matchColumns })} />}
          <QuestionAttachments images={row.questionImages} disabled={busy} onChange={questionImages => change({ questionImages, questionImage: undefined })} />
          {row.questionType === 'mcq' ? <>
            {choices.map(choice => <label key={choice} className="grid gap-1 text-sm">Option {"ABCD"[choice]}<MathTextField renderText={renderQuestionText} className={field} rows={2} value={row.options?.[choice] || ''} onChange={e => change({ options: choices.map(i => i === choice ? e.target.value : row.options?.[i] || '') })} /></label>)}
            <label className="grid gap-1 text-sm">Correct answer<select className={field} value={row.correctAnswer ?? ''} onChange={e => change({ correctAnswer: e.target.value === '' ? null : Number(e.target.value) })}>
              <option value="">Not provided</option>{choices.map(choice => <option key={choice} value={choice}>Option {"ABCD"[choice]}</option>)}
            </select></label>
          </> : row.caseParts?.length ? row.caseParts.map((part, i) => {
            const editPart = patch => {
              const caseParts = row.caseParts.map((p, index) => i === index ? { ...part, ...patch } : p);
              change({ caseParts, maxMarks: Number(caseParts.reduce((sum, p) => sum + Number(p.marks), 0).toFixed(2)) });
            };
            return <div key={i} className="space-y-2">
              <label className="grid gap-1 text-sm">Part {i + 1} marks<input className={field} type="number" min="0.01" step="0.01" value={part.marks} onChange={e => editPart({ marks: e.target.value, ...(part.alternative && { alternative: { ...part.alternative, marks: e.target.value } }) })} /></label>
              {['question', 'modelAnswer'].map(key => <label key={key} className="grid gap-1 text-sm">{key === 'question' ? 'Part text' : 'Model answer'}<MathTextField renderText={renderQuestionText} className={field} value={part[key]} onChange={e => editPart({ [key]: e.target.value })} /></label>)}
              {part.alternative && ['question', 'modelAnswer'].map(key => <label key={key} className="grid gap-1 text-sm">{key === 'question' ? 'OR question' : 'OR answer'}<MathTextField renderText={renderQuestionText} className={field} value={part.alternative[key]} onChange={e => editPart({ alternative: { ...part.alternative, [key]: e.target.value } })} /></label>)}
            </div>;
          }) : <>
            <label className="grid gap-1 text-sm">Model answer<MathTextField renderText={renderQuestionText} rows={3} className={field} value={row.modelAnswer || ''} onChange={e => change({ modelAnswer: e.target.value })} /></label>
            <label className="grid gap-1 text-sm">Key points (one per line)<MathTextField renderText={renderQuestionText} rows={3} className={field} value={row.keyPoints?.join('\n') || ''} onChange={e => change({ keyPoints: e.target.value.split('\n') })} /></label>
          </>}
          <label className="grid gap-1 text-sm">Explanation<MathTextField renderText={renderQuestionText} rows={3} className={field} value={row.explanation || ''} onChange={e => change({ explanation: e.target.value })} /></label>
        </article>}
        {!!row && <button type="button" className={button} disabled={cursor >= questions.length - 1} onClick={() => setCursor(cursor + 1)}>Next question</button>}
      </fieldset>
      <button type="button" className="rounded-xl bg-indigo-700 px-4 py-2 font-semibold text-white disabled:opacity-50" disabled={busy || expired || version === null || (!selected.length && !removedIds.length)} onClick={save}>
        {saving ? 'Saving…' : mode === 'edit' ? 'Save paper changes' : 'Save ' + selected.length + ' questions to paper' + (mode === 'scan' && addToBank ? ' and Question Bank' : '')}
      </button>
    </>}
    {expired && !!questions.length && <button type="button" className={button} onClick={() => {
      if (!window.confirm('This scan has expired. Continue with the reviewed text and new uploads? Reattach scanned diagrams from the source PDF before saving.')) return;
      setQuestions(current => current.map(q => ({ ...q, questionImages: q.questionImages.filter(image => image.file) })));
      setMode('manual'); setAddToBank(false); setJobId(''); setExpired(false); setError('');
      setMessage('Manual review. Check and reattach any missing PDF diagrams before saving.');
    }}>Continue as manual questions</button>}
    {mode && <div className="flex flex-wrap gap-2">
      <button type="button" className={button} disabled={busy || draft.saving || !draft.savedAt || !!draft.error} onClick={onClose}>Keep draft and close</button>
      <button type="button" className={button} disabled={busy} onClick={() => {
        if (window.confirm('Discard this local review? The saved paper will stay unchanged.')) reset();
      }}>Discard review</button>
    </div>}
    {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
  </section>;
}
