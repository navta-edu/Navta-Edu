const mongoose = require("mongoose");
const PYQ = require("../models/PYQ");
const Subject = require("../models/Subject");
const Chapter = require("../models/Chapter");
const Job = require("../models/NavtaAIImportJob");
const { recordAdminActivity } = require("../services/adminActivity");
const { buildPYQFields, normalizeClass } = require('../services/pyqMetadata');
const { duplicateHash } = require('../services/questionDuplicateKey');
const { matchingFields } = require('../services/navtaMatching');

const text = value => typeof value === "string" ? value.trim() : "";
const error = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const isId = value => typeof value === "string" && /^[a-f0-9]{24}$/i.test(value);

function normalizeQuestion(raw, allowedImages, metadata = {}) {
  if (!raw || typeof raw !== 'object') throw error("Check the selected question.");
  if (!["mcq", "short", "long"].includes(raw.questionType)) throw error("Select a valid question type.");
  const options = Array.isArray(raw.options) ? raw.options.map(text) : [];
  const subjectInput = text(raw.subject);
  const subject = /^(maths?|mathematics)$/i.test(subjectInput) ? 'Maths' : ['Physics', 'Chemistry', 'Biology', 'Science', 'Social Science'].find(name => name.toLowerCase() === subjectInput.toLowerCase()) || '';
  const allowedSubjects = metadata.examAuthority === 'NEET' || /\bneet\b/i.test(metadata.examName || '') ? ['Physics', 'Chemistry', 'Biology'] : ['Physics', 'Chemistry', 'Maths'];
  if (metadata.paperScope === 'full' && !allowedSubjects.includes(subject)) throw error('Choose the subject of every question in the full NEET / JEE paper.');
  const classLevel = normalizeClass(raw.classLevel);
  if (classLevel && !require('../config/classLevels.json').includes(classLevel)) throw error('Choose a valid class for each scanned question.');
  if (metadata.paperScope === 'full' && classLevel && !['Class 11', 'Class 12'].includes(classLevel)) throw error('Full NEET and JEE paper questions must belong to Class 11 or Class 12.');
  const written = raw.questionType !== "mcq";
  const matching = matchingFields(raw, raw.questionType);
  const responseFormat = matching.responseFormat || raw.responseFormat || raw.questionType;
  try { require('../services/navtaResponseFormats').validateResponseFormat(responseFormat, raw.questionType); }
  catch (failure) { throw error(failure.message); }
  if(raw.answerMode && raw.answerMode!=='single')throw error('This PYQ import supports single-answer objective and written questions.');
  const structured = raw.caseParts?.length ? require('../services/questionStructure').caseFields({...raw,exam:'Boards',responseFormat,workflowStatus:'published'}) : {};
  const maxMarks = Number(structured.maxMarks ?? raw.maxMarks);
  if (!Number.isFinite(maxMarks) || maxMarks < 0.01) throw error("Enter marks of at least 0.01 for every question.");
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
    images.push({ url, altText: typeof candidate.altText === 'string' ? text(candidate.altText).slice(0, 200) : source.altText,
      width: source.width, height: source.height });
  }
  const stem = text(raw.question).replace(/\[\[NAVTA_VISUAL\]\]/g, "").trim();
  if (!stem && !images.length) throw error("Each selected question needs text or an image.");
  if (images.length > 4) throw error("Use up to four images per question.");
  return {
    subject, classLevel, chapter: text(raw.chapter).slice(0, 180),
    difficulty: ['Easy', 'Medium', 'Hard'].includes(raw.difficulty) ? raw.difficulty : 'Medium',
    question: stem || '[[NAVTA_VISUAL]]',
    questionType: raw.questionType, options: written ? [] : options,
    correctAnswer: written ? undefined : correctAnswer,
    modelAnswer: written ? text(raw.modelAnswer) : "",
    explanation: text(raw.explanation),
    keyPoints: written && Array.isArray(raw.keyPoints) ? raw.keyPoints.map(text).filter(Boolean) : [],
    evaluationInstructions: written ? text(raw.evaluationInstructions) : "",
    ...structured, responseFormat, answerMode:'single',
    ...matching,
    customMarks: !written && raw.customMarks === true,
    maxMarks, questionImages: images,
    sourcePage: Number.isSafeInteger(Number(raw.sourcePage ?? raw.sourceDocument?.pageNumber))
      ? Number(raw.sourcePage ?? raw.sourceDocument?.pageNumber) : undefined,
  };
}

function imageMap(questions) {
  const images = new Map();
  for (const question of questions) {
    for (const image of [question.questionImage, ...(Array.isArray(question.questionImages) ? question.questionImages : [])]) {
      if (typeof image?.url === 'string' && /^https:\/\//i.test(image.url)) images.set(image.url, image);
    }
  }
  return images;
}

async function allowedReviewImages(user, questions, sourceRows) {
  const allowed = imageMap(sourceRows);
  if ([...imageMap(questions.filter(Boolean)).keys()].some(url => !allowed.has(url))) {
    const uploads = await require('../services/navtaQuestionAttachments').reviewImageMap(user, questions);
    for (const [url, image] of uploads) allowed.set(url, image);
  }
  return allowed;
}

// Only compare rows in this paper. Keep question IDs on every previously
// saved row so tests and question-bank copies can still refer to them.
function uniqueRows(rows, existing = []) {
  const key = row => {
    const hash = duplicateHash(row);
    if (!hash) return '';
    return JSON.stringify([hash, !!row.customMarks, row.difficulty || 'Medium',
      (row.questionImages || []).map(image => text(image.altText))]);
  };
  const seen = new Set(existing.map(key).filter(Boolean));
  const output = [];
  let duplicates = 0;
  for (const row of rows) {
    const fingerprint = key(row);
    if (fingerprint && seen.has(fingerprint) && !row._id) { duplicates++; continue; }
    if (fingerprint) seen.add(fingerprint);
    output.push(row);
  }
  return { rows: output, duplicates };
}

function checkPaperSize(rows, paper) {
  const contentSize = Buffer.byteLength(JSON.stringify(rows), 'utf8');
  if (rows.length > 200 || contentSize > 6 * 1024 * 1024 || contentSize + (paper?.privateFile?.size || 0) > 14 * 1024 * 1024) {
    throw error("This paper has too much content. Save up to 200 questions in a separate paper.");
  }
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
    const allowedImages = await allowedReviewImages(req.user, questions, job.result?.acceptedQuestions || []);
    const savedRows = existing?.questions?.map(question => question.toObject()) || [];
    const { rows: incoming, duplicates } = uniqueRows(questions.map(question => normalizeQuestion(question, allowedImages, fields)), savedRows);
    const combined = [...savedRows, ...incoming];
    checkPaperSize(combined, existing);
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
      if (req.body.addToQuestionBank === true && incoming.length) {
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
    return res.status(201).json({ success: true, paper, imported: incoming.length, duplicates, bankImported, bankDuplicates, bankWorkflowStatus: bankImported ? req.body.bankWorkflowStatus || 'draft' : undefined });
  } catch (failure) {
    const status = failure.code === 11000 ? 409 : failure.statusCode || (failure.name === "ValidationError" ? 400 : 500);
    return res.status(status).json({ message: failure.code === 11000 ? "This scan has already been saved." :
      status === 500 ? "Could not save PYQ questions. Please try again." : failure.message });
  }
}

// Replacing a review is explicit. The client must account for every saved ID
// as either retained or removed. An incomplete request cannot erase a paper.
async function updateQuestions(req, res) {
  try {
    const { version, questions, removedIds = [], appendOnly = false } = req.body || {};
    if (!isId(req.params.id) || !Array.isArray(questions) || questions.length > 200 ||
        !Array.isArray(removedIds) || removedIds.length > 200 || !removedIds.every(isId) ||
        typeof appendOnly !== 'boolean' || (appendOnly && (removedIds.length || !questions.length))) {
      throw error('Check the saved questions and deleted question list.');
    }
    const paper = await PYQ.findOne({ _id: req.params.id, archivedAt: null }).select('+questions');
    if (!paper) throw error('Active PYQ paper not found.', 404);
    if (version !== (paper.__v ?? 0)) throw error('This paper changed. Reopen it before saving.', 409);
    const saved = (paper.questions || []).map(row => row.toObject());
    const existingIds = new Set(saved.map(row => String(row._id)));
    if (appendOnly) existingIds.clear();
    for (const id of removedIds) {
      if (!existingIds.delete(id)) throw error('Choose questions from this paper to delete.');
    }
    const images = await allowedReviewImages(req.user, questions, saved);
    const reviewed = questions.map(row => {
      const normalized = normalizeQuestion(row, images, paper);
      if (row._id !== undefined) {
        if (!isId(row._id) || !existingIds.delete(row._id)) throw error('Check the question IDs in this paper.');
        normalized._id = row._id;
      }
      return normalized;
    });
    if (existingIds.size) throw error('Some questions are missing. Select Delete question for each removal.');
    const previous = appendOnly ? saved : reviewed.filter(row => row._id);
    const { rows, duplicates } = uniqueRows(reviewed, previous);
    const combined = appendOnly ? [...saved, ...rows] : rows;
    checkPaperSize(combined, paper);
    const candidate = new PYQ({ ...paper.toObject(), questions: combined, questionCount: combined.length });
    await candidate.validate();
    const updated = await PYQ.findOneAndUpdate({
      _id: paper._id, archivedAt: null, __v: paper.__v ?? { $exists: false },
    }, {
      $set: { questions: candidate.questions.toObject(), questionCount: combined.length },
      $inc: { __v: 1 },
    }, { new: true });
    if (!updated) throw error('This paper changed. Reopen it before saving.', 409);
    await recordAdminActivity(req.user, 'Edited paper questions', 'PYQ', paper._id);
    return res.json({ success: true, version: updated.__v, questionCount: combined.length,
      imported: rows.filter(row => !row._id).length, removed: removedIds.length, duplicates });
  } catch (failure) {
    const status = failure.statusCode || (failure.name === 'ValidationError' ? 400 : 500);
    return res.status(status).json({ message: status === 500 ? 'Could not save the paper questions.' : failure.message });
  }
}

async function getQuestions(req, res) {
  try {
    if (!isId(req.params.id)) throw error("Invalid PYQ paper ID.");
    const filter = { _id: req.params.id, ...(req.user?.role === "admin" ? {} : { archivedAt: null }) };
    const paper = await PYQ.findOne(filter).select("+questions").lean();
    if (!paper || !require('./pyqFileController').readAllowed(req, paper)) throw error("PYQ paper not found.", 404);
    const metadata = req.user?.role === 'admin' ? {
      classLevel: paper.classLevel, paperScope: paper.paperScope, examAuthority: paper.examAuthority,
      examName: paper.examName, paperKind: paper.paperKind, title: paper.title, year: paper.year,
      subjectId: paper.subject, chapterId: paper.chapter,
    } : undefined;
    return res.json({ questions: paper.questions || [], version: paper.__v ?? 0, title: paper.title, metadata });
  } catch (failure) {
    return res.status(failure.statusCode || 500).json({ message: failure.statusCode ? failure.message : "Could not load PYQ questions." });
  }
}

module.exports = { saveImport, getQuestions, updateQuestions, normalizeQuestion, uniqueRows };
