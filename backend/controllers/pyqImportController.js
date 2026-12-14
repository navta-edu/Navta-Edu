const mongoose = require("mongoose");
const PYQ = require("../models/PYQ");
const Subject = require("../models/Subject");
const Chapter = require("../models/Chapter");
const Job = require("../models/NavtaAIImportJob");
const { recordAdminActivity } = require("../services/adminActivity");
const { buildPYQFields, normalizeClass } = require('../services/pyqMetadata');

const text = value => typeof value === "string" ? value.trim() : "";
const error = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const isId = value => typeof value === "string" && /^[a-f0-9]{24}$/i.test(value);

function normalizeQuestion(raw, allowedImages, metadata = {}) {
  if (!raw || !text(raw.question)) throw error("Each selected question needs its question text.");
  if (!["mcq", "short", "long"].includes(raw.questionType)) throw error("Select a valid question type.");
  const options = Array.isArray(raw.options) ? raw.options.map(text) : [];
  const subjectInput = text(raw.subject);
  const subject = /^(maths?|mathematics)$/i.test(subjectInput) ? 'Maths' : ['Physics', 'Chemistry', 'Biology'].find(name => name.toLowerCase() === subjectInput.toLowerCase()) || '';
  const allowedSubjects = metadata.examAuthority === 'NEET' || /\bneet\b/i.test(metadata.examName || '') ? ['Physics', 'Chemistry', 'Biology'] : ['Physics', 'Chemistry', 'Maths'];
  if (metadata.paperScope === 'full' && !allowedSubjects.includes(subject)) throw error('Choose the subject of every question in the full NEET / JEE paper.');
  const classLevel = normalizeClass(raw.classLevel);
  if (classLevel && !require('../config/classLevels.json').includes(classLevel)) throw error('Choose a valid class for each scanned question.');
  if (metadata.paperScope === 'full' && classLevel && !['Class 11', 'Class 12'].includes(classLevel)) throw error('Full NEET and JEE paper questions must belong to Class 11 or Class 12.');
  const written = raw.questionType !== "mcq";
  const responseFormat = raw.responseFormat || (written ? raw.questionType : 'mcq');
  require('../services/navtaResponseFormats').validateResponseFormat(responseFormat,raw.questionType);
  if(raw.answerMode && raw.answerMode!=='single')throw error('This PYQ import supports single-answer objective and written questions.');
  const structured = raw.caseParts?.length ? require('../services/questionStructure').caseFields({...raw,exam:'Boards',responseFormat,workflowStatus:'published'}) : {};
  const maxMarks = Number(structured.maxMarks ?? raw.maxMarks);
  if (!Number.isFinite(maxMarks) || maxMarks <= 0) throw error("Enter positive marks for every question.");
  const correctAnswer = raw.correctAnswer === null || raw.correctAnswer === "" || raw.correctAnswer === undefined
    ? undefined : Number(raw.correctAnswer);
  if (!written && (options.length !== (responseFormat==='true-false-objective'?2:4) || options.some(option => !option))) {
    throw error("MCQs need four complete answer choices.");
  }
  if (!written && correctAnswer !== undefined && (!Number.isInteger(correctAnswer) || correctAnswer < 0 || correctAnswer >= options.length)) {
    throw error("Choose Option A, B, C or D as the answer.");
  }
  const candidates = [raw.questionImage, ...(Array.isArray(raw.questionImages) ? raw.questionImages : [])];
  const seen = new Set();
  const images = [];
  for (const candidate of candidates) {
    const url = text(candidate?.url);
    if (!url || seen.has(url)) continue;
    if (!allowedImages.has(url)) throw error("The diagram must come from this PDF scan.");
    seen.add(url);
    const source = allowedImages.get(url);
    images.push({ url, altText: text(candidate.altText).slice(0, 200) || source.altText,
      width: source.width, height: source.height });
  }
  return {
    subject, classLevel, chapter: text(raw.chapter).slice(0, 180),
    difficulty: ['Easy', 'Medium', 'Hard'].includes(raw.difficulty) ? raw.difficulty : 'Medium',
    question: text(raw.question).replace(/\[\[NAVTA_VISUAL\]\]/g, "").trim(),
    questionType: raw.questionType, options: written ? [] : options,
    correctAnswer: written ? undefined : correctAnswer,
    modelAnswer: written ? text(raw.modelAnswer) : "",
    explanation: text(raw.explanation),
    keyPoints: written && Array.isArray(raw.keyPoints) ? raw.keyPoints.map(text).filter(Boolean) : [],
    evaluationInstructions: written ? text(raw.evaluationInstructions) : "",
    ...structured, responseFormat, answerMode:'single',
    ...(responseFormat==='matching'?{matchColumns:raw.matchColumns}:{}),
    maxMarks, questionImages: images,
    sourcePage: Number.isSafeInteger(Number(raw.sourcePage ?? raw.sourceDocument?.pageNumber))
      ? Number(raw.sourcePage ?? raw.sourceDocument?.pageNumber) : undefined,
  };
}

function imageMap(questions) {
  const images = new Map();
  for (const question of questions) {
    for (const image of [question.questionImage, ...(question.questionImages || [])]) {
      if (image?.url && /^https:\/\//i.test(image.url)) images.set(image.url, image);
    }
  }
  return images;
}

async function saveImport(req, res) {
  try {
    const { jobId, paperId, subjectId, chapterId, title, examName, year, questions, version } = req.body || {};
    if (req.body?.addToQuestionBank === true && !require('../services/institutionAccess').hasPermission(req.user, 'questions.manage')) throw error('Question Bank access is required to copy these questions.', 403);
    if (!isId(jobId) || !Array.isArray(questions) || !questions.length || questions.length > 200) {
      throw error("Choose a completed scan and between 1 and 200 questions.");
    }
    const job = await Job.findById(jobId).lean();
    if (!job || String(job.createdBy) !== String(req.user._id)) throw error("PDF scan not found.", 404);
    if (job.paper && String(job.paper) !== String(paperId || '')) throw error('This scan belongs to another paper.', 409);
    if (job.status !== "completed" || job.fileType !== "pdf") throw error("Finish the PDF scan before saving questions.");
    const existing = paperId ? await PYQ.findById(isId(paperId) ? paperId : null).select("+questions") : null;
    if (paperId && !existing) throw error("PYQ paper not found.", 404);
    if (existing?.archivedAt) throw error("Restore the paper before adding questions.", 409);
    if (existing && version !== (existing.__v ?? 0)) throw error("This paper changed. Reopen it before saving.", 409);
    const subject = existing?.subject || subjectId;
    const chapter = existing?.chapter || chapterId || undefined;
    const paperTitle = existing?.title || text(title);
    const exam = existing?.examName || text(examName);
    const examYear = existing?.year || Number(year);
    if (!paperTitle || !exam || !Number.isInteger(examYear) || examYear < 1900 || examYear > 9999) {
      throw error("Enter a title, exam name, and valid exam year.");
    }
    const fields = await buildPYQFields({ ...req.body, subjectId: subject, chapterId: chapter, title: paperTitle, examName: exam, year: examYear,
      ...(existing ? { paperScope: existing.paperScope || 'subject', paperKind: existing.paperKind, examAuthority: existing.examAuthority, classLevel: existing.classLevel } : {}) }, existing?.toObject() || null, { allowMissingPdf: true, allowCreateSubject: true });
    const classification = require('../services/pyqPaperBank').metadata(fields);
    await PYQ.init();
    const allowedImages = imageMap(job.result?.acceptedQuestions || []);
    const incoming = questions.map(question => normalizeQuestion(question, allowedImages, fields));
    const combined = [...(existing?.questions?.map(question => question.toObject()) || []), ...incoming];
    const contentSize = Buffer.byteLength(JSON.stringify(combined), 'utf8');
    if (combined.length > 200 || contentSize > 6 * 1024 * 1024 || contentSize + (existing?.privateFile?.size || 0) > 14 * 1024 * 1024) {
      throw error("This paper has too much content. Save up to 200 questions in a separate paper.");
    }
    let paper, bankImported = 0, bankDuplicates = 0;
    const write = async session => {
      if (existing) {
      if (String(existing.scanJob) === jobId || existing.importJobs?.some(id => String(id) === jobId)) {
        throw error("This scan was already saved to this paper.", 409);
      }
      // The expected version makes retries and simultaneous appends conflict safely.
      const candidate = new PYQ({ ...existing.toObject(), ...classification, questions: combined, questionCount: combined.length, scanJob: jobId });
      await candidate.validate();
      let updated = PYQ.findOneAndUpdate({ _id: existing._id, __v: existing.__v ?? { $exists: false }, archivedAt: null },
        { $set: { ...classification,questions: candidate.questions.toObject(), questionCount: combined.length, scanJob: jobId },
          $addToSet: { importJobs: jobId }, $inc: { __v: 1 } }, { new: true, ...(session ? { session } : {}) });
      if (req.body.addToQuestionBank === true) updated = updated.select('+questions');
      paper = await updated;
      if (!paper) throw error("This paper changed. Reopen it before saving.", 409);
      } else {
        const payload = { ...fields, questions: combined, questionCount: combined.length, scanJob: jobId, importJobs: [jobId], uploadedBy: req.user._id };
        paper = session ? (await PYQ.create([payload], { session }))[0] : await PYQ.create(payload);
      }
      if (req.body.addToQuestionBank === true) {
        const added = paper.questions.slice(combined.length - incoming.length);
        const copied = await require('../services/pyqQuestionBank').copyToBank(paper, added, job, req.body.bankWorkflowStatus || 'draft', session);
        bankImported = copied.imported;
        bankDuplicates = copied.duplicates;
      }
    };
    if (req.body.addToQuestionBank === true) {
      await require('../models/NavtaQuestion').init();
      const session = await mongoose.startSession();
      try { await session.withTransaction(() => write(session)); } finally { await session.endSession(); }
    } else await write();
    await recordAdminActivity(req.user, "Imported questions", "PYQ", paper._id);
    return res.status(201).json({ success: true, paper, imported: incoming.length, bankImported, bankDuplicates, bankWorkflowStatus: bankImported ? req.body.bankWorkflowStatus || 'draft' : undefined });
  } catch (failure) {
    const status = failure.code === 11000 ? 409 : failure.statusCode || (failure.name === "ValidationError" ? 400 : 500);
    return res.status(status).json({ message: failure.code === 11000 ? "This scan has already been saved." :
      status === 500 ? "Could not save PYQ questions. Please try again." : failure.message });
  }
}

async function getQuestions(req, res) {
  try {
    if (!isId(req.params.id)) throw error("Invalid PYQ paper ID.");
    const filter = { _id: req.params.id, ...(req.user?.role === "admin" ? {} : { archivedAt: null }) };
    const paper = await PYQ.findOne(filter).select("+questions").lean();
    if (!paper || !require('./pyqFileController').readAllowed(req, paper)) throw error("PYQ paper not found.", 404);
    return res.json({ questions: paper.questions || [], version: paper.__v ?? 0, title: paper.title });
  } catch (failure) {
    return res.status(failure.statusCode || 500).json({ message: failure.statusCode ? failure.message : "Could not load PYQ questions." });
  }
}

module.exports = { saveImport, getQuestions, normalizeQuestion };
