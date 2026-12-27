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
  // An image-only crop has no text beyond the visual marker. Never collapse
  // missing diagrams, but identical image bytes and answer keys are copies.
  if (images === null || (!questionText && !images.length)) return '';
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
    ...(type === 'mcq' && question.customMarks === true ? ['custom-marks'] : []),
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
// Before a PDF crop exists, a bounding box alone cannot prove that two
// diagrams are identical. Defer those and incomplete scans to final review.
function removeScanDuplicates(questions = []) {
  const seen = new Set();
  return (Array.isArray(questions) ? questions : []).filter(question => {
    if (!question || question.drop || question.visualBoundingBox || question.hasVisual ||
        question.questionType === 'mcq' && !question.options?.length) return true;
    const key = duplicateFingerprint(question);
    if (!key) return true;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
module.exports = { text, stem, protectedGroup, duplicateFingerprint, duplicateHash, imageIdentity, scopeOf, removeScanDuplicates };
