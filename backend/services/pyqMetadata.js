const mongoose = require('mongoose');
const Subject = require('../models/Subject');
const Chapter = require('../models/Chapter');
const { createHash } = require('node:crypto');
const subjectCatalog = require('./subjectCatalog');
const { COMBINED_SENIOR_CLASS } = require('./preparationScope');
const text = value => String(value ?? '').trim();
const competitiveExam = value => /\bneet\b/i.test(text(value)) ? 'NEET' : /\bjee\b/i.test(text(value)) ? 'JEE' : '';
const normalizeClass = value => {
  const compact = text(value).toLowerCase().replace(/\s+/g, '');
  return /^(?:class)?(?:11(?:th)?|xi)$/.test(compact) ? 'Class 11' : /^(?:class)?(?:12(?:th)?|xii)$/.test(compact) ? 'Class 12' : text(value);
};
const invalid = message => Object.assign(new Error(message), { statusCode: 400 });
function configuredSubject(value) {
  const input = text(value);
  const names = require('../config/navtaChapters').getSubjectNames();
  const staticId = /^navta-subject-(\d+)$/.exec(input);
  if (staticId) return names[Number(staticId[1]) - 1] || '';
  const canonical = subjectCatalog.name(input);
  return names.includes(canonical) ? canonical : '';
}
async function resolvePYQSubject(value, { allowCreate = false, allowMissing = false, existingId } = {}) {
  if (mongoose.isObjectIdOrHexString(value)) {
    if (await Subject.exists({ _id: value })) return value;
    throw invalid('Select a valid subject.');
  }
  const name = configuredSubject(value);
  if (!name) throw invalid('Select a valid subject.');
  // A cached static choice for the same subject must not relink an existing
  // paper from its original alias row to another canonical database row.
  if (existingId && mongoose.isObjectIdOrHexString(existingId)) {
    const original = await Subject.findById(existingId).select('name').lean();
    if (original && subjectCatalog.name(original.name) === name) return existingId;
  }
  const find = async () => {
    const ids = await subjectCatalog.ids(name);
    if (!ids.length) return null;
    const rows = await Subject.find({ _id: { $in: ids } }).select('_id name').sort({ _id: 1 }).lean();
    return (rows.find(row => row.name === name) || rows[0])?._id || null;
  };
  const found = await find();
  if (found) return found;
  if (!allowCreate) {
    if (allowMissing) return null;
    throw invalid('Save this configured subject with the paper before selecting it.');
  }
  await Subject.init();
  const hash = createHash('sha256').update(name).digest('hex');
  const codes = ['NAVTA_' + name.toUpperCase().replace(/[^A-Z0-9]+/g, '_'), 'NAVTA_PYQ_' + hash.slice(0, 16), 'NAVTA_PYQ_' + hash.slice(0, 32)];
  for (const code of codes) {
    try {
      const row = await Subject.findOneAndUpdate({ name }, { $setOnInsert: { name, code,
        category: name === 'Social Science' ? 'General' : 'Science', isActive: true } }, { upsert: true, new: true, runValidators: true });
      return row._id;
    } catch (error) {
      if (error.code !== 11000) throw error;
      const reused = await find();
      if (reused) return reused;
      // A pre-existing custom subject may own a generated code. Never merge
      // subjects by that code; try the stable canonical-name hash instead.
    }
  }
  throw invalid('The subject catalog changed. Refresh the paper form and try again.');
}

async function buildPYQFields(input = {}, existing = null, { allowMissingPdf = false, allowCreateSubject = false } = {}) {
  const value = (key, fallback) => input[key] === undefined ? existing?.[key] ?? fallback : input[key];
  const title = text(value('title', '')), examName = text(value('examName', ''));
  const yearInput = value('year', ''), year = text(yearInput) ? Number(yearInput) : NaN;
  const pdfUrl = text(value('pdfUrl', ''));
  const metadata = require('./pyqPaperBank').metadata({ ...input, examName }, existing || {});
  const subjectInput = input.subjectId === undefined ? existing?.subject : input.subjectId;
  const chapter = (input.chapterId === undefined ? existing?.chapter : input.chapterId) || null;
  if (!title || !examName || !Number.isInteger(year) || year < 1 || year > 9999) throw invalid('Enter a paper title, exam name, and valid exam year.');
  if (!pdfUrl && !existing && !allowMissingPdf) throw invalid('Add a PDF link for the paper.');
  if (pdfUrl) {
    let valid = false;
    try { valid = ['http:', 'https:'].includes(new URL(pdfUrl).protocol); } catch { /* Invalid URL. */ }
    if (!valid) throw invalid('Enter an HTTP or HTTPS PDF link.');
  }
  if (metadata.paperScope === 'full') return { ...metadata, title, examName, year, pdfUrl, subject: null, chapter: null };
  let linked;
  if (chapter) {
    if (!mongoose.isObjectIdOrHexString(chapter)) throw invalid('Select a valid chapter.');
    linked = await Chapter.findOne({ _id: chapter, ...(mongoose.isObjectIdOrHexString(subjectInput) ? { subject: subjectInput } : {}) }).lean();
    if (!linked) throw invalid('Select a chapter that belongs to the subject.');
    if (metadata.classLevel && metadata.classLevel !== COMBINED_SENIOR_CLASS && normalizeClass(linked.classLevel) !== metadata.classLevel) throw invalid('Select a chapter from the chosen class.');
  }
  const subject = await resolvePYQSubject(subjectInput, { allowCreate: allowCreateSubject && !chapter, existingId: existing?.subject });
  if (linked && linked.subject && String(linked.subject) !== String(subject)) throw invalid('Select a chapter that belongs to the subject.');
  return { ...metadata, title, examName, year, pdfUrl, subject, chapter };
}

module.exports = { buildPYQFields, competitiveExam, normalizeClass, configuredSubject, resolvePYQSubject };
