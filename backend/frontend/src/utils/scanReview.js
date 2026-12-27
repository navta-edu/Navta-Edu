import { getAuthenticatedHeaders } from './portalTest.js';
import { emptyMatchColumns, matchingStem, validMatchColumns } from './matchingColumns.js';

export async function uploadReviewImage(file, path = '/api/navta-test/import/image') {
  if (!['/api/navta-test/import/image', '/api/admin/pyqs/review-image'].includes(path)) throw new Error('Invalid image upload path.');
  const body = new FormData();
  body.append('image', file);
  const response = await fetch(path, {
    method: 'POST', credentials: 'include', headers: getAuthenticatedHeaders(), body
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.questionImage?.url) {
    throw new Error(data.message || 'Could not upload the image. The current images are unchanged.');
  }
  return data.questionImage;
}

export function setScanImages(question, images) {
  const primary = images[0] || null;
  const replaced = !primary || primary.url !== question.questionImage?.url;
  return {
    ...question,
    questionImage: primary,
    questionImages: images,
    hasVisual: Boolean(primary),
    visualType: primary ? (question.visualType && question.visualType !== 'none' ? question.visualType : 'other') : 'none',
    ...(replaced && {
      originalAIQuestionImage: null, adminImageCrop: undefined, imageCropSource: undefined,
      image: null, imageUrl: '', questionImageUrl: '', imageData: null, images: [], visual: null,
      imageCrop: null, imageSource: null, visualSource: null, visualDescription: primary?.altText || ''
    }),
    visualWarning: '', visualReviewReason: ''
  };
}

export function changeScanFormat(question, format) {
  const matching = format === 'matching';
  const questionType = matching ? 'mcq' : format;
  const next = { ...question, questionType, responseFormat: format, isMatchColumnQuestion: matching, importValidationError: '',
    question: matchingStem(question.question, question.matchColumns),
    matchColumns: matching ? (question.matchColumns?.left?.length ? question.matchColumns : emptyMatchColumns()) : undefined };
  if (questionType === 'mcq') {
    next.options = Array.from({ length: 4 }, (_, i) => question.options?.[i] || '');
    next.correctAnswer = Number.isInteger(question.correctAnswer) ? question.correctAnswer : null;
  }
  return next;
}

export function newScanQuestion(hints, previous, format = 'mcq') {
  const fields = Object.fromEntries(['subject', 'exam', 'classLevel', 'chapter'].map(key =>
    [key, previous?.[key] || hints?.[key] || '']));
  return changeScanFormat({
    ...fields, _importReviewId: crypto.randomUUID(), question: '', difficulty: 'Medium',
    options: [], correctAnswer: null, explanation: '', modelAnswer: '', keyPoints: [],
    needsReview: true, customMarks: false
  }, format);
}

export function scanError(question) {
  if (question.responseFormat === 'matching') {
    if (!validMatchColumns(question.matchColumns)) return 'Complete both matching columns with 2–10 entries and unique labels.';
    const options = new Set((question.options || []).map(text => text?.trim()).filter(Boolean));
    if (options.size !== 4 || ![0, 1, 2, 3].includes(question.correctAnswer)) {
      return 'Enter four different matching choices and select the correct answer.';
    }
  }
  if (question.maxMarks != null && question.maxMarks !== '' &&
      (!Number.isFinite(Number(question.maxMarks)) || Number(question.maxMarks) < 1)) return 'Use at least 1 mark.';
  return '';
}
