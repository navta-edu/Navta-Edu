const Question = require('../models/NavtaQuestion');
const Subject = require('../models/Subject');
const Chapter = require('../models/Chapter');
const { competitiveExam, normalizeClass } = require('./pyqMetadata');
const fail = message => Object.assign(new Error(message), { statusCode: 400 });
async function bankQuestions(paper, questions, job, workflowStatus) {
  if (!['draft', 'published'].includes(workflowStatus)) throw fail('Choose Drafts or Published for Question Bank copies.');
  if (paper.paperKind === 'unclassified') throw fail('Classify the paper as an actual PYQ, SQP or practice paper before adding it to the Question Bank.');
  if (paper.section) throw fail('Section-restricted papers stay in their paper library. Question Bank copies must be available to the whole institution.');
  const linkedSubject = paper.subject ? await Subject.findById(paper.subject).select('name').lean() : null;
  const linkedChapter = paper.chapter ? await Chapter.findById(paper.chapter).select('title').lean() : null;
  return questions.map(question => {
    const subjectName = paper.paperScope === 'full' ? question.subject : linkedSubject?.name;
    const subject = /^(maths?|mathematics)$/i.test(subjectName || '') ? 'Maths' : subjectName;
    const classLevel = normalizeClass(question.classLevel || paper.classLevel);
    const chapter = String(question.chapter || linkedChapter?.title || '').trim();
    if (!require('../config/classLevels.json').includes(classLevel) || !chapter) throw fail('Choose an individual class and chapter for every Question Bank question.');
    const source = question.toObject ? question.toObject() : question;
    const { _id, ...content } = source;
    return { ...content, subject, classLevel, chapter, exam: competitiveExam(paper.examAuthority || paper.examName) || 'Boards',
      difficulty: question.difficulty || 'Medium', workflowStatus, isActive: workflowStatus === 'published',
      institution: paper.institution || null,
      sourceDocument: { paperImport: paper._id, paperQuestion: _id, paperKind: paper.paperKind, paperTitle: paper.title,
        examAuthority: paper.examAuthority, year: paper.year, fileName: job.fileName || paper.privateFile?.name || '', fileType: 'pdf',
        importedByAI: true, pageNumber: question.sourcePage || undefined } };
  });
}
async function copyToBank(paper, incoming, job, workflowStatus, session) {
  const data = await bankQuestions(paper, incoming, job, workflowStatus);
  for (const fields of data) {
    try { await new Question(fields).validate(); } catch (failure) { throw fail(failure.message); }
  }
  const result = await require('./questionDeduplication').saveUniqueQuestions(data, { session });
  return { imported: result.created.length, duplicates: result.reused.length };
}
module.exports = { bankQuestions, copyToBank };
