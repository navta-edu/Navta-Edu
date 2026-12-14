const access = require('./institutionAccess');
const { duplicateFingerprint, duplicateHash, scopeOf, protectedGroup } = require('./questionDuplicateKey');
const exactScope = fields => ({ institution: scopeOf(fields, access.current()) });
const active = { $nor: [{ workflowStatus: 'archived' }, { workflowStatus: { $in: [null, ''] }, isActive: false }], duplicateOf: null };
const selected = '+deduplicationHash +imageContentHash +duplicateSources';
const source = fields => {
  const input = fields.sourceDocument?.toObject?.() || fields.sourceDocument;
  if (!input || !Object.values(input).some(Boolean)) return null;
  return Object.fromEntries(['bookImport', 'paperImport', 'paperQuestion', 'paperKind', 'paperTitle', 'examAuthority', 'year', 'solutionUnit', 'fileName', 'fileType', 'pageNumber', 'importedByAI']
    .filter(name => input[name] !== undefined && input[name] !== '').map(name => [name, input[name]]));
};
async function rememberSource(record, fields, session) {
  const origin = source(fields);
  if (!origin) return;
  const key = JSON.stringify(origin);
  if (JSON.stringify(source(record)) === key || (record.duplicateSources || []).some(item => JSON.stringify(item) === key)) return;
  const Question = require('../models/NavtaQuestion');
  // Bound retained provenance without altering the canonical question/answer.
  const updated = await Question.updateOne({ _id: record._id, ...exactScope(fields), 'duplicateSources.99': { $exists: false } },
    { $addToSet: { duplicateSources: origin } }, { session });
  if (!updated.matchedCount) throw Object.assign(new Error('This question already has 100 source links. Review its sources before combining another copy.'), { statusCode: 409 });
}
async function findExact(fields, { excludeId, session } = {}) {
  const Question = require('../models/NavtaQuestion');
  const fingerprint = duplicateFingerprint(fields);
  if (!fingerprint) return null;
  const query = { ...exactScope(fields), ...active,
    subject: fields.subject, exam: fields.exam, classLevel: fields.classLevel, chapter: fields.chapter,
    questionType: fields.questionType || 'mcq', ...(excludeId ? { _id: { $ne: excludeId } } : {}) };
  const hashed = await Question.findOne({ ...query, deduplicationHash: duplicateHash(fields) }).select(selected).session(session || null);
  if (hashed && duplicateFingerprint(hashed) === fingerprint) return hashed;
  // Legacy records have no fingerprint index. A narrow, streamed comparison
  // keeps them protected without a destructive or collision-prone backfill.
  const cursor = Question.find(query).select(selected).session(session || null).cursor();
  try {
    for await (const candidate of cursor) if (duplicateFingerprint(candidate) === fingerprint) return candidate;
  } finally { await cursor.close(); }
  return null;
}
async function saveUniqueQuestion(fields, { session } = {}) {
  const Question = require('../models/NavtaQuestion');
  const scope = exactScope(fields);
  const draft = new Question({ ...fields, ...scope });
  await draft.validate();
  const normalized = draft.toObject();
  const hash = duplicateHash(normalized);
  if (hash) {
    const existing = await findExact(normalized, { session });
    if (existing) { await rememberSource(existing, normalized, session); return { question: existing, created: false }; }
    draft.deduplicationHash = hash;
  }
  await Question.init();
  try {
    await draft.save({ session });
    return { question: draft, created: true };
  } catch (error) {
    if (error.code !== 11000 || !hash) throw error;
    // A duplicate key aborts a Mongo transaction; its caller must retry the
    // transaction rather than querying an aborted session.
    if (session?.inTransaction?.()) throw Object.assign(new Error('This question was saved concurrently. Retry this import to reuse the existing copy.'), { statusCode: 409, code: 'QUESTION_DUPLICATE_RETRY' });
    const existing = await findExact(normalized);
    if (!existing) throw error;
    await rememberSource(existing, normalized);
    return { question: existing, created: false };
  }
}
async function saveUniqueQuestions(fields, options = {}) {
  const questions = [], created = [], reused = [];
  for (const item of fields) {
    const result = await saveUniqueQuestion(item, options);
    questions.push(result.question);
    (result.created ? created : reused).push(result.question);
  }
  return { questions, created, reused };
}
function validatedUpdate(query, question) {
  // This server-only property lets validated controller edits retain the same
  // unique-index protection as creates. Unvalidated query edits invalidate it.
  query._navtaValidatedDuplicateHash = question.workflowStatus === 'archived' || question.duplicateOf ? null : duplicateHash(question) || null;
  return query;
}
// Only use IDs from a server-owned existing attempt, never a public selection.
const assignedQuestionFilter = ids => ({ _id: { $in: ids }, $or: [{ isActive: true }, { duplicateOf: { $ne: null } }] });
module.exports = { duplicateFingerprint, duplicateHash, protectedGroup, findExact, saveUniqueQuestion, saveUniqueQuestions, rememberSource, validatedUpdate, assignedQuestionFilter };
