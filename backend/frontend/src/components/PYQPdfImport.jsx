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
import { selectedInstitution } from '../utils/institutionAccess';

const field = "w-full rounded-lg border border-slate-300 bg-transparent p-2 text-sm dark:border-slate-600";
const button = "rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold disabled:opacity-50 dark:border-slate-600";
const renderQuestionText = text => <PYQText text={text} />;
async function request(path, options = {}) {
  const response = await fetch("/api/" + path, { ...options, headers: getAuthenticatedHeaders(
    options.body && !(options.body instanceof FormData) ? { "Content-Type": "application/json" } : {}) });
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || "The PDF import could not be completed.");
  return data;
}

export default function PYQPdfImport({ metadata, subjectName, chapterName = "", paperId, hasSavedFile = false, onSaved, onBusy, preparedFile = null, preparedRange = null }) {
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
  const [preparedSession] = useState(() => preparedFile ? crypto.randomUUID() : '');
  const storageKey = 'navta-pyq-scan-v2-' + JSON.stringify([ownerId, institutionId, paperId || (preparedSession ? 'prepared-' + preparedSession : 'new')]);
  const [retainedPaperId, setRetainedPaperId] = useState(() => paperId || (!preparedFile && sessionStorage.getItem(storageKey + "-paper")) || "");
  const [hasRetainedFile, setHasRetainedFile] = useState(() => hasSavedFile || (!preparedFile && Boolean(sessionStorage.getItem(storageKey + "-paper"))));
  const [addToBank, setAddToBank] = useState(canAddToBank);
  const [bankStatus, setBankStatus] = useState("draft");
  const [jobId, setJobId] = useState(() => !preparedFile && sessionStorage.getItem(storageKey) || "");
  const [processing, setProcessing] = useState(false);
  const [scanning, setScanning] = useState(Boolean(jobId));
  const [scanTerminal, setScanTerminal] = useState(false);
  const { retrySeconds, beginCooldown } = useImportCooldown();
  const [saving, setSaving] = useState(false);
  const [version, setVersion] = useState(null);
  const [questions, setQuestions] = useState([]);
  const [info, setInfo] = useState(null);
  const [dropped, setDropped] = useState([]);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  const busy = processing || scanning || saving || loadingSaved;
  const fullPaper = metadata.paperScope === 'full';
  const competitive = /\b(neet|jee)\b/i.test(metadata.examAuthority || metadata.examName || '');
  const questionSubjects = /\bneet\b/i.test(metadata.examAuthority || metadata.examName || '') ? ['Physics', 'Chemistry', 'Biology'] : ['Physics', 'Chemistry', 'Maths'];
  useEffect(() => {
    onBusy(busy || questions.length > 0);
    return () => onBusy(false);
  }, [busy, questions.length, onBusy]);

  useEffect(() => {
    if (!retainedPaperId) return;
    const controller = new AbortController();
    request(`admin/pyqs/${retainedPaperId}/questions`, { signal: controller.signal })
      .then(data => { if (!controller.signal.aborted) setVersion(data.version); })
      .catch(failure => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [retainedPaperId]);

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
          setQuestions((data.acceptedQuestions || []).map((question, index) => ({
            ...question, reviewId: index, include: true,
            chapter: question.chapter || chapterName,
            classLevel: question.classLevel || (metadata.classLevel === COMBINED_SENIOR_CLASS ? "" : metadata.classLevel) || classLevel,
            subject: /^(maths?|mathematics)$/i.test(question.subject || '') ? 'Maths' : question.subject || '',
            maxMarks: question.maxMarks || ({ short: 3, long: 5 }[question.questionType] || 1),
            questionImages: question.questionImages?.length ? question.questionImages : question.questionImage ? [question.questionImage] : [],
          })));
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
    if (inFlight.current || retrySeconds > 0) return;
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
        sessionStorage.setItem(storageKey + "-paper", id);
      }
      const data = await request("admin/pyqs/" + id + "/scan", { method: "POST", body: JSON.stringify({ ...range, classLevel }) });
      sessionStorage.setItem(storageKey, data.jobId);
      setJobId(data.jobId); setVersion(data.version); setScanTerminal(false); setScanning(true);
    } catch (failure) { setError(failure.message); } finally { inFlight.current = false; setProcessing(false); }
  }

  function edit(index, key, value) {
    setQuestions(current => current.map((question, i) => i === index ? { ...question, [key]: value } : question));
  }

  async function save() {
    if (inFlight.current) return;
    const selected = questions.filter(question => question.include);
    if (!selected.length || selected.length > 200) return setError("Select between 1 and 200 questions.");
    if (!retainedPaperId && ((!fullPaper && !metadata.subjectId) || !metadata.title.trim() || !metadata.examName.trim() || !metadata.year)) {
      return setError("Fill in the paper title, exam name, year and subject for subject-wise papers.");
    }
    if (fullPaper && selected.some(question => !questionSubjects.includes(question.subject))) return setError('Choose a subject for every selected question in the full paper.');
    if (addToBank && selected.some(question => !question.classLevel || !question.chapter?.trim())) return setError('Choose an individual class and chapter for every Question Bank question.');
    inFlight.current = true;
    setSaving(true);
    setError("");
    try {
      const data = await request("admin/pyqs/import", { method: "POST", body: JSON.stringify({
        ...metadata,classLevel:competitive ? COMBINED_SENIOR_CLASS : metadata.classLevel||classLevel, jobId, paperId: retainedPaperId || undefined, version, addToQuestionBank: addToBank, bankWorkflowStatus: bankStatus,
        questions: selected.map(({ reviewId, include, ...question }) => question),
      }) });
      sessionStorage.removeItem(storageKey);
      setJobId("");
      setQuestions([]);
      sessionStorage.removeItem(storageKey + "-paper");
      onSaved(data.imported, data.bankImported || 0);
    } catch (failure) {
      setError(failure.message);
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  function reset() {
    setQuestions([]); setJobId(""); setInfo(null); setDropped([]); setError(""); setMessage("");
    setScanTerminal(false);
    sessionStorage.removeItem(storageKey);
    sessionStorage.removeItem(storageKey + "-paper");
  }

  return <section aria-label="PYQ PDF question scanner" className="space-y-4 border-t border-slate-200 pt-4 dark:border-slate-700">
    <p className="text-sm text-slate-500">Upload and scan a PDF up to 10 MB. The whole PDF is kept with this paper for download. School subjects for Classes 6–10 and senior subjects for Classes 11–12 are supported.</p>
    {preparedSession && <p role="note" className="text-sm">This prepared PDF starts a new paper. Earlier uploads and scan sessions are kept separately; reopen their paper from the catalogue to continue.</p>}
    <fieldset disabled={busy} className="space-y-3">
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
    {message && <p role="status" className="text-sm">{message}</p>}
    {info && <p className="text-sm">Scanned {info.scannedPages ?? info.renderedPages} of {info.totalPages} pages.{info.truncated && " The scan reached its page limit. Scan the remaining range separately."}{info.failedPages?.length > 0 && ` Failed pages · ${info.failedPages.join(", ")}`}</p>}
    {info?.partial && <p role="alert" className="text-sm text-amber-700 dark:text-amber-300">Partial scan. Recovered questions are kept for review. {importFailure(info.interruption || {}).message}</p>}
    {info?.verificationIncomplete && <p role="note" className="text-sm">AI verification did not finish. Check the recovered questions and answers against the PDF before saving.</p>}
    {jobId && !busy && !questions.length && !scanTerminal && <button type="button" className={button} onClick={() => { setError(""); setScanning(true); }}>Recheck scan</button>}
    {dropped.length > 0 && <details className="text-sm"><summary>{dropped.length} questions could not be accepted</summary>
      {dropped.map((question, index) => <p key={index} className="mt-2">{question.questionNumber || index + 1}. {question.dropReason || question.reasons?.join(" ") || "Review this question in the source PDF."}</p>)}
    </details>}
    {questions.length > 0 && <>
      <h3 className="font-bold">Review {questions.length} extracted questions</h3>
      <p className="text-sm">Check the wording, diagrams and answers against the original paper before saving.</p>
      {canAddToBank && <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={addToBank} onChange={event => setAddToBank(event.target.checked)} />Also add selected questions to Question Bank</label>}
      {addToBank && <label className="grid gap-1 text-sm">Question Bank status<select className={field} value={bankStatus} onChange={event => setBankStatus(event.target.value)}><option value="draft">Drafts — review and publish in Question Studio</option><option value="published">Published — available for practice</option></select></label>}
      <fieldset disabled={busy} className="max-h-[46rem] space-y-4 overflow-y-auto pr-1">
        {questions.map((question, index) => <article key={question.reviewId} className="space-y-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
          <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={question.include} onChange={event => edit(index, "include", event.target.checked)} />Include question {index + 1}</label>
          <PYQQuestionBody number={index + 1} question={question} />
          {(fullPaper || addToBank) && <div className="grid grid-cols-2 gap-2">
            <label className="grid gap-1 text-sm">Question subject<select disabled={!fullPaper} required className={field} value={fullPaper ? question.subject || '' : subjectName === 'Mathematics' ? 'Maths' : subjectName} onChange={event => edit(index, 'subject', event.target.value)}>
              <option value="">Choose subject</option>{(competitive ? questionSubjects : ['Science', 'Social Science', 'Maths', 'Physics', 'Chemistry', 'Biology']).map(subject => <option key={subject}>{subject}</option>)}
            </select></label>
            <label className="grid gap-1 text-sm">Question class<select className={field} value={question.classLevel || ''} onChange={event => edit(index, 'classLevel', event.target.value)}>
              <option value="">Choose class</option>{(competitive ? ["Class 11", "Class 12"] : ["Class 6", "Class 7", "Class 8", "Class 9", "Class 10", "Class 11", "Class 12"]).map(level => <option key={level}>{level}</option>)}
            </select></label>
          </div>}
          {addToBank && <label className="grid gap-1 text-sm">Chapter<input className={field} value={question.chapter || ""} onChange={event => edit(index, "chapter", event.target.value)} /></label>}
          {(question.visualWarning || question.visualReviewReason) && <p className="text-sm text-amber-700">{question.visualWarning || question.visualReviewReason}</p>}
          <label className="grid gap-1 text-sm">Question text<MathTextField renderText={renderQuestionText} className={field} rows={3} value={question.question} onChange={event => edit(index, "question", event.target.value)} /></label>
          <div className="grid grid-cols-2 gap-2">
            <label className="grid gap-1 text-sm">Question type<select className={field} value={question.questionType} onChange={event => edit(index, "questionType", event.target.value)}>
              <option value="mcq">MCQ</option><option value="short">Short answer</option><option value="long">Long answer</option>
            </select></label>
            <label className="grid gap-1 text-sm">Marks<input className={field} type="number" min="0.01" step="any" value={question.maxMarks} onChange={event => edit(index, "maxMarks", event.target.value)} /></label>
          </div>
          {question.questionType === "mcq" ? <>
            {[0, 1, 2, 3].map(choice => <label key={choice} className="grid gap-1 text-sm">Option {"ABCD"[choice]}<MathTextField renderText={renderQuestionText} className={field} rows={2} value={question.options?.[choice] || ""} onChange={event => {
              const options = [0, 1, 2, 3].map(i => i === choice ? event.target.value : question.options?.[i] || "");
              edit(index, "options", options);
            }} /></label>)}
            <label className="grid gap-1 text-sm">Correct answer<select className={field} value={question.correctAnswer ?? ""} onChange={event => edit(index, "correctAnswer", event.target.value === "" ? null : Number(event.target.value))}>
              <option value="">Not provided</option>{[0, 1, 2, 3].map(choice => <option key={choice} value={choice}>Option {"ABCD"[choice]}</option>)}
            </select></label>
          </> : <>
            <label className="grid gap-1 text-sm">Model answer<MathTextField renderText={renderQuestionText} rows={3} className={field} value={question.modelAnswer || ""} onChange={event => edit(index, "modelAnswer", event.target.value)} /></label>
            <label className="grid gap-1 text-sm">Key points (one per line)<MathTextField renderText={renderQuestionText} rows={3} className={field} value={question.keyPoints?.join("\n") || ""} onChange={event => edit(index, "keyPoints", event.target.value.split("\n"))} /></label>
          </>}
          <label className="grid gap-1 text-sm">Explanation<MathTextField renderText={renderQuestionText} rows={3} className={field} value={question.explanation || ""} onChange={event => edit(index, "explanation", event.target.value)} /></label>
          {question.questionImages?.length > 0 && <button type="button" className={button} onClick={() => { edit(index, "questionImage", null); edit(index, "questionImages", []); }}>Remove diagram</button>}
        </article>)}
      </fieldset>
      <button type="button" className="rounded-xl bg-indigo-700 px-4 py-2 font-semibold text-white disabled:opacity-50" disabled={busy || (retainedPaperId && version === null)} onClick={save}>
        {saving ? "Saving…" : `Save ${questions.filter(question => question.include).length} questions to paper${addToBank ? " and Question Bank" : ""}`}
      </button>
    </>}
    {jobId && !busy && <button type="button" className={button} onClick={reset}>Clear scan review</button>}
    {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
  </section>;
}
