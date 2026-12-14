const multer = require('multer');
const PYQ = require('../models/PYQ');
const { buildPYQFields, normalizeClass, competitiveExam } = require('../services/pyqMetadata');
const { SENIOR_CLASSES, COMBINED_SENIOR_CLASS } = require('../services/preparationScope');
const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const validId = value => /^[a-f0-9]{24}$/i.test(String(value || ''));
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 20 } }).single('file');
function readUpload(req, res, next) {
  upload(req, res, failure => failure ? res.status(400).json({ message: 'Choose one PDF up to 10 MB.' }) : next());
}
function readAllowed(req, paper) {
  if (req.user?.role !== 'student' || !paper.institution) return true;
  if (paper.section && paper.section !== (req.user.section || '')) return false;
  if (!paper.classLevel || paper.classLevel === req.user.classLevel) return true;
  return Boolean(competitiveExam(paper.examAuthority || paper.examName)) && SENIOR_CLASSES.includes(req.user.classLevel) &&
    [...SENIOR_CLASSES, COMBINED_SENIOR_CLASS].includes(paper.classLevel);
}
async function uploadPaper(req, res) {
  try {
    if (!req.file || !/\.pdf$/i.test(req.file.originalname || '') || req.file.buffer.toString('ascii', 0, 5) !== '%PDF-') throw fail('Choose a valid PDF up to 10 MB.');
    const existing = req.params.id ? await PYQ.findOne({ _id: validId(req.params.id) ? req.params.id : null, archivedAt: null }).select('+questions') : null;
    if (req.params.id && !existing) throw fail('Paper not found.', 404);
    if (existing && Number(req.body.version) !== (existing.__v || 0)) throw fail('The paper changed. Reopen it before uploading the PDF.', 409);
    if (existing?.privateFile?.size && existing.questionCount) throw fail('This PDF already has scanned questions. Upload a new paper to keep the original source unchanged.', 409);
    if (req.file.buffer.length + Buffer.byteLength(JSON.stringify(existing?.questions || []), 'utf8') > 14 * 1024 * 1024) throw fail('This PDF and the saved questions are too large together. Upload a smaller PDF as a separate paper.');
    const fields = await buildPYQFields(req.body, existing?.toObject() || null, { allowMissingPdf: true, allowCreateSubject: true });
    if (!fields.classLevel || fields.paperKind === 'unclassified') throw fail('Choose a paper class and classify the PDF as an actual PYQ, SQP or practice paper.');
    const name = String(req.file.originalname).replace(/[\\/\u0000-\u001f\u007f]/g, '_').slice(0, 160);
    const values = { ...fields, pdfUrl: '', privateFile: { name, size: req.file.buffer.length, data: req.file.buffer } };
    if (existing) await new PYQ({ ...existing.toObject(), ...values }).validate();
    const paper = existing ? await PYQ.findOneAndUpdate({ _id: existing._id, __v: existing.__v || 0, archivedAt: null },
      { $set: values, $inc: { __v: 1 } }, { new: true })
      : await PYQ.create({ ...values, uploadedBy: req.user._id || req.user.id });
    if (!paper) throw fail('The paper changed. Reopen it before uploading the PDF.', 409);
    await require('../services/adminActivity').recordAdminActivity(req.user, 'Uploaded PDF', 'PYQ', paper._id);
    return res.status(201).json({ success: true, id: String(paper._id), version: paper.__v || 0,
      paper: { _id: paper._id, title: paper.title, paperKind: paper.paperKind, classLevel: paper.classLevel, privateFile: { name, size: paper.privateFile.size } } });
  } catch (failure) {
    return res.status(failure.statusCode || (failure.name === 'ValidationError' ? 400 : 500)).json({ message: failure.statusCode ? failure.message : 'The PDF could not be saved. Check the paper details and try again.' });
  }
}
async function downloadPaper(req, res) {
  try {
    if (!validId(req.params.id)) throw fail('Paper attachment not found.', 404);
    const paper = await PYQ.findOne({ _id: req.params.id, archivedAt: null }).select('+privateFile.data');
    if (!paper?.privateFile?.data || !readAllowed(req, paper)) throw fail('Paper attachment not found.', 404);
    res.set({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }).type('application/pdf')
      .attachment(paper.privateFile.name || 'question-paper.pdf').send(paper.privateFile.data);
  } catch (failure) {
    res.status(failure.statusCode || 500).json({ message: failure.statusCode ? failure.message : 'The PDF could not be downloaded.' });
  }
}
async function scanPaper(req, res) {
  try {
    if (!validId(req.params.id)) throw fail('Paper attachment not found.', 404);
    const paper = await PYQ.findOne({ _id: req.params.id, archivedAt: null }).select('+privateFile.data').populate('subject', 'name');
    if (!paper?.privateFile?.data) throw fail('Upload the original PDF before scanning.', 404);
    const hint = normalizeClass(req.body?.classLevel || '');
    if (hint && !require('../config/classLevels.json').includes(hint)) throw fail('Choose a valid class hint.');
    const exam = competitiveExam(paper.examAuthority || paper.examName);
    if (exam && hint && !SENIOR_CLASSES.includes(hint)) throw fail('NEET and JEE use Class 11 and Class 12.');
    req.file = { originalname: paper.privateFile.name || 'paper.pdf', mimetype: 'application/pdf', buffer: paper.privateFile.data, size: paper.privateFile.size };
    req.pyqPaper = paper;
    req.body = { startPage: req.body?.startPage, endPage: req.body?.endPage,
      subject: paper.paperScope === 'full' ? '' : paper.subject?.name || '', exam: exam || 'Boards',
      classLevel: hint || (paper.classLevel === COMBINED_SENIOR_CLASS ? '' : paper.classLevel) };
    return require('./navtaTestController').importQuestionsWithAI(req, res);
  } catch (failure) {
    return res.status(failure.statusCode || 500).json({ message: failure.statusCode ? failure.message : 'The saved PDF could not be scanned.' });
  }
}
module.exports = { readUpload, uploadPaper, downloadPaper, scanPaper, readAllowed };
