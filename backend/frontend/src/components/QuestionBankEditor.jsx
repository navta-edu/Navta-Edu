import {CasePartsEditor,CasePartsView,defaultCaseParts} from './StructuredQuestions';
import { useEffect, useRef, useState } from "react";
import MathTextField from "./MathTextField";
import QuestionAttachments, { getQuestionAttachments } from "./QuestionAttachments";

import MatchColumnsEditor, { emptyMatchColumns, validMatchColumns } from "./MatchColumnsEditor";
import {
  bankMarks, changeBankFormat, editableBankFormat, editableBankFormats, editableBankText, visualMarker,
} from "../utils/bankQuestionEdits";

const choices = ["A", "B", "C", "D"];
const fieldClass = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-900";

function EditField({ label, children }) {
  return <label className="block space-y-1 text-sm font-medium"><span>{label}</span>{children}</label>;
}

function makeDraft(question) {
  return {
    caseParts:question.caseParts||[],
    responseFormat: editableBankFormat(question),
    matchColumns: question.matchColumns?.left?.length ? question.matchColumns : emptyMatchColumns(),
    question: editableBankText(question),
    explanation: question.explanation || "",
    difficulty: question.difficulty || "Medium",
    options: choices.map((_, index) => question.options?.[index] || ""),
    correctAnswer: question.correctAnswer ?? "",
    correctAnswers: question.correctAnswers || [],
    value: question.numericAnswer?.value ?? "",
    tolerance: question.numericAnswer?.tolerance ?? 0,
    modelAnswer: question.modelAnswer || "",
    keyPoints: (question.keyPoints || []).join("\n"),
    maxMarks: question.maxMarks ?? 1,
    customMarks: Boolean(question.customMarks),
    evaluationInstructions: question.evaluationInstructions || "",
  };
}

export default function QuestionBankEditor({ question, mode, onClose, onSave, renderQuestion, renderText }) {
  const dialog = useRef(null);
  const [draft, setDraft] = useState(() => makeDraft(question));
  const [attachments, setAttachments] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [showFeedback, setShowFeedback] = useState(false);
  const written = ["short", "long"].includes(question.questionType);
  const answerMode = question.answerMode || "single";
  const choices=draft.responseFormat==='true-false-objective'?['A','B']:['A','B','C','D'];
  const preview = mode === "preview";
  const images = attachments ?? getQuestionAttachments(question);
  const imageOnly = !written && question.question?.trim() === visualMarker;

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  function update(field, value) {
    setDraft(current => ({ ...current, [field]: value }));
  }

  async function save(event) {
    event.preventDefault();
    if (saving) return;
    setError("");
    if (draft.responseFormat === "matching" && !validMatchColumns(draft.matchColumns)) {
      setError("Complete both columns with 2 to 10 labelled entries each.");
      return;
    }
    if (imageOnly && !images.length && draft.options.slice(0, choices.length).every((option, index) => option.trim() === choices[index])) {
      setError("Enter the printed answer choices before removing the last image.");
      return;
    }
    setSaving(true);
    const changes = {
      responseFormat: draft.responseFormat,
      question: imageOnly && !draft.question.trim() && images.length ? visualMarker : draft.question,
      explanation: draft.explanation,
      difficulty: draft.difficulty,
      ...bankMarks(draft, written),
      ...(draft.responseFormat === "matching" ? { matchColumns: draft.matchColumns } : {}),
      ...(draft.caseParts.length?{caseParts:draft.caseParts}:{}),
    };
    if (written) {
      changes.modelAnswer = draft.modelAnswer;
      changes.keyPoints = draft.keyPoints.split("\n");
      changes.evaluationInstructions = draft.evaluationInstructions;
    } else if (answerMode === "numeric") {
      changes.numericAnswer = { value: Number(draft.value), tolerance: Number(draft.tolerance) };
    } else {
      changes.options = draft.options.slice(0,choices.length);
      if (answerMode === "multiple") changes.correctAnswers = draft.correctAnswers;
      else if (draft.correctAnswer !== "") changes.correctAnswer = Number(draft.correctAnswer);
    }

    try {
      await onSave(question, changes, attachments);
    } catch (failure) {
      setError(failure.message);
      setSaving(false);
    }
  }

  const feedback = written
    ? question.modelAnswer
    : answerMode === "numeric"
      ? `${question.numericAnswer?.value ?? "—"} ± ${question.numericAnswer?.tolerance ?? 0}`
      : answerMode === "multiple"
        ? (question.correctAnswers || []).map(index => choices[index]).join(", ")
        : choices[question.correctAnswer];

  return (
    <dialog
      ref={dialog}
      aria-labelledby="navta-question-dialog-title"
      onCancel={event => { event.preventDefault(); if (!saving) onClose(); }}
      className="m-auto max-h-[90vh] w-[min(42rem,calc(100%-2rem))] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-xl backdrop:bg-slate-950/70 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
    >
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 id="navta-question-dialog-title" className="text-xl font-bold">
          {preview ? "Student preview" : "Edit saved question"}
        </h2>
        <button type="button" className="admin-navta-secondary-button" onClick={onClose} disabled={saving}>Close</button>
      </div>

      {question.caseStudy?.passage && (
        <div className="mb-4 whitespace-pre-wrap rounded-xl border border-slate-300 p-3 dark:border-slate-700">
          <p className="mb-1 font-semibold">Case passage · Question {question.caseStudy.order + 1} of {question.caseStudy.size}</p>
          {renderText(question.caseStudy.passage)}
        </div>
      )}

      {preview ? (
        <div className="space-y-4">
          <p className="text-sm font-semibold">
            {written || question.customMarks ? `Maximum marks · ${question.maxMarks ?? 1}` : "Marks follow the test rules"}
          </p>
          <div className="whitespace-pre-wrap">{renderQuestion(question)}</div><CasePartsView parts={question.caseParts}/>
          {written || answerMode === "numeric" ? (
            <EditField label={written ? "Your answer" : "Numerical answer"}>
              {written ? <textarea rows={4} className={fieldClass} /> : <input type="number" step="any" className={fieldClass} />}
            </EditField>
          ) : (
            <fieldset className="space-y-2">
              <legend className="mb-2 text-sm font-medium">{answerMode === "multiple" ? "Select all that apply" : "Select one answer"}</legend>
              {(question.options || []).map((option, index) => (
                <label key={index} className="flex items-center gap-3 rounded-lg border border-slate-300 px-3 py-2 dark:border-slate-700">
                  <input name="preview-answer" type={answerMode === "multiple" ? "checkbox" : "radio"} />
                  <span>{option === choices[index] ? option : <>{choices[index]}. {renderText(option)}</>}</span>
                </label>
              ))}
            </fieldset>
          )}
          <button type="button" className="admin-navta-secondary-button" onClick={() => setShowFeedback(value => !value)}>
            {showFeedback ? "Hide answer and explanation" : "Show answer and explanation"}
          </button>
          {showFeedback && (
            <div className="space-y-2 whitespace-pre-wrap rounded-xl border border-slate-300 p-3 dark:border-slate-700">
              <p className="font-semibold">{written ? "Model answer" : "Correct answer"}</p>
              {renderText(feedback || "—")}
              {question.explanation && <p>{renderText(question.explanation)}</p>}
            </div>
          )}
        </div>
      ) : (
        <form className="space-y-4" onSubmit={save}>
          <EditField label="Response format">
            <select className={fieldClass} value={draft.responseFormat} onChange={event => setDraft(changeBankFormat(draft, event.target.value))}>
              {editableBankFormats(question).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </EditField>
          <EditField label="Question text">
            <MathTextField renderText={renderText} rows={4} className={fieldClass} value={draft.question}
              placeholder={imageOnly ? "Enter the question here if removing the printed image." : ""}
              onChange={event => update("question", event.target.value)} required={!imageOnly || !images.length} />
          </EditField>
          {draft.responseFormat === "matching" && (
            <MatchColumnsEditor value={draft.matchColumns} onChange={columns => update("matchColumns", columns)} />
          )}
          <QuestionAttachments images={images} onChange={setAttachments} disabled={saving} />
          <EditField label="Explanation shown to students">
            <MathTextField renderText={renderText} rows={3} className={fieldClass} value={draft.explanation} onChange={event => update("explanation", event.target.value)} />
          </EditField>
          <div className="grid gap-3 sm:grid-cols-2">
            <EditField label="Difficulty">
              <select className={fieldClass} value={draft.difficulty} onChange={event => update("difficulty", event.target.value)} disabled={Boolean(question.caseStudy?.id)}>
                {['Easy', 'Medium', 'Hard'].map(value => <option key={value}>{value}</option>)}
              </select>
            </EditField>
            <EditField label="Maximum marks">
              <input type="number" min="1" step="any" className={fieldClass} disabled={!!draft.caseParts.length}
                value={draft.caseParts.length ? draft.caseParts.reduce((n,p)=>n+Number(p.marks||0),0) : draft.maxMarks}
                onChange={event => setDraft({ ...draft, maxMarks: event.target.value, customMarks: !written })} required />
            </EditField>
          </div>
          {!written && <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" checked={draft.customMarks} onChange={event =>
              setDraft({ ...draft, customMarks: event.target.checked, maxMarks: event.target.checked ? draft.maxMarks : 1 })} />
            <span>Use these marks for this question. Leave unchecked to follow the test marking rules.</span>
          </label>}
          {written&&draft.responseFormat==='case-study'&&!question.caseStudy?.id&&!draft.caseParts.length&&<button type="button" onClick={()=>update('caseParts',defaultCaseParts())}>Use three-part subjective case template</button>}
          {!!draft.caseParts.length&&<CasePartsEditor parts={draft.caseParts} onChange={parts=>update('caseParts',parts)} draft={question.workflowStatus==='draft'}/>}
          {written && !draft.caseParts.length && (
            <>
              <EditField label="Model answer"><MathTextField renderText={renderText} rows={3} className={fieldClass} value={draft.modelAnswer} onChange={event => update("modelAnswer", event.target.value)} required /></EditField>
              <EditField label="Key points (one per line)"><MathTextField renderText={renderText} rows={3} className={fieldClass} value={draft.keyPoints} onChange={event => update("keyPoints", event.target.value)} required /></EditField>
              <EditField label="Marking instructions"><MathTextField renderText={renderText} rows={3} className={fieldClass} value={draft.evaluationInstructions} onChange={event => update("evaluationInstructions", event.target.value)} /></EditField>
            </>
          )}
          {!written && answerMode === "numeric" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <EditField label="Correct numerical answer"><input type="number" step="any" className={fieldClass} value={draft.value} onChange={event => update("value", event.target.value)} required /></EditField>
              <EditField label="Absolute tolerance"><input type="number" min="0" step="any" className={fieldClass} value={draft.tolerance} onChange={event => update("tolerance", event.target.value)} required /></EditField>
            </div>
          )}
          {!written && answerMode !== "numeric" && (
            <>
              {choices.map((letter, index) => (
                <EditField key={letter} label={`Choice ${letter}`}>
                  <MathTextField renderText={renderText} rows={2} className={fieldClass} value={draft.options[index]} onChange={event => update("options", draft.options.map((option, item) => item === index ? event.target.value : option))} required />
                </EditField>
              ))}
              {answerMode === "multiple" ? (
                <fieldset className="flex flex-wrap gap-3">
                  <legend className="mb-1 text-sm font-medium">Correct choices</legend>
                  {choices.map((letter, index) => (
                    <label key={letter} className="flex items-center gap-2">
                      <input type="checkbox" checked={draft.correctAnswers.includes(index)} onChange={event => update("correctAnswers", event.target.checked ? [...draft.correctAnswers, index] : draft.correctAnswers.filter(item => item !== index))} />{letter}
                    </label>
                  ))}
                </fieldset>
              ) : (
                <EditField label="Correct choice">
                  <select className={fieldClass} value={draft.correctAnswer} onChange={event => update("correctAnswer", event.target.value)} required>
                    <option value="">Select a choice</option>
                    {choices.map((letter, index) => <option key={letter} value={index}>{letter}</option>)}
                  </select>
                </EditField>
              )}
            </>
          )}
          {error && <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">{error}</p>}
          <button className="admin-navta-submit" type="submit" disabled={saving}>{saving ? "Saving…" : "Save changes"}</button>
        </form>
      )}
    </dialog>
  );
}
