const router = require('express').Router();
const { protect, mainOnly } = require('../middleware/auth');
const Presence = require('../models/UserPresence');
const Capacity = require('../models/PresenceCapacity');
const User = require('../models/User');
const access = require('../services/institutionAccess');
const { heartbeatFields, leaveFields, summarizePresence, RECENT_MS, MAX_RECENT_TABS } = require('../services/sitePresence');
const rates = new Map();
const wrap = fn => async (req, res) => {
  try { await fn(req, res); }
  catch (error) { res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : 'Activity status is temporarily unavailable.' }); }
};
router.use(protect);
router.use((req, res, next) => req.portalTest || req.user.portalTestOwner
  ? res.status(403).json({ message: 'Test previews do not report activity.' }) : next());

function allowWrite(id, now) {
  if (rates.size >= 10000) {
    for (const [key, rate] of rates) if (now - rate.at >= 60000) rates.delete(key);
    if (rates.size >= 10000 && !rates.has(id)) return false;
  }
  const rate = rates.get(id);
  const nextRate = !rate || now - rate.at >= 60000 ? { at: now, count: 1 } : { at: rate.at, count: rate.count + 1 };
  rates.set(id, nextRate);
  return nextRate.count <= 120;
}

async function writePresence(fields, isLeave, now) {
  const identity = { user: fields.user, tabId: fields.tabId };
  const newer = { ...identity, $or: [{ sequence: { $lt: fields.sequence } }, { sequence: { $exists: false } }] };
  const update = { $set: fields, ...(isLeave ? { $setOnInsert: { activityKey: 'other', lastInteractionAt: new Date(now) } } : {}) };
  const existing = await Presence.findOne(identity).select('sequence lastSeenAt').lean();
  if (existing && (existing.sequence || 0) >= fields.sequence) return;
  if (existing && new Date(existing.lastSeenAt).getTime() >= now - RECENT_MS) {
    // A delayed heartbeat must never overwrite a newer leave or page update.
    await Presence.updateOne(newer, update, { runValidators: true });
    return;
  }

  // Only new/re-admitted tabs need a transaction. Serializing admission on a
  // small per-user document keeps simultaneous leave-first requests inside
  // the same cap, while ordinary 30-second beats use one atomic update.
  try {
    await Capacity.updateOne({ _id: fields.user }, { $set: { lastUsedAt: new Date(now) }, $setOnInsert: { revision: 0 } }, { upsert: true });
  } catch (error) { if (error.code !== 11000) throw error; }
  try {
    await Presence.db.transaction(async session => {
      const locked = await Capacity.updateOne({ _id: fields.user }, { $inc: { revision: 1 }, $set: { lastUsedAt: new Date(now) } }, { session });
      if (locked.matchedCount !== 1) throw Object.assign(new Error('Please retry this activity update.'), { statusCode: 409 });
      const row = await Presence.findOne(identity).select('sequence lastSeenAt').session(session).lean();
      if (row && (row.sequence || 0) >= fields.sequence) return;
      if ((!row || new Date(row.lastSeenAt).getTime() < now - RECENT_MS) &&
          await Presence.countDocuments({ user: fields.user, lastSeenAt: { $gte: new Date(now - RECENT_MS) } }).session(session) >= MAX_RECENT_TABS) {
        throw Object.assign(new Error('Too many recent tabs. Activity will resume as older tabs expire.'), { statusCode: 429 });
      }
      await Presence.updateOne(newer, update, { upsert: !row, runValidators: true, session });
    });
  } catch (error) {
    // A concurrent newer sequence already owns this tab. Never retry an
    // upsert conflict as an unconditional write, which could resurrect it.
    if (error.code !== 11000) throw error;
  }
}

router.post('/heartbeat', wrap(async (req, res) => {
  const now = Date.now(), fields = heartbeatFields(req.body, req.user, now);
  if (!allowWrite(String(fields.user), now)) return res.status(429).json({ message: 'Please wait before reporting activity again.' });
  await writePresence(fields, false, now);
  res.json({ success: true });
}));

router.post('/leave', wrap(async (req, res) => {
  const now = Date.now(), fields = leaveFields(req.body, req.user, now);
  if (!allowWrite(String(fields.user), now)) return res.status(429).json({ message: 'Please wait before reporting activity again.' });
  await writePresence(fields, true, now);
  res.json({ success: true });
}));

router.get('/active', mainOnly, wrap(async (req, res) => {
  const now = Date.now();
  const sessions = await Presence.find({ lastSeenAt: { $gte: new Date(now - RECENT_MS) } }).sort({ lastSeenAt: -1 }).limit(10000).lean();
  const ids = [...new Set(sessions.map(row => String(row.user)))];
  const users = await access.system(() => User.find({ _id: { $in: ids }, isActive: { $ne: false }, portalTestOwner: null })
    .select('_id name role adminTier classLevel isActive portalTestOwner sessionVersion').lean());
  let people = summarizePresence(sessions, users, now);
  const summary = { active: 0, idle: 0, offline: 0, studying: 0, working: 0 };
  for (const person of people) {
    summary[person.status]++;
    if (person.status === 'active' && ['studying', 'working'].includes(person.activityCategory)) summary[person.activityCategory]++;
  }
  const status = typeof req.query.status === 'string' ? req.query.status : 'all';
  const role = typeof req.query.role === 'string' ? req.query.role : 'all';
  const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 100).toLowerCase() : '';
  if (!['all', 'active', 'idle', 'offline'].includes(status) || !['all', 'student', 'teacher', 'external_teacher', 'admin', 'parent'].includes(role)) {
    return res.status(400).json({ message: 'Choose a valid status or role.' });
  }
  people = people.filter(person => (status === 'all' || person.status === status) && (role === 'all' || person.role === role) && (!search || person.name.toLowerCase().includes(search)));
  const page = Math.max(1, Math.min(10000, parseInt(req.query.page, 10) || 1)), total = people.length;
  res.json({ people: people.slice((page - 1) * 30, page * 30), summary, page, pages: Math.ceil(total / 30), total, checkedAt: new Date(now), limited: sessions.length === 10000 });
}));
module.exports = router;
