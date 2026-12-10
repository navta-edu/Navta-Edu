import { useEffect, useRef, useState } from "react";
import { getAuthenticatedHeaders } from "../utils/portalTest";
import { PYQQuestionBody } from "./PYQQuestions";
import { COMBINED_SENIOR_CLASS } from '../utils/preparationScope';

const field = "w-full rounded-lg border border-slate-300 bg-transparent p-2 text-sm dark:border-slate-600";
const button = "rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold disabled:opacity-50 dark:border-slate-600";
async function request(path, options = {}) {
  const response = await fetch("/api/" + path, { ...options, headers: getAuthenticatedHeaders(
    options.body && !(options.body instanceof FormData) ? { "Content-Type": "application/json" } : {}) });
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || "The PDF import could not be completed.");
  return data;
}

export default function PYQPdfImport({ metadata, subjectName, paperId, onSaved, onBusy }) {
  const [file, setFile] = useState(null);
  const [range, setRange] = useState({ startPage: "", endPage: "" });
  const [classLevel, setClassLevel] = useState("");
  const storageKey = `navta-pyq-scan-${paperId || "new"}`;
  const [jobId, setJobId] = useState(() => sessionStorage.getItem(storageKey) || "");
  const [processing, setProcessing] = useState(false);
  const [scanning, setScanning] = useState(Boolean(jobId));
  const [saving, setSaving] = useState(false);
  const [version, setVersion] = useState(null);
  const [questions, setQuestions] = useState([]);
  const [info, setInfo] = useState(null);
  const [dropped, setDropped] = useState([]);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  const busy = processing || scanning || saving;
  const fullPaper = metadata.paperScope === 'full';
  const competitive = /\b(neet|jee)\b/i.test(metadata.examAuthority || metadata.examName || '');
  const questionSubjects = /\bneet\b/i.test(metadata.examAuthority || metadata.examName || '') ? ['Physics', 'Chemistry', 'Biology'] : ['Physics', 'Chemistry', 'Maths'];
  useEffect(() => {
    onBusy(busy || questions.length > 0);
    return () => onBusy(false);
  }, [busy, questions.length, onBusy]);

  useEffect(() => {
    if (!paperId) return;
    const controller = new AbortController();
    request(`admin/pyqs/${paperId}/questions`, { signal: controller.signal })
      .then(data => { if (!controller.signal.aborted) setVersion(data.version); })
      .catch(failure => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [paperId]);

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
        if (data.status === "failed") throw Object.assign(new Error(data.message), { terminal: true });
        if (data.status === "completed") {
          setQuestions((data.acceptedQuestions || []).map((question, index) => ({
            ...question, reviewId: index, include: true,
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
          setError(failure.message + (failure.terminal ? "" : " Recheck the scan to continue polling."));
          setScanning(false);
          return;
        }
      }
      if (!stopped) timer = setTimeout(poll, 2500);
    };
    void poll();
    return () => { stopped = true; clearTimeout(timer); };
  }, [jobId, scanning]);

  async function scan() {
    if (inFlight.current) return;
    setError("");
    if (!file || !/\.pdf$/i.test(file.name) || !file.size || file.size > 30 * 1024 * 1024) {
      setError("Choose a PDF up to 30 MB.");
      return;
    }
    if (Object.values(range).some(value => value && !/^[1-9]\d*$/.test(value)) ||
        (range.startPage && range.endPage && Number(range.endPage) < Number(range.startPage))) {
      setError("Enter a valid first and last page.");
      return;
    }
    inFlight.current = true;
    setProcessing(true);
    setQuestions([]);
    setInfo(null);
    setDropped([]);
    try {
      const form = new FormData();
      form.append("file", file);
      const subject = subjectName === "Mathematics" ? "Maths" : subjectName;
      if (!fullPaper && ["Physics", "Chemistry", "Maths", "Biology"].includes(subject)) form.append("subject", subject);
      const hint = classLevel || metadata.classLevel;
      if (hint && hint !== COMBINED_SENIOR_CLASS) form.append("classLevel", hint);
      if (competitive) form.append('exam', /\bneet\b/i.test(metadata.examAuthority || metadata.examName) ? 'NEET' : 'JEE');
      for (const [key, value] of Object.entries(range)) if (value) form.append(key, value);
      const data = await request("navta-test/import", { method: "POST", body: form });
      sessionStorage.setItem(storageKey, data.jobId);
      setJobId(data.jobId);
      setScanning(true);
    } catch (failure) {
      setError(failure.message);
    } finally {
      inFlight.current = false;
      setProcessing(false);
    }
  }

  function edit(index, key, value) {
    setQuestions(current => current.map((question, i) => i === index ? { ...question, [key]: value } : question));
  }

  async function save() {
    if (inFlight.current) return;
    const selected = questions.filter(question => question.include);
    if (!selected.length || selected.length > 200) return setError("Select between 1 and 200 questions.");
    if ((!fullPaper && !metadata.subjectId) || !metadata.title.trim() || !metadata.examName.trim() || !metadata.year) {
      return setError("Fill in the paper title, exam name, year and subject for subject-wise papers.");
    }
    if (fullPaper && selected.some(question => !questionSubjects.includes(question.subject))) return setError('Choose a subject for every selected question in the full paper.');
    inFlight.current = true;
    setSaving(true);
    setError("");
    try {
      const data = await request("admin/pyqs/import", { method: "POST", body: JSON.stringify({
        ...metadata,classLevel:competitive ? COMBINED_SENIOR_CLASS : metadata.classLevel||classLevel, jobId, paperId: paperId || undefined, version,
        questions: selected.map(({ reviewId, include, ...question }) => question),
      }) });
      sessionStorage.removeItem(storageKey);
      setJobId("");
      setQuestions([]);
      onSaved(data.imported);
    } catch (failure) {
      setError(failure.message);
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  function reset() {
    setQuestions([]); setJobId(""); setInfo(null); setDropped([]); setError(""); setMessage("");
    sessionStorage.removeItem(storageKey);
  }

  return <section aria-label="PYQ PDF question scanner" className="space-y-4 border-t border-slate-200 pt-4 dark:border-slate-700">
    <p className="text-sm text-slate-500">Scan a PDF up to 30 MB. Class 11 and 12 Physics, Chemistry, Mathematics and Biology are supported.</p>
    <fieldset disabled={busy} className="space-y-3">
      <label className="grid gap-1 text-sm font-semibold">PYQ PDF file<input type="file" accept=".pdf,application/pdf" className={field} onChange={event => setFile(event.target.files[0] || null)} /></label>
      <label className="grid gap-1 text-sm font-semibold">Class hint<select className={field} value={classLevel} onChange={event => setClassLevel(event.target.value)}>
        <option value="">Auto detect</option>{["Class 6","Class 7","Class 8","Class 9","Class 10","Class 11","Class 12"].map(level=><option key={level}>{level}</option>)}
      </select></label>
      <div className="grid grid-cols-2 gap-2">
        {Object.entries({ startPage: "First page", endPage: "Last page" }).map(([key, label]) => (
          <label className="grid gap-1 text-sm" key={key}>{label}<input className={field} inputMode="numeric" value={range[key]} placeholder="Optional" onChange={event => setRange({ ...range, [key]: event.target.value })} /></label>
        ))}
      </div>
      <button type="button" className={button} disabled={!file} onClick={scan}>Scan PDF for questions</button>
    </fieldset>
    {message && <p role="status" className="text-sm">{message}</p>}
    {info && <p className="text-sm">Scanned {info.scannedPages ?? info.renderedPages} of {info.totalPages} pages.{info.truncated && " The scan reached its page limit. Scan the remaining range separately."}{info.failedPages?.length > 0 && ` Failed pages · ${info.failedPages.join(", ")}`}</p>}
    {jobId && !busy && !questions.length && <button type="button" className={button} onClick={() => { setError(""); setScanning(true); }}>Recheck scan</button>}
    {dropped.length > 0 && <details className="text-sm"><summary>{dropped.length} questions could not be accepted</summary>
      {dropped.map((question, index) => <p key={index} className="mt-2">{question.questionNumber || index + 1}. {question.dropReason || question.reasons?.join(" ") || "Review this question in the source PDF."}</p>)}
    </details>}
    {questions.length > 0 && <>
      <h3 className="font-bold">Review {questions.length} extracted questions</h3>
      <p className="text-sm">Check the wording, diagrams and answers against the original paper before saving.</p>
      <fieldset disabled={busy} className="max-h-[46rem] space-y-4 overflow-y-auto pr-1">
        {questions.map((question, index) => <article key={question.reviewId} className="space-y-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
          <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={question.include} onChange={event => edit(index, "include", event.target.checked)} />Include question {index + 1}</label>
          <PYQQuestionBody number={index + 1} question={question} />
          {fullPaper && <div className="grid grid-cols-2 gap-2">
            <label className="grid gap-1 text-sm">Question subject<select required className={field} value={question.subject || ''} onChange={event => edit(index, 'subject', event.target.value)}>
              <option value="">Choose subject</option>{questionSubjects.map(subject => <option key={subject}>{subject}</option>)}
            </select></label>
            <label className="grid gap-1 text-sm">Question class<select className={field} value={question.classLevel || ''} onChange={event => edit(index, 'classLevel', event.target.value)}>
              <option value="">Class 11 &amp; 12 / auto</option><option>Class 11</option><option>Class 12</option>
            </select></label>
          </div>}
          {(question.visualWarning || question.visualReviewReason) && <p className="text-sm text-amber-700">{question.visualWarning || question.visualReviewReason}</p>}
          <label className="grid gap-1 text-sm">Question text<textarea className={field} rows={3} value={question.question} onChange={event => edit(index, "question", event.target.value)} /></label>
          <div className="grid grid-cols-2 gap-2">
            <label className="grid gap-1 text-sm">Question type<select className={field} value={question.questionType} onChange={event => edit(index, "questionType", event.target.value)}>
              <option value="mcq">MCQ</option><option value="short">Short answer</option><option value="long">Long answer</option>
            </select></label>
            <label className="grid gap-1 text-sm">Marks<input className={field} type="number" min="0.01" step="any" value={question.maxMarks} onChange={event => edit(index, "maxMarks", event.target.value)} /></label>
          </div>
          {question.questionType === "mcq" ? <>
            {[0, 1, 2, 3].map(choice => <label key={choice} className="grid gap-1 text-sm">Option {"ABCD"[choice]}<textarea className={field} rows={2} value={question.options?.[choice] || ""} onChange={event => {
              const options = [0, 1, 2, 3].map(i => i === choice ? event.target.value : question.options?.[i] || "");
              edit(index, "options", options);
            }} /></label>)}
            <label className="grid gap-1 text-sm">Correct answer<select className={field} value={question.correctAnswer ?? ""} onChange={event => edit(index, "correctAnswer", event.target.value === "" ? null : Number(event.target.value))}>
              <option value="">Not provided</option>{[0, 1, 2, 3].map(choice => <option key={choice} value={choice}>Option {"ABCD"[choice]}</option>)}
            </select></label>
          </> : <>
            <label className="grid gap-1 text-sm">Model answer<textarea rows={3} className={field} value={question.modelAnswer || ""} onChange={event => edit(index, "modelAnswer", event.target.value)} /></label>
            <label className="grid gap-1 text-sm">Key points (one per line)<textarea rows={3} className={field} value={question.keyPoints?.join("\n") || ""} onChange={event => edit(index, "keyPoints", event.target.value.split("\n"))} /></label>
          </>}
          <label className="grid gap-1 text-sm">Explanation<textarea rows={3} className={field} value={question.explanation || ""} onChange={event => edit(index, "explanation", event.target.value)} /></label>
          {question.questionImages?.length > 0 && <button type="button" className={button} onClick={() => { edit(index, "questionImage", null); edit(index, "questionImages", []); }}>Remove diagram</button>}
        </article>)}
      </fieldset>
      <button type="button" className="rounded-xl bg-indigo-700 px-4 py-2 font-semibold text-white disabled:opacity-50" disabled={busy || (paperId && version === null)} onClick={save}>
        {saving ? "Saving…" : `Save ${questions.filter(question => question.include).length} questions to PYQs`}
      </button>
    </>}
    {jobId && !busy && <button type="button" className={button} onClick={reset}>Clear scan review</button>}
    {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
  </section>;
}
