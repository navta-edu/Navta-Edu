const { Notification, Receipt } = require('../models/Notification');
const { hasFeature, isFaculty } = require('./institutionFeatures');
const { fail, inbox, isId } = require('./notifications');

const chatKinds = ['chat', 'message'];
const chatPath = (team, id) => (team ? '/admin/team-chat?conversation=' : '/institution?tool=chat&conversation=') + id;

// Use exactly the same access filter as the institution chat list and reader.
function visibleThreads(req) {
  const classes = { kind: 'class' };
  if (!isFaculty(req.user)) {
    classes.classLevel = req.user.classLevel;
    classes.$or = [{ section: '' }, { section: req.user.section || '' }];
  }
  return { $or: [{ kind: 'direct', participants: req.user.id }, classes] };
}

function sourceFor(req) {
  if (req.user.role === 'admin') return {
    team: true, prefix: 'team-chat:', filter: { participants: req.user._id },
    Conversation: require('../models/TeamConversation'), Message: require('../models/TeamMessage')
  };
  if (req.user.institution && (isFaculty(req.user) || req.user.role === 'student') && hasFeature(req, 'chat')) {
    return {
      team: false, prefix: 'institution-chat:', filter: visibleThreads(req),
      Conversation: require('../models/InstitutionConversation'), Message: require('../models/InstitutionMessage')
    };
  }
  return null;
}

// New receipts carry a conversation ID, so polling only groups indexed unread
// rows. Resolve older message keys in bulk without loading any message bodies.
async function legacyGroups(source, rows) {
  if (!rows.length) return [];
  const ids = rows.map(row => row.key.startsWith(source.prefix) ? row.key.slice(source.prefix.length) : '');
  const messages = await source.Message.find({ _id: { $in: ids.filter(isId) } }).select('conversation').lean();
  const threads = new Map(messages.map(message => [String(message._id), message.conversation]));
  return rows.map((row, i) => ({ ...row, _id: threads.get(ids[i]), count: 1 }));
}

async function notificationSummary(req, noticeFields) {
  const source = sourceFor(req);
  const group = { count: { $sum: 1 }, notification: { $first: '$notification' }, createdAt: { $first: '$createdAt' } };
  const facets = { totals: [{ $group: { _id: null, ...group } }] };
  if (source) {
    facets.chats = [{ $match: { conversation: { $type: 'objectId' } } }, { $group: { _id: '$conversation', ...group } }];
    facets.legacy = [
      { $match: { conversation: { $exists: false } } },
      { $lookup: { from: Notification.collection.name, localField: 'notification', foreignField: '_id', as: 'notice' } },
      { $unwind: '$notice' },
      { $match: { 'notice.kind': { $in: chatKinds } } },
      { $project: { notification: 1, createdAt: 1, key: '$notice.key' } }
    ];
  }
  const [result] = await Receipt.aggregate([
    { $match: { ...inbox(req.user), readAt: null } },
    { $sort: { createdAt: -1, notification: -1 } },
    { $facet: facets }
  ]);
  const all = result.totals[0];
  const summary = { unreadCount: all?.count || 0, latestUnread: null, chatUnreadCount: 0, latestUnreadChat: null, unreadChats: {} };
  if (!all) return summary;
  let latest;
  if (source) {
    const groups = result.chats.concat(await legacyGroups(source, result.legacy));
    const ids = [...new Set(groups.filter(row => row._id).map(row => String(row._id)))];
    const allowed = ids.length ? await source.Conversation.find({ _id: { $in: ids }, ...source.filter }).distinct('_id') : [];
    const visible = new Set(allowed.map(String));
    for (const row of groups) {
      if (row._id) {
        const id = String(row._id);
        if (!visible.has(id)) continue;
        summary.unreadChats[id] = (summary.unreadChats[id] || 0) + row.count;
      }
      summary.chatUnreadCount += row.count;
      if (!latest || row.createdAt > latest.createdAt ||
          (+row.createdAt === +latest.createdAt && String(row.notification) > String(latest.notification))) latest = row;
    }
  }
  const ids = [all.notification, latest?.notification].filter(Boolean);
  const notices = await Notification.find({ _id: { $in: ids } }).select(noticeFields).lean();
  for (const notice of notices) {
    const item = { ...notice, readAt: null };
    if (latest && notice._id.equals(latest.notification) && chatKinds.includes(notice.kind)) {
      if (latest._id) item.path = chatPath(source.team, latest._id);
      summary.latestUnreadChat = item;
    }
    if (notice._id.equals(all.notification)) summary.latestUnread = item;
  }
  return summary;
}

async function readChat(req) {
  const source = sourceFor(req);
  const id = req.params.id;
  if (!source || !isId(id) || !await source.Conversation.exists({ _id: id, ...source.filter })) {
    throw fail(404, 'Conversation not found.');
  }
  const ids = req.body?.messageIds;
  if (!Array.isArray(ids) || !ids.length || ids.length > 100 || !ids.every(isId)) {
    throw fail(400, 'Select up to 100 loaded chat messages.');
  }
  // Check the actual messages in the requested thread, never trust a client
  // timestamp or mark all chat alerts. Messages arriving later stay unread.
  const messages = await source.Message.find({ _id: { $in: ids }, conversation: id }).distinct('_id');
  const notices = await Notification.find({
    kind: { $in: chatKinds }, key: { $in: messages.map(message => source.prefix + message) }
  }).distinct('_id');
  if (!notices.length) return 0;
  const result = await Receipt.updateMany({
    ...inbox(req.user), readAt: null, notification: { $in: notices },
    $or: [{ conversation: id }, { conversation: { $exists: false } }]
  }, { $set: { readAt: new Date() } });
  return result.modifiedCount;
}

module.exports = { chatPath, visibleThreads, notificationSummary, readChat };
