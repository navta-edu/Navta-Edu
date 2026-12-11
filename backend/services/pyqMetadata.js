const mongoose = require('mongoose');
const Subject = require('../models/Subject');
const Chapter = require('../models/Chapter');
const { COMBINED_SENIOR_CLASS } = require('./preparationScope');
const text = value => String(value ?? '').trim();
const competitiveExam = value => /\bneet\b/i.test(text(value)) ? 'NEET' : /\bjee\b/i.test(text(value)) ? 'JEE' : '';
const normalizeClass = value => {
  const compact = text(value).toLowerCase().replace(/\s+/g, '');
  return /^(?:class)?(?:11(?:th)?|xi)$/.test(compact) ? 'Class 11' : /^(?:class)?(?:12(?:th)?|xii)$/.test(compact) ? 'Class 12' : text(value);
};
const invalid = message => Object.assign(new Error(message), { statusCode: 400 });

async function buildPYQFields(input = {}, existing = null, { allowMissingPdf = false } = {}) {
  const value = (key, fallback) => input[key] === undefined ? existing?.[key] ?? fallback : input[key];
  const title = text(value('title', '')), examName = text(value('examName', ''));
  const yearInput = value('year', ''), year = text(yearInput) ? Number(yearInput) : NaN;
  const pdfUrl = text(value('pdfUrl', ''));
  const metadata = require('./pyqPaperBank').metadata({ ...input, examName }, existing || {});
  const subject = input.subjectId === undefined ? existing?.subject : input.subjectId;
  const chapter = (input.chapterId === undefined ? existing?.chapter : input.chapterId) || null;
  if (!title || !examName || !Number.isInteger(year) || year < 1 || year > 9999) throw invalid('Enter a paper title, exam name, and valid exam year.');
  if (!pdfUrl && !existing && !allowMissingPdf) throw invalid('Add a PDF link for the paper.');
  if (pdfUrl) {
    let valid = false;
    try { valid = ['http:', 'https:'].includes(new URL(pdfUrl).protocol); } catch { /* Invalid URL. */ }
    if (!valid) throw invalid('Enter an HTTP or HTTPS PDF link.');
  }
  if (metadata.paperScope === 'full') return { ...metadata, title, examName, year, pdfUrl, subject: null, chapter: null };
  if (!mongoose.isObjectIdOrHexString(subject) || !await Subject.exists({ _id: subject })) throw invalid('Select a valid subject.');
  if (chapter) {
    if (!mongoose.isObjectIdOrHexString(chapter)) throw invalid('Select a valid chapter.');
    const linked = await Chapter.findOne({ _id: chapter, subject }).lean();
    if (!linked) throw invalid('Select a chapter that belongs to the subject.');
    if (metadata.classLevel && metadata.classLevel !== COMBINED_SENIOR_CLASS && normalizeClass(linked.classLevel) !== metadata.classLevel) throw invalid('Select a chapter from the chosen class.');
  }
  return { ...metadata, title, examName, year, pdfUrl, subject, chapter };
}

module.exports = { buildPYQFields, competitiveExam, normalizeClass };
