const mongoose = require('mongoose');
const Question = require('../models/NavtaQuestion');
const Batch = require('../models/QuestionDuplicateCleanup');
const access = require('../services/institutionAccess');
const { duplicateHash, protectedGroup } = require('../services/questionDuplicateKey');
const { rememberSource } = require('../services/questionDeduplication');
const { getWorkflowStatus } = require('../services/navtaQuestionBankService');
const { recordAdminActivity } = require('../services/adminActivity');
const LIMIT = 3000, GROUP_LIMIT = 100;
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const selected = '+imageContentHash +deduplicationHash +duplicateSources';
function scope() {
  const current = access.current();
  if (current.institutions) throw fail(403, 'Select one institution before checking duplicate questions.');
  return current.institution || null; // Main Admin All checks the NAVTA library only.
}
const where = req => ({ owner: req.user._id, institution: scope() });
const active = { $nor: [{ workflowStatus: 'archived' }, { workflowStatus: { $in: [null, ''] }, isActive: false }], duplicateOf: null };
const stamp = question => ({ id: question._id, version: question.__v ?? null, updatedAt: question.updatedAt || null, hash: duplicateHash(question) });
const instant = value => value ? new Date(value).getTime() : null;
const sameStamp = (question, saved) => (question.__v ?? null) === saved.version && instant(question.updatedAt) === instant(saved.updatedAt) && duplicateHash(question) === saved.hash;
const version = question => ({ _id: question._id, institution: question.institution || null,
  __v: question.__v ?? { $exists: false }, updatedAt: question.updatedAt || { $exists: false } });
function publicBatch(batch) {
  return { id: batch._id, status: batch.status, scanned: batch.scanned, protectedGroups: batch.protectedGroups,
    incomplete: batch.incomplete, filters: batch.filters, createdAt: batch.createdAt, archivedAt: batch.archivedAt,
    undoneAt: batch.undoneAt, expiresAt: batch.expiresAt, canUndo: batch.status === 'archived' && new Date(batch.expiresAt).getTime() > Date.now(),
    duplicateCount: batch.groups.reduce((sum, group) => sum + group.duplicates.length, 0),
    groups: batch.groups.map(group => ({ canonicalId: group.keep.id, question: group.question,
      subject: group.subject, classLevel: group.classLevel, chapter: group.chapter, copies: group.duplicates.length,
      duplicateIds: group.duplicates.map(item => item.id) })) };
}
async function preview(req, res) {
  const filters = {};
  for (const key of ['subject', 'exam', 'classLevel', 'chapter']) {
    const value = req.body?.[key];
    if (value !== undefined && (typeof value !== 'string' || value.length > 180)) throw fail(400, 'Choose valid duplicate filters.');
    if (value?.trim()) filters[key] = value.trim();
  }
  const records = await Question.find({ institution: scope(), ...active, ...filters }).select(selected).sort({ createdAt: 1, _id: 1 }).limit(LIMIT + 1).lean();
  const incomplete = records.length > LIMIT;
  const groups = new Map();
  let protectedGroups = 0;
  for (const question of records.slice(0, LIMIT)) {
    if (protectedGroup(question)) { protectedGroups++; continue; }
    const hash = duplicateHash(question);
    if (!hash) continue;
    (groups.get(hash) || (groups.set(hash, []), groups.get(hash))).push(question);
  }
  const rank = question => ({ published: 0, review: 1, draft: 2 }[getWorkflowStatus(question)] ?? 3);
  const duplicateGroups = [...groups.values()].filter(items => items.length > 1).slice(0, GROUP_LIMIT).map(items => {
    items.sort((a, b) => rank(a) - rank(b) || new Date(a.createdAt || 0) - new Date(b.createdAt || 0) || String(a._id).localeCompare(String(b._id)));
    return { keep: stamp(items[0]), duplicates: items.slice(1).map(stamp), question: items[0].question.slice(0, 500),
      subject: items[0].subject, classLevel: items[0].classLevel, chapter: items[0].chapter };
  });
  if (duplicateGroups.reduce((sum, group) => sum + group.duplicates.length, 0) > 500) throw fail(400, 'Use narrower subject, class or chapter filters; this preview contains more than 500 copies.');
  const batch = await Batch.create({ ...where(req), filters, groups: duplicateGroups, scanned: Math.min(records.length, LIMIT),
    protectedGroups, incomplete: incomplete || [...groups.values()].filter(items => items.length > 1).length > GROUP_LIMIT,
    previewExpiresAt: new Date(Date.now() + 15 * 60000) });
  res.json({ success: true, ...publicBatch(batch), message: 'Only exact content-and-answer copies are eligible. Case groups and unresolved visual questions require manual review.' });
}
async function batchFor(req, key, session) {
  const id = req.body?.[key];
  if (!mongoose.isValidObjectId(id)) throw fail(400, 'Choose a duplicate cleanup preview.');
  const batch = await Batch.findOne({ _id: id, ...where(req) }).session(session || null);
  if (!batch) throw fail(404, 'Duplicate cleanup not found in this institution.');
  return batch;
}
async function archive(req, res) {
  let result;
  await Question.db.transaction(async session => {
    const batch = await batchFor(req, 'previewId', session);
    if (batch.status !== 'preview' || batch.previewExpiresAt.getTime() < Date.now()) throw fail(409, 'This preview expired or was already used. Check duplicates again.');
    if (!batch.groups.length) throw fail(400, 'There are no exact duplicate questions in this preview.');
    const backups = [];
    for (const group of batch.groups) {
      const canonical = await Question.findOne({ _id: group.keep.id, institution: scope(), ...active }).select(selected).session(session);
      if (!canonical || !sameStamp(canonical, group.keep)) throw fail(409, 'A kept question changed. Check duplicates again before cleanup.');
      // Lock the kept version even when there are no source links to merge.
      // Otherwise an unrelated editor could change it during the transaction
      // while only the copies are written, leaving no current exact copy.
      const locked = await Question.updateOne(version(canonical), { $inc: { __v: 1 } }, { session });
      if (!locked.matchedCount) throw fail(409, 'A kept question changed during cleanup. Check duplicates again.');
      for (const copy of group.duplicates) {
        const question = await Question.findOne({ _id: copy.id, institution: scope(), ...active }).select(selected).session(session);
        if (!question || !sameStamp(question, copy)) throw fail(409, 'A duplicate changed. Check duplicates again before cleanup.');
        await rememberSource(canonical, question, session);
        for (const origin of question.duplicateSources || []) await rememberSource(canonical, { institution: scope(), sourceDocument: origin }, session);
        const updated = await Question.findOneAndUpdate(version(question), { $set: { workflowStatus: 'archived', isActive: false,
          duplicateOf: canonical._id, duplicateCleanup: batch._id }, $unset: { deduplicationHash: 1 }, $inc: { __v: 1 } }, { new: true, session });
        if (!updated) throw fail(409, 'A question changed during cleanup. Check duplicates again.');
        backups.push({ id: question._id, workflowStatus: question.workflowStatus ?? null, isActive: question.isActive ?? null,
          archivedVersion: updated.__v, archivedAt: updated.updatedAt });
      }
    }
    batch.status = 'archived'; batch.archivedAt = new Date(); batch.expiresAt = new Date(Date.now() + 30 * 86400000); batch.backups = backups;
    await batch.save({ session }); result = publicBatch(batch);
  });
  await recordAdminActivity(req.user, 'Archived exact duplicate copies', 'NAVTA TEST duplicate cleanup', result.id);
  res.json({ success: true, ...result, message: 'Exact copies were removed from the active question bank. References remain valid; Undo is available for 30 days.' });
}
async function undo(req, res) {
  let result;
  await Question.db.transaction(async session => {
    const batch = await batchFor(req, 'batchId', session);
    if (batch.status !== 'archived' || batch.expiresAt.getTime() < Date.now()) throw fail(409, 'This cleanup is no longer available for Undo.');
    for (const saved of batch.backups) {
      const question = await Question.findOne({ _id: saved.id, institution: scope(), duplicateCleanup: batch._id, workflowStatus: 'archived' }).session(session);
      if (!question || question.__v !== saved.archivedVersion || instant(question.updatedAt) !== instant(saved.archivedAt)) throw fail(409, 'An archived question was edited. Review it manually before restoring this cleanup.');
      const set = {}, unset = { duplicateOf: 1, duplicateCleanup: 1, deduplicationHash: 1 };
      for (const name of ['workflowStatus', 'isActive']) if (saved[name] === null) unset[name] = 1; else set[name] = saved[name];
      const restored = await Question.findOneAndUpdate(version(question), { $set: set, $unset: unset, $inc: { __v: 1 } }, { session, new: true });
      if (!restored) throw fail(409, 'A question changed during recovery. Try again.');
    }
    batch.status = 'undone'; batch.undoneAt = new Date(); await batch.save({ session }); result = publicBatch(batch);
  });
  await recordAdminActivity(req.user, 'Restored duplicate cleanup', 'NAVTA TEST duplicate cleanup', result.id);
  res.json({ success: true, ...result, message: 'Previous question visibility was restored.' });
}
async function batches(req, res) {
  const items = await Batch.find({ ...where(req), status: { $in: ['archived', 'undone'] } }).sort({ createdAt: -1 }).limit(20).lean();
  res.json({ success: true, batches: items.map(publicBatch) });
}
const wrap = handler => async (req, res) => {
  try { await handler(req, res); }
  catch (error) { res.status(error.statusCode || 500).json({ success: false, message: error.statusCode ? error.message : 'Duplicate cleanup could not be completed. Your current questions are kept.' }); }
};
module.exports = { preview: wrap(preview), archive: wrap(archive), undo: wrap(undo), batches: wrap(batches) };
