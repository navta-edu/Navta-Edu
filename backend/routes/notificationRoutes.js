const router = require('express').Router();
const User = require('../models/User');
const { Notification, Receipt } = require('../models/Notification');
const { activeAccounts, fail, inbox, isId, manualInput, publishNotification } = require('../services/notifications');
const { notificationSummary, readChat } = require('../services/chatNotifications');
const { system } = require('../services/institutionAccess');
const { protect, mainOnly } = require('../middleware/auth');

const noticeFields = 'kind title summary body path createdAt';
const personFields = 'name email role adminTier';
const sort = { createdAt: -1, notification: -1 };
const pageSize = 20;
const unread = user => ({ ...inbox(user), readAt: null });
const count = user => Receipt.countDocuments(unread(user));
const asItem = row => ({ ...row.notification, readAt: row.readAt });
const notFound = () => fail(404, 'Notification not found.');
function pageOf(req) {
  const value = req.query.page;
  if (value === undefined) return 1;
  if (typeof value !== 'string' || !/^[1-9]\d{0,5}$/.test(value)) throw fail(400, 'Select a valid page.');
  return Number(value);
}
function paginate(query, page) {
  return query.skip((page - 1) * pageSize).limit(pageSize + 1);
}
function wrap(handler) {
  return async (req, res) => {
    try { await handler(req, res); }
    catch (error) {
      if (error.statusCode >= 400 && error.statusCode < 500) {
        return res.status(error.statusCode).json({ message: error.message });
      }
      console.error('Notification request failed:', error.name);
      res.status(503).json({ message: 'Notifications are temporarily unavailable. Try again shortly.' });
    }
  };
}

router.use(protect);
router.use(async (req, res, next) => {
  if (req.portalTest || req.user.portalTestOwner) return res.status(403).json({ message: 'Notifications are unavailable in preview.' });
  if (req.method === 'GET' && req.user.role === 'admin') {
    // Also covers the first request after a transient startup failure.
    try { await require('../services/releaseNotifications').ensureReleaseNotifications(); }
    catch (error) { console.error('Release notification deferred:', error.name); }
  }
  next();
});

router.get('/summary', wrap(async (req, res) => {
  res.json(await notificationSummary(req, noticeFields));
}));

router.get('/', wrap(async (req, res) => {
  const page = pageOf(req);
  const filter = req.query.unread === 'true' ? unread(req.user) : inbox(req.user);
  const [rows, unreadCount] = await Promise.all([
    paginate(Receipt.find(filter).sort(sort), page).populate('notification', noticeFields).lean(),
    count(req.user),
  ]);
  const items = rows.slice(0, pageSize).filter(row => row.notification).map(asItem);
  res.json({ items, unreadCount, page, hasMore: rows.length > pageSize });
}));

router.patch('/read-all', wrap(async (req, res) => {
  const now = new Date();
  await Receipt.updateMany({ ...unread(req.user), createdAt: { $lte: now } }, { $set: { readAt: now } });
  res.json({ unreadCount: await count(req.user) });
}));

router.patch('/chat/:id/read', wrap(async (req, res) => {
  const markedCount = await readChat(req);
  res.json({ markedCount, unreadCount: await count(req.user) });
}));

router.patch('/:id/read', wrap(async (req, res) => {
  if (!isId(req.params.id)) throw notFound();
  const filter = { ...inbox(req.user), notification: req.params.id };
  // Concurrent opens and retries must preserve the first read time.
  const row = await Receipt.findOneAndUpdate({ ...filter, readAt: null }, { $set: { readAt: new Date() } },
    { new: true }).select('readAt').lean() || await Receipt.findOne(filter).select('readAt').lean();
  if (!row) throw notFound();
  res.json({ readAt: row.readAt, unreadCount: await count(req.user) });
}));

// The remaining endpoints are platform-wide Main Admin tools. Private messages
// and institutional event notifications are never part of this report.
router.use(mainOnly);
router.get('/people', wrap(async (req, res) => {
  const page = pageOf(req);
  const search = req.query.search ?? '';
  if (typeof search !== 'string' || search.length > 100) throw fail(400, 'Search by a name or email up to 100 characters.');
  const filter = { ...activeAccounts };
  if (search.trim()) {
    const value = new RegExp(search.trim().replace(/[.*+?^$|{}()[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ name: value }, { email: value }];
  }
  const rows = await system(() => paginate(User.find(filter).select(personFields).sort({ name: 1, _id: 1 }), page).lean());
  res.json({ people: rows.slice(0, pageSize), hasMore: rows.length > pageSize, page });
}));

router.post('/announce', wrap(async (req, res) => {
  const notice = await publishNotification(manualInput(req.body, req.user._id));
  res.status(201).json(notice);
}));

router.get('/sent', wrap(async (req, res) => {
  const page = pageOf(req);
  const rows = await paginate(Notification.find({ trackable: true }).sort({ createdAt: -1, _id: -1 })
    .select(noticeFields + ' audienceLabel recipientCount'), page).lean();
  const items = rows.slice(0, pageSize);
  const reads = await Receipt.aggregate([
    { $match: { notification: { $in: items.map(item => item._id) }, readAt: { $ne: null } } },
    { $group: { _id: '$notification', count: { $sum: 1 } } },
  ]);
  const counts = new Map(reads.map(row => [String(row._id), row.count]));
  res.json({ items: items.map(item => ({ ...item, readCount: counts.get(String(item._id)) || 0 })),
    hasMore: rows.length > pageSize, page });
}));

router.get('/:id/receipts', wrap(async (req, res) => {
  const page = pageOf(req);
  if (!isId(req.params.id)) throw notFound();
  const item = await Notification.findOne({ _id: req.params.id, trackable: true }).select('recipientCount').lean();
  if (!item) throw notFound();
  const filter = { notification: item._id };
  const [rows, readCount] = await Promise.all([
    paginate(Receipt.find(filter).sort({ readAt: -1, recipient: 1 }), page).lean(),
    Receipt.countDocuments({ ...filter, readAt: { $ne: null } }),
  ]);
  const users = await system(() => User.find({ _id: { $in: rows.map(row => row.recipient) } }).select(personFields).lean());
  const byId = new Map(users.map(user => [String(user._id), user]));
  const people = rows.slice(0, pageSize).map(row => ({
    _id: row.recipient, name: 'Former user', role: row.role, ...byId.get(String(row.recipient)), readAt: row.readAt,
  }));
  res.json({ people, recipientCount: item.recipientCount, readCount, page, hasMore: rows.length > pageSize });
}));

module.exports = router;
