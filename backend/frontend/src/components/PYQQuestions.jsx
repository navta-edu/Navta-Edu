import { useEffect, useRef, useState } from "react";
import katex from "katex";
import "katex/dist/katex.min.css";
import "katex/contrib/mhchem";
import { getAuthenticatedHeaders } from "../utils/portalTest";
import { normaliseMathDisplay, readableMathFallback } from '../utils/mathDisplay';
import { matchingStem } from '../utils/matchingColumns';

export function PYQText({ text = "" }) {
  const segments = /(\$\$[\s\S]+?\$\$|(?<!\\)\$(?!\$)(?:\\[\s\S]|[^$\\])+\$|\\\([\s\S]+?\\\)|\\\[[\s\S]+?\\\])/g;
  return <span className="whitespace-pre-wrap break-words">{normaliseMathDisplay(text).split(segments).map((part, index) => {
    if (index % 2 === 0) return readableMathFallback(part.replace(/\[\[NAVTA_VISUAL\]\]/g, ""));
    const displayMode = part.startsWith("$$") || part.startsWith("\\[");
    const length = displayMode || part.startsWith("\\") ? 2 : 1;
    try {
      const html = katex.renderToString(part.slice(length, -length), { displayMode, throwOnError: true, trust: false, strict: "ignore" });
      return <span className="inline-block max-w-full overflow-x-auto align-middle" key={index} dangerouslySetInnerHTML={{ __html: html }} />;
    } catch {
      return <span key={index}>{readableMathFallback(part.slice(length, -length), true)}</span>;
    }
  })}</span>;
}

export function PYQQuestionBody({ question, number }) {
  const columns = question.matchColumns;
  return <div className="space-y-3">
    <div className="flex items-start justify-between gap-4">
      <p className="min-w-0 font-semibold">{number}. <PYQText text={matchingStem(question.question, columns)} /></p>
      <span className="shrink-0 text-sm">{question.maxMarks} {Number(question.maxMarks) === 1 ? "mark" : "marks"}</span>
    </div>
    {columns?.left?.length > 0 && columns?.right?.length > 0 && <div className="grid grid-cols-2 divide-x divide-slate-300 rounded-lg border border-slate-300 dark:divide-slate-600 dark:border-slate-600">
      {['left', 'right'].map(side => <div key={side} className="min-w-0 space-y-2 p-2">
        <p className="font-bold"><PYQText text={columns[side + 'Title'] || (side === 'left' ? 'Column A' : 'Column B')} /></p>
        {columns[side].map((row, i) => <p key={i}><strong>{row.label}. </strong><PYQText text={row.text} /></p>)}
      </div>)}
    </div>}
    {(question.questionImages || []).filter(image => image.url).map(image => (
      <a key={image.url} href={image.url} target="_blank" rel="noreferrer" className="block" aria-label="Open question diagram">
        <img src={image.url} alt={image.altText || "Question diagram"} className="max-h-96 max-w-full rounded-lg bg-white object-contain" />
      </a>
    ))}
    {question.caseParts?.map((part, i) => <div key={i} className="space-y-1">
      <p>({String.fromCharCode(97 + i)}) <PYQText text={part.question} /> [{part.marks}]</p>
      {part.alternative && <p>OR <PYQText text={part.alternative.question} /></p>}
    </div>)}
    {question.questionType === "mcq" && <ol className="grid gap-2 sm:grid-cols-2">{question.options?.map((option, index) => (
      <li className="rounded-lg border border-slate-200 p-2 dark:border-slate-700" key={index}><strong>{"ABCD"[index]}.</strong> <PYQText text={option} /></li>
    ))}</ol>}
  </div>;
}

function Reader({ paper, admin, onClose }) {
  const ref = useRef(null);
  const [questions, setQuestions] = useState(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    ref.current.showModal();
    const controller = new AbortController();
    setError("");
    fetch(`/api/${admin ? "admin" : "content"}/pyqs/${paper._id}/questions`, { signal: controller.signal, headers: getAuthenticatedHeaders() })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || "Could not load the questions.");
        return data;
      }).then(data => { if (!controller.signal.aborted) setQuestions(data.questions); })
      .catch(failure => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [paper._id, admin, revision]);
  return <dialog ref={ref} onCancel={onClose} aria-labelledby="pyq-reader-title"
    className="m-auto max-h-[90vh] w-[min(56rem,calc(100%-2rem))] overflow-y-auto rounded-2xl bg-white p-5 text-slate-900 shadow-xl backdrop:bg-slate-950/70 dark:bg-slate-900 dark:text-slate-100">
    <header className="mb-4 flex items-start justify-between gap-4">
      <h2 id="pyq-reader-title" className="text-xl font-bold">{paper.title}</h2>
      <button type="button" onClick={onClose} className="rounded-lg border px-3 py-2">Close</button>
    </header>
    {!questions && !error && <p role="status">Loading questions…</p>}
    {error && <div><p role="alert">{error}</p><button type="button" onClick={() => setRevision(revision + 1)}>Retry</button></div>}
    {questions?.length === 0 && <p>No scanned questions have been added.</p>}
    <ol className="space-y-5">{questions?.map((question, index) => (
      <li key={question._id || index} className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-700">
        <PYQQuestionBody question={question} number={index + 1} />
        <details className="rounded-lg bg-slate-100 p-3 text-sm dark:bg-slate-800">
          <summary className="cursor-pointer font-semibold">Answer and explanation</summary>
          <div className="mt-2 space-y-2">
            {question.questionType === "mcq" ? <p>{Number.isInteger(question.correctAnswer) ? `Correct answer · ${"ABCD"[question.correctAnswer]}` : "Answer has not been provided."}</p> :
              <p><PYQText text={question.modelAnswer || "A model answer has not been provided."} /></p>}
            {question.explanation && <p><PYQText text={question.explanation} /></p>}
            {question.keyPoints?.length > 0 && <ul className="list-inside list-disc">{question.keyPoints.map((point, i) => <li key={i}><PYQText text={point} /></li>)}</ul>}
          </div>
        </details>
      </li>
    ))}</ol>
  </dialog>;
}

export default function PYQQuestions({ paper, admin = false }) {
  const [open, setOpen] = useState(false);
  if (!paper.questionCount) return null;
  return <>
    <button type="button" className="mt-2 w-full rounded-xl border border-indigo-300 px-3 py-2 text-sm font-semibold text-indigo-700 dark:border-indigo-700 dark:text-indigo-300" onClick={() => setOpen(true)}>
      View {paper.questionCount} questions
    </button>
    {open && <Reader paper={paper} admin={admin} onClose={() => setOpen(false)} />}
  </>;
}
