import { compatibleFormats, questionFormat, QUESTION_FORMATS } from "./questionFormats.js";
import { matchingStem } from "./matchingColumns.js";

export const visualMarker = "[[NAVTA_VISUAL]]";

export function editableBankFormats(question) {
  const matching = !question.caseStudy?.id && !question.caseParts?.length &&
    (question.questionType || "mcq") === "mcq" && (question.answerMode || "single") === "single";
  if (!matching) return compatibleFormats(question);
  return QUESTION_FORMATS.filter(([id, , type]) =>
    (!type || type === "mcq") && id !== "multiple" && id !== "numeric"
  ).map(([id, label]) => [id, id === "matching" ? "Match the Following" : label]);
}

export function editableBankFormat(question) {
  return question.matchColumns?.left?.length ? "matching" : questionFormat(question);
}

export function editableBankText(question) {
  const text = matchingStem(question.question || "", question.matchColumns);
  return text.trim() === visualMarker ? "" : text;
}

export function changeBankFormat(draft, responseFormat) {
  const next = { ...draft, responseFormat };
  if (responseFormat === "true-false-objective") {
    next.options = ["True", "False", "", ""];
    next.correctAnswer = "";
  } else if (draft.responseFormat === "true-false-objective") {
    next.options = ["", "", "", ""];
    next.correctAnswer = "";
  }
  return next;
}

export function bankMarks(draft, written) {
  if (draft.caseParts?.length) {
    return { maxMarks: draft.caseParts.reduce((sum, item) => sum + Number(item.marks), 0) };
  }
  if (written) return { maxMarks: Number(draft.maxMarks) };
  return { maxMarks: Number(draft.maxMarks), customMarks: Boolean(draft.customMarks) };
}
