const express = require('express');
const multer = require('multer');
const { protect, authorizeRoles } = require('../middleware/auth');
const access = require('../services/institutionAccess');
const ChapterRevision = require('../models/ChapterRevision');
const Job = require('../models/ChapterRevisionImportJob');
const revisionImport = require('../services/chapterRevisionImport');
const chapters = require('../config/navtaChapters');
const router = express.Router();
const activeStatuses = ['queued', 'processing'];
const staleAfter = 5 * 60 * 1000;
const isId = value => typeof value === 'string' && /^[a-f0-9]{24}$/i.test(value);
const interrupted = () => ({ message: 'This revision import was interrupted. Your saved chapter content has not changed. Please retry the import.',
  statusCode: 503, code: 'NAVTA_IMPORT_INTERRUPTED', retryable: true, retryAfter: 1 });
const interruption = () => ({ status: 'failed', active: false, completedAt: new Date(), error: interrupted(),
  progress: { stage: 'failed', message: interrupted().message } });

const wrap = handler => async (req, res) => {
  try { await handler(req, res); }
  catch (error) {
    if (error.name === 'ValidationError') return res.status(400).json({ message: 'Complete each flashcard and flowchart before saving.' });
    if (error.code === 11000) return res.status(409).json({ message: 'This chapter was updated elsewhere. Reload it before saving.' });
    if (error.statusCode === 403) return res.status(403).json({ message: error.message });
    const detail = revisionImport.publicError(error);
    res.status(detail.statusCode).json({ success: false, message: detail.message, error: detail });
  }
};

function adminTarget() {
  const scope = access.current();
  if (scope.institutions) throw Object.assign(new Error('Select an assigned institution before editing revision content.'), { statusCode: 403 });
  return scope.institution || null; // Main Admin All is the NAVTA library.
}
const scopedJob = (req, institution, jobId) => ({ _id: jobId, createdBy: req.user._id, institution });
const sameKey = (left, right) => ['subject', 'classLevel', 'exam', 'chapter'].every(name => left?.[name] === right?.[name]);
const sameInstitution = (left, right) => String(left || '') === String(right || '');
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: revisionImport.LIMITS.fileBytes, files: 1, fields: 10, fieldSize: 4000 } }).single('file');
const readUpload = (req, res, next) => upload(req, res, error => error ? res.status(400).json({ message: 'Choose one PDF up to 10 MB.' }) : next());

router.use(protect);
router.get('/config', (req, res) => res.json({ chapters, exams: ['Boards', 'NEET', 'JEE'], importLimits: { fileMegabytes: 10, pages: 12 }, schoolSyllabus: require('../config/ncertSchoolSyllabus.json') }));
router.get('/', wrap(async (req, res) => {
  const key = revisionImport.identity(req.query);
  if (!key) return res.status(400).json({ message: 'Choose a valid subject, class, preparation, and chapter.' });
  const institution = req.user.role === 'admin' ? adminTarget() : req.user.institution || null;
  let resource = institution ? await ChapterRevision.findOne({ ...key, institution, published: true }).select('-updatedBy').lean() : null;
  if (!resource) resource = await ChapterRevision.findOne({ ...key, institution: null, published: true }).select('-updatedBy').lean();
  res.json({ resource });
}));
router.get('/admin', authorizeRoles('admin'), wrap(async (req, res) => {
  const key = revisionImport.identity(req.query);
  if (!key) return res.status(400).json({ message: 'Choose a valid chapter.' });
  res.json({ resource: await ChapterRevision.findOne({ ...key, institution: adminTarget() }).select('-updatedBy').lean() });
}));
router.put('/', authorizeRoles('admin'), wrap(async (req, res) => {
  const key = revisionImport.identity(req.body);
  const data = revisionImport.content(req.body || {});
  if (!key || !data || typeof req.body.published !== 'boolean' || !Number.isSafeInteger(req.body.revision) || req.body.revision < 0) {
    return res.status(400).json({ message: 'Choose a chapter and complete each flashcard and flowchart. Flowcharts need 2–30 steps.' });
  }
  if (req.body.published && !data.cards.length && !data.flowcharts.length) return res.status(400).json({ message: 'Add at least one flashcard or flowchart before publishing.' });
  const institution = adminTarget();
  await ChapterRevision.init();
  let resource;
  if (req.body.revision === 0) {
    resource = await ChapterRevision.create({ ...key, institution, ...data, published: req.body.published, updatedBy: req.user._id });
  } else {
    resource = await ChapterRevision.findOneAndUpdate({ ...key, institution, revision: req.body.revision },
      { $set: { ...data, published: req.body.published, updatedBy: req.user._id }, $inc: { revision: 1 } }, { new: true, runValidators: true });
    if (!resource) return res.status(409).json({ message: 'This chapter was updated elsewhere. Reload it before saving.' });
  }
  res.json({ resource });
}));

async function runJob(job, input, institution, owner) {
  const where = { _id: job._id, createdBy: owner, institution, status: 'processing', active: true };
  let heartbeat;
  let progressWrites = Promise.resolve();
  const progress = value => {
    const safe = { stage: value.stage, message: value.message,
      ...(Number.isFinite(value.completedPages) ? { completedPages: value.completedPages } : {}),
      ...(Number.isFinite(value.totalPages) ? { totalPages: value.totalPages } : {}) };
    progressWrites = progressWrites.then(() => Job.updateOne(where, { $set: { progress: safe, heartbeatAt: new Date() } }))
      .catch(() => { console.warn('Revision import progress could not be recorded.'); });
  };
  try {
    const started = await Job.findOneAndUpdate({ ...where, status: 'queued' }, { $set: {
      status: 'processing', heartbeatAt: new Date(), progress: { stage: 'starting', message: 'Preparing the revision draft.' },
    } }, { new: true });
    if (!started) return;
    heartbeat = setInterval(() => {
      Promise.resolve(Job.updateOne(where, { $set: { heartbeatAt: new Date() } }))
        .catch(() => { console.warn('Revision import heartbeat could not be recorded.'); });
    }, 30000);
    heartbeat.unref?.();
    const result = await (job.kind === 'pdf' ? revisionImport.importPdf({ ...input, onProgress: progress }) : revisionImport.generateDraft({ ...input, onProgress: progress }));
    await progressWrites;
    const missing = result.documentInfo?.failedPages?.length || result.documentInfo?.truncated || result.documentInfo?.contentTruncated;
    const empty = !result.draft.cards.length && !result.draft.flowcharts.length;
    const message = empty ? 'No chapter-relevant revision content was found in the supplied material.' : missing
      ? 'A partial revision draft is ready. Review the skipped pages and import limits before saving.' : 'The revision draft is ready to review. Save explicitly to keep it.';
    await Job.findOneAndUpdate(where, { $set: { status: 'completed', active: false, completedAt: new Date(), heartbeatAt: new Date(),
      draft: result.draft, documentInfo: result.documentInfo, error: null, progress: { stage: 'completed', message } } });
  } catch (error) {
    await progressWrites;
    const detail = revisionImport.publicError(error);
    try {
      await Job.findOneAndUpdate(where, { $set: { status: 'failed', active: false, completedAt: new Date(), heartbeatAt: new Date(),
        error: detail, documentInfo: error.documentInfo || null, progress: { stage: 'failed', message: detail.message } } });
    } catch { console.warn('Revision import failure could not be recorded.'); }
  } finally {
    if (heartbeat) clearInterval(heartbeat);
  }
}

async function startJob(req, res, kind, input) {
  const institution = adminTarget();
  const owner = req.user._id;
  await Job.init();
  await access.system(() => Job.updateMany({ createdBy: owner, active: true, status: { $in: activeStatuses },
    heartbeatAt: { $lt: new Date(Date.now() - staleAfter) } }, { $set: interruption() }));
  let job;
  try {
    job = await Job.create({ createdBy: owner, institution, kind, key: input.key, output: input.output,
      status: 'queued', active: true, heartbeatAt: new Date(), progress: { stage: 'queued', message: 'Revision draft is queued.' } });
  } catch (error) {
    if (error.code !== 11000) throw error;
    const existing = await access.system(() => Job.findOne({ createdBy: owner, active: true }).lean());
    const resume = existing && sameInstitution(existing.institution, institution) && sameKey(existing.key, input.key);
    return res.status(429).json({ success: false, code: 'NAVTA_REVISION_ACTIVE', message: 'A revision draft is already running. Check that draft before starting another.',
      ...(resume ? { jobId: String(existing._id), status: existing.status, kind: existing.kind, key: existing.key, output: existing.output, progress: existing.progress } : {}) });
  }
  res.status(202).json({ success: true, jobId: String(job._id), status: job.status, key: input.key, output: input.output, kind, progress: job.progress });
  setImmediate(() => access.storage.run({ institution, userId: String(owner) }, () => runJob(job, input, institution, owner)));
}

router.post('/generate', authorizeRoles('admin'), wrap(async (req, res) => {
  const key = revisionImport.identity(req.body);
  const output = revisionImport.outputMode(req.body?.output);
  const source = req.body?.source ?? '';
  if (!key || !output || typeof source !== 'string' || source.length > 30000) return res.status(400).json({ message: 'Choose a valid chapter, output type, and up to 30,000 characters of source notes.' });
  await startJob(req, res, 'generate', { key, output, source });
}));
router.post('/import-pdf', authorizeRoles('admin'), readUpload, wrap(async (req, res) => {
  const key = revisionImport.identity(req.body);
  const output = revisionImport.outputMode(req.body?.output);
  if (!key || !output) return res.status(400).json({ message: 'Choose a valid chapter and revision output type.' });
  revisionImport.validatePdf(req.file);
  const range = revisionImport.pageRange(req.body);
  await startJob(req, res, 'pdf', { key, output, file: { originalname: req.file.originalname, buffer: req.file.buffer }, ...range });
}));
router.get('/import-jobs/:jobId', authorizeRoles('admin'), wrap(async (req, res) => {
  if (!isId(req.params.jobId)) return res.status(404).json({ message: 'Revision import not found.' });
  const where = scopedJob(req, adminTarget(), req.params.jobId);
  let job = await Job.findOne(where).lean();
  if (!job) return res.status(404).json({ message: 'Revision import not found.' });
  if (activeStatuses.includes(job.status) && new Date(job.heartbeatAt).getTime() < Date.now() - staleAfter) {
    const changed = await Job.findOneAndUpdate({ ...where, status: job.status, active: true, heartbeatAt: job.heartbeatAt },
      { $set: interruption() }, { new: true }).lean();
    job = changed || await Job.findOne(where).lean();
    if (!job) return res.status(404).json({ message: 'Revision import not found.' });
  }
  res.json({ success: job.status !== 'failed', jobId: String(job._id), status: job.status, kind: job.kind, key: job.key, output: job.output,
    progress: job.progress, documentInfo: job.documentInfo || null,
    ...(job.status === 'completed' ? { draft: job.draft } : {}),
    ...(job.status === 'failed' ? { message: job.error?.message, error: job.error } : {}) });
}));
module.exports = router;
