export const QUESTION_FORMATS = [
  ['mcq', 'MCQ / Objective', 'mcq'],
  ['very-short', 'Very Short Answer', 'short'],
  ['short', 'Short Answer', 'short'],
  ['long', 'Long Answer', 'long'],
  ['essay', 'Essay / Extended Answer', 'long'],
  ['fill-blank', 'Fill in the Blanks', 'short'],
  ['true-false', 'True / False with Reason', 'short'],
  ['statement-based','Statement Based','mcq'],
  ['true-false-objective','True / False Objective','mcq'],
  ['assertion-reason', 'Assertion and Reason', 'mcq'],
  ['case-study', 'Case Study', null],
  ['diagram-based', 'Diagram Based', null],
  ['numeric', 'Numerical Answer', 'mcq'],
  ['multiple', 'Multiple Correct Answers', 'mcq'],
  ['matching', 'Match the Columns', 'mcq'],
];
export function questionFormat(question) {
  if (question.paperFormat) return question.paperFormat;
  if (question.responseFormat) return question.responseFormat;
  if (question.caseStudy?.id) return 'case-study';
  if (question.matchColumns?.left?.length) return 'matching';
  if (['numeric', 'multiple'].includes(question.answerMode)) return question.answerMode;
  if (/assertion\s*\(a\)/i.test(question.question || '') && /reason\s*\(r\)/i.test(question.question || '')) return 'assertion-reason';
  return question.questionType || 'mcq';
}
export function formatLabel(value) {
  return QUESTION_FORMATS.find(format => format[0] === value)?.[1] || 'MCQ / Objective';
}
export function sectionLetter(index) {
  let label = '';
  for (let value = index + 1; value > 0; value = Math.floor((value - 1) / 26)) label = String.fromCharCode(65 + (value - 1) % 26) + label;
  return label;
}
export function compatibleFormats(question) {
  if(question.caseParts?.length)return QUESTION_FORMATS.filter(([value])=>value==='case-study');
  const type = question.questionType || 'mcq';
  return QUESTION_FORMATS.filter(([value, , core]) => (!core || core === type) &&
    (!['numeric', 'multiple', 'matching'].includes(value) || questionFormat(question) === value) &&
    (!['numeric', 'multiple', 'matching'].includes(questionFormat(question)) || value === questionFormat(question)));
}
export function usedQuestionIds(questions) {
  return new Set(questions.flatMap(question => [question._id, question.orQuestion?._id].filter(Boolean)));
}
export function canUseAlternative(slot, candidate, questions, allowStructured=false) {
  return (!slot.caseParts?.length&&!candidate.caseParts?.length||allowStructured&&slot.caseParts?.length&&candidate.caseParts?.length&&Number(slot.paperMarks??slot.maxMarks)===Number(candidate.maxMarks)) && !slot.caseStudy?.id && !candidate.caseStudy?.id && !usedQuestionIds(questions).has(candidate._id) &&
    (slot.questionType || 'mcq') === (candidate.questionType || 'mcq') && (slot.answerMode || 'single') === (candidate.answerMode || 'single') &&
    slot.subject === candidate.subject && (slot.exam || slot.preparation) === (candidate.exam || candidate.preparation) &&
    slot.classLevel === candidate.classLevel && questionFormat(slot) === questionFormat(candidate);
}
