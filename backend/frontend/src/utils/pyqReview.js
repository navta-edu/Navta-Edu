import { emptyMatchColumns, validMatchColumns, matchingStem } from './matchingColumns.js';

// Existing records have stable IDs. Suggest removal only for complete,
// identical rows and let the editor explicitly remove the extra IDs.
export function savedPaperCopies(rows) {
  const seen = new Map();
  const copies = [];
  rows.forEach((row, index) => {
    if (!row._id || !row.question?.trim() || row.caseParts?.length || row.caseStudy?.id ||
        row.questionImages?.some(image => image.file || !image.url) || pyqReviewError(row)) return;
    if ((row.question.includes('[[NAVTA_VISUAL]]') || row.hasVisual) && !row.questionImages?.length) return;
    const key = JSON.stringify([
      row.subject, row.chapter, row.classLevel, row.difficulty, row.questionType, row.responseFormat,
      row.question.trim(), row.options, row.answerMode, row.correctAnswer, row.correctAnswers,
      row.numericAnswer, row.matchColumns, row.explanation, row.modelAnswer, row.keyPoints,
      row.evaluationInstructions, Number(row.maxMarks), Boolean(row.customMarks),
      (row.questionImages || []).map(image => [image.url, image.altText || ''])
    ]);
    if (seen.has(key)) copies.push({ id: row._id, number: index + 1, original: seen.get(key) });
    else seen.set(key, index + 1);
  });
  return copies;
}

export function reviewQuestion(raw = {}, defaults = {}) {
  const isMatching = raw.responseFormat === 'matching' || raw.matchColumns?.left?.length || raw.isMatchColumnQuestion;
  const type = isMatching ? 'mcq' : raw.questionType || 'mcq';
  const images = [raw.questionImage, ...(raw.questionImages || [])];
  const seen = new Set();
  return {
    ...raw,
    question: matchingStem(raw.question || '', raw.matchColumns).replace(/\[\[NAVTA_VISUAL\]\]/g, '').trim(),
    reviewId: crypto.randomUUID(), include: true, questionType: type,
    responseFormat: isMatching ? 'matching' : raw.responseFormat || type,
    matchColumns: isMatching ? raw.matchColumns || emptyMatchColumns() : undefined,
    questionImage: undefined,
    questionImages: images.filter(image => {
      if (!image?.url || seen.has(image.url)) return false;
      seen.add(image.url);
      return true;
    }),
    subject: /^(maths?|mathematics)$/i.test(raw.subject || '') ? 'Maths' : raw.subject || defaults.subject || '',
    chapter: raw.chapter || defaults.chapter || '', classLevel: raw.classLevel || defaults.classLevel || '',
    maxMarks: raw.maxMarks ?? ({ short: 3, long: 5 }[type] || 1),
    options: raw.options || ['', '', '', ''],
  };
}

export function changeReviewType(row, next) {
  const matching = next === 'matching';
  const type = matching ? 'mcq' : next;
  return {
    questionType: type, responseFormat: next, isMatchColumnQuestion: matching,
    matchColumns: matching ? row.matchColumns || emptyMatchColumns() : undefined,
    options: type === 'mcq' ? Array.from({ length: 4 }, (_, i) => row.options?.[i] || '') : [],
    correctAnswer: type === 'mcq' ? row.correctAnswer ?? null : null,
    answerMode: 'single', customMarks: type === 'mcq' && row.customMarks === true,
    maxMarks: row.customMarks || type === row.questionType ? row.maxMarks : ({ short: 3, long: 5 }[type] || 1),
  };
}

export function pyqReviewError(row, bank = false) {
  if (!row.question?.trim() && !row.questionImages?.length) return 'Add question text or a diagram.';
  if (!(Number(row.maxMarks) >= (bank ? 1 : 0.01)) || !Number.isFinite(Number(row.maxMarks))) {
    return bank ? 'Question Bank marks must be at least 1.' : 'Enter marks of at least 0.01.';
  }
  if (row.responseFormat === 'matching' && !validMatchColumns(row.matchColumns)) return 'Complete both matching columns with 2 to 10 labelled entries.';
  if (row.questionType === 'mcq') {
    const count = row.responseFormat === 'true-false-objective' ? 2 : 4;
    if (row.options?.length !== count || !row.options.every(option => option?.trim())) return 'Complete all answer choices.';
  }
  return '';
}

// Upload only on save. Preserve files in the local review until that point.
// Cache successful uploads through a retry of a failed paper save.
export async function serializeReview(rows, upload, cache) {
  const payload = [];
  for (const { reviewId, include, questionImage, ...row } of rows) {
    const questionImages = [];
    for (const image of row.questionImages || []) {
      let saved = image;
      if (image.file) {
        if (!cache.has(image.file)) cache.set(image.file, await upload(image.file));
        saved = cache.get(image.file);
      }
      if (!saved?.url) throw new Error('An image is missing. Replace it or choose Remove image.');
      questionImages.push({ url: saved.url, altText: image.altText || '' });
    }
    payload.push({ ...row, maxMarks: Number(row.maxMarks), questionImages });
  }
  return payload;
}
