const router = require('express').Router();
const User = require('../models/User');
const Conversation = require('../models/TeamConversation');
const Message = require('../models/TeamMessage');
const access = require('../services/institutionAccess');

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const isId = value => typeof value === 'string' && /^[a-f0-9]{24}$/i.test(value);
const userId = req => String(req.user._id || req.user.id);
const asObject = value => value?.toObject ? value.toObject() : value;
const text = value => typeof value === 'string' ? value.trim() : '';
const activeAdmins = { role: 'admin', isActive: { $ne: false }, portalTestOwner: null };
const rates = new Map();

function allow(key, windowMs, limit) {
  const now = Date.now();
  if (rates.size > 10000) {
    for (const [id, bucket] of rates) if (now - bucket.at >= 60000) rates.delete(id);
    if (rates.size > 10000 && !rates.has(key)) return false;
  }
  const bucket = rates.get(key) || { at: now, count: 0 };
  if (now - bucket.at >= windowMs) { bucket.at = now; bucket.count = 0; }
  bucket.count++;
  rates.set(key, bucket);
  return bucket.count <= limit;
}

function pageNumber(value) {
  if (value === undefined) return 1;
  if (typeof value !== 'string' || !/^[1-9]\d{0,4}$/.test(value)) throw fail(400, 'Choose a valid page.');
  return Number(value);
}

function memberIds(input, creator) {
  if (!Array.isArray(input) || input.length > 30 || input.some(id => !isId(id))) {
    throw fail(400, 'Choose up to 29 other team members.');
  }
  const ids = [...new Set([creator, ...input].map(id => id.toLowerCase()))];
  if (ids.length < 2 || ids.length > 30) throw fail(400, 'Choose 2–30 team members, including the group creator.');
  return ids;
}

async function availableMembers(ids) {
  const people = await access.system(() => User.find({ ...activeAdmins, _id: { $in: ids } })
    .select('_id name role adminTier').lean());
  if (people.length !== ids.length) throw fail(400, 'Choose active NAVTA administrators or team members.');
  return people;
}

// Populate only explicitly referenced staff identities. A caller's selected
// institute must not hide their own colleagues or expose a broader user list.
async function namesFor(ids) {
  const unique = [...new Set(ids.map(String))];
  if (!unique.length) return new Map();
  const people = await access.system(() => User.find({
    role: 'admin', portalTestOwner: null, _id: { $in: unique }
  }).select('_id name role adminTier isActive').lean());
  return new Map(people.map(person => [String(person._id), person]));
}

function publicPerson(id, people) {
  const person = people.get(String(id));
  return {
    _id: String(id), name: person?.name || 'Former team member', role: 'admin',
    adminTier: person?.adminTier || 'sub', available: Boolean(person && person.isActive !== false)
  };
}

async function conversationData(conversations) {
  const people = await namesFor(conversations.flatMap(conversation => conversation.participants));
  return conversations.map(value => {
    const conversation = asObject(value);
    return { ...conversation, participants: conversation.participants.map(id => publicPerson(id, people)) };
  });
}

async function messageData(messages) {
  const people = await namesFor(messages.map(message => message.sender));
  return messages.map(value => {
    const message = asObject(value);
    return { ...message, sender: publicPerson(message.sender, people) };
  });
}

async function thread(req) {
  if (!isId(req.params.id)) throw fail(404, 'Conversation not found.');
  const conversation = await Conversation.findOne({ _id: req.params.id, participants: userId(req) }).lean();
  if (!conversation) throw fail(404, 'Conversation not found.');
  return conversation;
}

const wrap = fn => async (req, res) => {
  try { await fn(req, res); }
  catch (error) {
    const status = error.statusCode || (['CastError', 'ValidationError'].includes(error.name) ? 400 : error.code === 11000 ? 409 : 500);
    res.status(status).json({ success: false, message: error.statusCode ? error.message :
      status === 400 ? 'Check the conversation details and retry.' : status === 409 ?
        'The conversation changed. Refresh and retry.' : 'Team chat could not be loaded. Please retry.' });
  }
};

router.use(require('../middleware/auth').protect);
router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  if (!req.user) return res.status(401).json({ success: false, message: 'Sign in to use team chat.' });
  if (req.user.role !== 'admin' || req.user.isActive === false || req.user.portalTestOwner || req.portalTest ||
      !isId(userId(req))) return res.status(403).json({ success: false, message: 'Team chat is available to active NAVTA administrators and team members.' });
  next();
});

router.get('/people', wrap(async (req, res) => {
  const page = pageNumber(req.query.page);
  if (req.query.search !== undefined && (typeof req.query.search !== 'string' || req.query.search.length > 120)) {
    throw fail(400, 'Search by a name of up to 120 characters.');
  }
  const filter = { ...activeAdmins, _id: { $ne: userId(req) } };
  const search = text(req.query.search);
  if (search) filter.name = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  const people = await access.system(() => User.find(filter).select('_id name role adminTier')
    .sort({ name: 1, _id: 1 }).skip((page - 1) * 50).limit(51).lean());
  res.json({ success: true, people: people.slice(0, 50), page, hasMore: people.length > 50 });
}));

router.get('/', wrap(async (req, res) => {
  const page = pageNumber(req.query.page);
  const filter = { participants: userId(req) };
  const [conversations, total] = await Promise.all([
    Conversation.find(filter).sort({ lastMessageAt: -1, _id: -1 }).skip((page - 1) * 30).limit(30).lean(),
    Conversation.countDocuments(filter)
  ]);
  res.json({ success: true, conversations: await conversationData(conversations), page, pages: Math.ceil(total / 30) });
}));

router.post('/', wrap(async (req, res) => {
  const actor = userId(req);
  if (!req.body || !['direct', 'group'].includes(req.body.kind)) throw fail(400, 'Choose a direct conversation or group.');
  let conversation;
  if (req.body.kind === 'direct') {
    if (!isId(req.body.recipientId) || req.body.recipientId.toLowerCase() === actor.toLowerCase()) {
      throw fail(400, 'Choose another active team member.');
    }
    const participants = [actor, req.body.recipientId.toLowerCase()].sort();
    await availableMembers(participants);
    const pairKey = participants.join(':');
    conversation = await Conversation.findOne({ kind: 'direct', pairKey, participants: actor }).lean();
    if (!conversation) {
      if (!allow('start:' + actor, 60000, 12)) throw fail(429, 'Please wait before starting another conversation.');
      try { conversation = await Conversation.create({ kind: 'direct', title: 'Direct conversation', participants, pairKey, createdBy: actor }); }
      catch (error) {
        if (error.code !== 11000) throw error;
        conversation = await Conversation.findOne({ kind: 'direct', pairKey, participants: actor }).lean();
        if (!conversation) throw fail(409, 'The conversation changed. Refresh and retry.');
      }
    }
  } else {
    const title = text(req.body.title);
    if (!title || title.length > 140) throw fail(400, 'Enter a group name of up to 140 characters.');
    const participants = memberIds(req.body.participantIds, actor);
    await availableMembers(participants);
    if (!allow('start:' + actor, 60000, 12)) throw fail(429, 'Please wait before starting another conversation.');
    conversation = await Conversation.create({ kind: 'group', title, participants, createdBy: actor });
  }
  res.status(201).json({ success: true, conversation: (await conversationData([asObject(conversation)]))[0] });
}));

router.get('/:id/messages', wrap(async (req, res) => {
  const conversation = await thread(req);
  const filter = { conversation: conversation._id };
  if (req.query.before !== undefined) {
    if (!isId(req.query.before)) throw fail(400, 'Choose a valid message cursor.');
    filter._id = { $lt: req.query.before };
  }
  const messages = await Message.find(filter).sort({ _id: -1 }).limit(51).lean();
  const hasMore = messages.length > 50;
  res.json({ success: true, conversation: (await conversationData([conversation]))[0],
    messages: await messageData(messages.slice(0, 50).reverse()), hasMore });
}));

router.post('/:id/messages', wrap(async (req, res) => {
  const conversation = await thread(req);
  const actor = userId(req), body = text(req.body?.body), clientId = req.body?.clientId;
  if (!body || body.length > 3000 || typeof clientId !== 'string' || !/^[A-Za-z0-9_-]{8,80}$/.test(clientId)) {
    throw fail(400, 'Write a message of up to 3,000 characters and retry.');
  }
  const key = { conversation: conversation._id, sender: actor, clientId };
  let message = await Message.findOne(key).lean();
  if (message) {
    if (message.body !== body) throw fail(409, 'This message retry identifier was already used. Retry with a new message.');
    return res.json({ success: true, message: (await messageData([message]))[0] });
  }
  if (conversation.kind === 'direct') {
    try { await availableMembers(conversation.participants.map(String)); }
    catch (error) { if (error.statusCode === 400) throw fail(403, 'This team member is no longer available for messages.'); throw error; }
  }
  if (!allow('send:' + actor, 10000, 8)) throw fail(429, 'Messages are arriving too quickly. Wait a few seconds and retry.');
  let created = false;
  try {
    // Membership changes and accepted messages both write the conversation.
    // The transaction makes their ordering atomic: removal cannot commit
    // between this authorization check and insertion of a new message.
    await Message.db.transaction(async session => {
      const accepted = await Conversation.updateOne({
        _id: conversation._id, participants: actor, __v: conversation.__v
      }, { $max: { lastMessageAt: new Date() } }, { session });
      if (accepted.matchedCount !== 1) throw fail(409, 'The conversation changed. Refresh before sending.');
      [message] = await Message.create([{ ...key, body }], { session });
      const saved = asObject(message);
      const preview = Array.from(body).slice(0, 100).join('');
      await Conversation.updateOne({ _id: conversation._id, lastMessageAt: { $lte: saved.createdAt } },
        { $set: { lastMessageAt: saved.createdAt, lastMessagePreview: preview } }, { session });
    });
    created = true;
  }
  catch (error) {
    if (error.code !== 11000) throw error;
    message = await Message.findOne(key).lean();
    if (!message || message.body !== body) throw fail(409, 'This message retry identifier was already used. Retry with a new message.');
  }
  const saved = asObject(message);
  if (created) await require('../services/notificationEvents').teamChat(req, conversation, saved);
  res.status(created ? 201 : 200).json({ success: true, message: (await messageData([saved]))[0] });
}));

router.patch('/:id', wrap(async (req, res) => {
  const conversation = await thread(req), actor = userId(req);
  if (conversation.kind !== 'group' || String(conversation.createdBy) !== actor) throw fail(403, 'Only the group creator can change this group.');
  const fields = {};
  if (req.body?.title !== undefined) {
    const title = text(req.body.title);
    if (!title || title.length > 140) throw fail(400, 'Enter a group name of up to 140 characters.');
    fields.title = title;
  }
  if (req.body?.participantIds !== undefined) {
    fields.participants = memberIds(req.body.participantIds, actor);
    await availableMembers(fields.participants);
  }
  if (!Object.keys(fields).length) throw fail(400, 'Choose a group name or its members.');
  if (req.body.version !== undefined && (!Number.isSafeInteger(req.body.version) || req.body.version < 0 || req.body.version !== conversation.__v)) {
    throw fail(409, 'The group changed. Refresh before saving.');
  }
  const updated = await Conversation.findOneAndUpdate({
    _id: conversation._id, kind: 'group', createdBy: actor, participants: actor, __v: conversation.__v
  }, { $set: fields, $inc: { __v: 1 } }, { new: true, runValidators: true }).lean();
  if (!updated) throw fail(409, 'The group changed. Refresh before saving.');
  res.json({ success: true, conversation: (await conversationData([updated]))[0] });
}));

module.exports = router;
