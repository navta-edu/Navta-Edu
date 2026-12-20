const mongoose = require('mongoose');
const User = require('../models/User');
const { Notification, Receipt } = require('../models/Notification');
const access = require('./institutionAccess');

const audienceNames = Object.freeze({
  admins: 'Main Admin and subadmins', subadmins: 'Subadmins', all: 'All users',
  student: 'Students', teacher: 'Teachers', external_teacher: 'External teachers', parent: 'Parents',
  selected: 'Selected people',
});
const activeAccounts = { isActive: { $ne: false }, portalTestOwner: null };
const isId = id => typeof id === 'string' && /^[a-f0-9]{24}$/i.test(id);
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const plain = value => typeof value === 'string' ? value.trim() : '';
const preview = value => {
  const text = plain(value).replace(/\s+/g, ' ');
  return text.length <= 220 ? text : text.slice(0, 218).trimEnd() + '…';
};

function manualInput(input, sender) {
  const { title, body, audience, clientId, userIds } = input || {};
  if (!plain(title) || title.trim().length > 120 || !plain(body) || body.trim().length > 3000) {
    throw fail(400, 'Enter a title up to 120 characters and a message up to 3,000 characters.');
  }
  if (typeof audience !== 'string' || !Object.hasOwn(audienceNames, audience)) {
    throw fail(400, 'Choose who should receive the announcement.');
  }
  if (typeof clientId !== 'string' || !/^[A-Za-z0-9_-]{8,80}$/.test(clientId)) {
    throw fail(400, 'Reopen the announcement and try again.');
  }
  let recipientIds;
  if (audience === 'selected') {
    if (!Array.isArray(userIds) || !userIds.length || userIds.length > 100 || !userIds.every(isId)) {
      throw fail(400, 'Choose 1–100 people.');
    }
    recipientIds = [...new Set(userIds.map(id => id.toLowerCase()))].sort();
  } else if (userIds !== undefined && (!Array.isArray(userIds) || userIds.length)) {
    throw fail(400, 'Choose either individual accounts or one group.');
  }
  return { key: 'announce:' + sender + ':' + clientId, kind: 'announcement', audience,
    recipientIds, title: title.trim(), body: body.trim(), summary: preview(body) };
}

function audienceQuery(audience, recipientIds) {
  if (audience === 'selected') {
    if (!Array.isArray(recipientIds)) throw fail(400, 'Select recipients.');
    return { _id: { $in: recipientIds } };
  }
  if (audience === 'admins') return { role: 'admin' };
  if (audience === 'subadmins') return { role: 'admin', adminTier: { $ne: 'main' } };
  if (audience === 'all') return {};
  if (['student', 'teacher', 'external_teacher', 'parent'].includes(audience)) return { role: audience };
  throw fail(400, 'Select recipients.');
}

// Only internal event handlers and the Main Admin route may call this. Never
// pass through a request body. The unique key covers concurrent send/retry races.
async function publishNotification({ key, kind, title, body, summary, path = '', audience = 'selected',
  recipientIds, institution = null, conversation }) {
  const manual = kind === 'announcement' && key.startsWith('announce:');
  const values = { key, kind, title: plain(title), body: plain(body) || plain(summary) || plain(title),
    summary: preview(summary || body || title), path, audienceLabel: audienceNames[audience],
    trackable: manual || kind === 'release' };
  if (path && !/^\/(?!\/)[^\\\s\x00-\x1f]*$/.test(path)) throw fail(400, 'Invalid notification destination.');
  const filter = { ...activeAccounts, ...audienceQuery(audience, recipientIds) };
  if (institution) filter.$or = [{ institution }, { role: 'admin' }];
  await Promise.all([Notification.init(), Receipt.init()]);
  const alreadySent = async entry => {
    if (manual) {
      const different = entry.title !== values.title || entry.body !== values.body ||
        entry.audienceLabel !== values.audienceLabel;
      if (different || (recipientIds && (entry.recipientCount !== recipientIds.length ||
        await Receipt.countDocuments({ notification: entry._id, recipient: { $in: recipientIds } }) !== recipientIds.length))) {
        throw fail(409, 'This send was already completed with different details. Start a new announcement.');
      }
    }
    return { _id: entry._id, recipientCount: entry.recipientCount };
  };
  const existing = await Notification.findOne({ key }).lean();
  if (existing) return alreadySent(existing);
  try {
    return await access.system(() => mongoose.connection.transaction(async session => {
      const people = await User.find(filter).select('_id role').session(session).lean();
      if (manual && recipientIds && people.length !== recipientIds.length) {
        throw fail(400, 'One or more selected accounts are no longer available. Refresh the selection.');
      }
      if (!people.length) {
        if (manual) throw fail(400, 'There are no active recipients in this audience.');
        return { recipientCount: 0 };
      }
      const [notice] = await Notification.create([{ ...values, recipientCount: people.length }], { session });
      for (let offset = 0; offset < people.length; offset += 1000) {
        const deliveries = people.slice(offset, offset + 1000).map(person => ({
          notification: notice._id, recipient: person._id, role: person.role, institution,
          conversation: kind === 'chat' || kind === 'message' ? conversation : null,
          createdAt: notice.createdAt, readAt: null,
        }));
        await Receipt.insertMany(deliveries, { session });
      }
      return { _id: notice._id, recipientCount: people.length };
    }));
  } catch (error) {
    if (error.code === 11000) {
      const winner = await Notification.findOne({ key }).lean();
      if (winner) return alreadySent(winner);
    }
    throw error;
  }
}

// Recipients must still hold the role and institution access they had at send.
// A selected toolbar institution is never a substitute for the authenticated user.
function inbox(user) {
  const query = { recipient: user._id, role: user.role };
  if (user.role !== 'admin') query.institution = { $in: [null, ...(user.institution ? [user.institution] : [])] };
  else if (!access.isMain(user) && user.assignedInstitutions?.length) {
    query.institution = { $in: [null, ...user.assignedInstitutions] };
  }
  return query;
}

module.exports = { activeAccounts, isId, fail, manualInput, publishNotification, inbox };
