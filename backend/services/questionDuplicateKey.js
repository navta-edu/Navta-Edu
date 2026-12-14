const { createHash } = require('node:crypto');

const text = value => String(value ?? '').normalize('NFC').trim().replace(/\s+/g, ' ');
const stem = value => text(value).replace(/^(?:(?:Q(?:uestion)?\.?\s*)\d+[a-z]?[.):]\s*|\d+[a-z]?[.)]\s+)(?=\S)/i, '').replace(/\[\[NAVTA_VISUAL\]\]/gi, '').trim();
function protectedGroup(question) {
  return Boolean(question?.caseStudy?.id || question?.caseParts?.length);
}
function imageIdentity(question) {
  const images = [question.questionImage, ...(Array.isArray(question.questionImages) ? question.questionImages : [])];
  const urls = [...new Set(images.map(image => text(image?.url)).filter(Boolean))];
  const hash = /^[a-f0-9]{64}$/i.test(question.imageContentHash || '') ? question.imageContentHash.toLowerCase() : '';
  if (hash && urls.length <= 1) return ['content-sha256', hash];
  if (urls.length) return ['urls', ...urls];
  if (question.hasVisual || question.visualType && !['none', 'text'].includes(question.visualType)) return null;
  return [];
}
function duplicateFingerprint(question) {
  if (!question || protectedGroup(question)) return '';
  const questionText = stem(question.question);
  const images = imageIdentity(question);
  if (!questionText || images === null) return '';
  const type = question.questionType || 'mcq';
  const mode = question.answerMode || 'single';
  const columns = question.matchColumns || {};
  const rows = value => (Array.isArray(value) ? value : []).map(row => [text(row.label), text(row.text)]);
  // Deliberately preserve option order. Label-dependent choices ("A and B")
  // cannot safely be reordered, even when their answer index was remapped.
  return JSON.stringify([
    text(question.subject), text(question.exam), text(question.classLevel), text(question.chapter),
    type, question.responseFormat || type, mode, questionText,
    (question.options || []).map(text),
    Number.isInteger(question.correctAnswer) ? question.correctAnswer : null,
    Array.isArray(question.correctAnswers) ? [...question.correctAnswers].sort((a, b) => a - b) : null,
    mode === 'numeric' ? [question.numericAnswer?.value ?? null, question.numericAnswer?.tolerance ?? null] : null,
    question.maxMarks ?? (type === 'mcq' ? 1 : null),
    text(question.modelAnswer), (question.keyPoints || []).map(text), text(question.evaluationInstructions), text(question.explanation),
    [text(columns.leftTitle), text(columns.rightTitle), rows(columns.left), rows(columns.right)], images,
  ]);
}
function duplicateHash(question) {
  const fingerprint = duplicateFingerprint(question);
  return fingerprint ? createHash('sha256').update(fingerprint).digest('hex') : '';
}
function scopeOf(question, scope) {
  if (scope?.institutions) throw Object.assign(new Error('Select an institution before changing questions.'), { statusCode: 403 });
  return scope?.system ? question.institution || null : scope?.institution || null;
}
module.exports = { text, stem, protectedGroup, duplicateFingerprint, duplicateHash, imageIdentity, scopeOf };
