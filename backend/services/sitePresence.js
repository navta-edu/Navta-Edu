const activities = require('../config/siteActivities.json');
const activityByKey = new Map(activities.map(item => [item.key, item]));
const ONLINE_MS = 90000;
const ACTIVE_MS = 120000;
const RECENT_MS = 86400000;
const MAX_RECENT_TABS = 100;

function validUpdate(body) {
  return body && typeof body.tabId === 'string' && /^[A-Za-z0-9_-]{8,80}$/.test(body.tabId) &&
    Number.isSafeInteger(body.sequence) && body.sequence >= 1;
}

function heartbeatFields(body, user, now = Date.now()) {
  if (!validUpdate(body) ||
      typeof body.visible !== 'boolean' || !activityByKey.has(body.activityKey) ||
      typeof body.lastInteractionAt !== 'number' || !Number.isFinite(body.lastInteractionAt)) {
    throw Object.assign(new Error('Invalid activity update.'), { statusCode: 400 });
  }
  return {
    user: user._id || user.id,
    tabId: body.tabId,
    sessionVersion: user.sessionVersion || 0,
    sequence: body.sequence,
    activityKey: body.activityKey,
    visible: body.visible,
    connected: true,
    lastInteractionAt: new Date(Math.min(now, Math.max(now - RECENT_MS, body.lastInteractionAt))),
    lastSeenAt: new Date(now),
  };
}

function leaveFields(body, user, now = Date.now()) {
  if (!validUpdate(body)) throw Object.assign(new Error('Invalid activity update.'), { statusCode: 400 });
  return {
    user: user._id || user.id, tabId: body.tabId, sessionVersion: user.sessionVersion || 0,
    sequence: body.sequence, connected: false, visible: false, lastSeenAt: new Date(now)
  };
}

function summarizePresence(sessions, users, now = Date.now()) {
  const byUser = new Map(users.map(user => [String(user._id), user]));
  const grouped = new Map();
  for (const session of sessions) {
    const id = String(session.user), user = byUser.get(id);
    if (!user || user.isActive === false || user.portalTestOwner || (session.sessionVersion || 0) !== (user.sessionVersion || 0)) continue;
    if (!grouped.has(id)) grouped.set(id, []);
    grouped.get(id).push(session);
  }
  return [...grouped].map(([id, tabs]) => {
    const user = byUser.get(id);
    const online = tabs.filter(tab => tab.connected !== false && new Date(tab.lastSeenAt).getTime() > now - ONLINE_MS);
    const foreground = online.filter(tab => tab.visible);
    const pool = foreground.length ? foreground : online.length ? online : tabs;
    const current = [...pool].sort((a, b) => {
      const field = foreground.length ? 'lastInteractionAt' : 'lastSeenAt';
      return new Date(b[field]) - new Date(a[field]) || new Date(b.lastSeenAt) - new Date(a.lastSeenAt);
    })[0];
    const latest = [...tabs].sort((a, b) => new Date(b.lastSeenAt) - new Date(a.lastSeenAt))[0];
    const activity = activityByKey.get(current.activityKey) || activityByKey.get('other');
    const status = !online.length ? 'offline' : current.visible && new Date(current.lastInteractionAt).getTime() > now - ACTIVE_MS ? 'active' : 'idle';
    return {
      _id: id, name: user.name, role: user.role, adminTier: user.adminTier,
      classLevel: user.classLevel || '', status,
      activity: activity.label, activityCategory: activity.category,
      lastSeenAt: latest.lastSeenAt, lastInteractionAt: current.lastInteractionAt,
    };
  }).sort((a, b) => ({ active: 0, idle: 1, offline: 2 }[a.status] - { active: 0, idle: 1, offline: 2 }[b.status]) || new Date(b.lastSeenAt) - new Date(a.lastSeenAt));
}

module.exports = { heartbeatFields, leaveFields, summarizePresence, ONLINE_MS, ACTIVE_MS, RECENT_MS, MAX_RECENT_TABS };
