const test = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');
const express = require('express');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const User = require('../models/User');
const Institution = require('../models/Institution');
const { Notification, Receipt } = require('../models/Notification');
const { publishNotification } = require('../services/notifications');
const router = require('../routes/notificationRoutes');

const uri = process.env.TEST_MONGODB_URI;
test('signed-in notification inbox, targeting and Main Admin read receipts', {
  skip: !uri && 'Use a disposable local MongoDB replica set.',
}, async t => {
  const target = new URL(uri);
  assert.equal(target.protocol, 'mongodb:');
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname));
  assert.equal(target.username + target.password, '');
  const name = 'navta_notification_inbox_test';
  await mongoose.connect(uri, { dbName: name });
  assert.equal(mongoose.connection.name, name);
  await mongoose.connection.dropDatabase();
  const oldSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = randomBytes(32).toString('hex');
  const app = express();
  app.use(express.json());
  app.use('/api/notifications', router);
  const server = app.listen(0, '127.0.0.1');
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
    if (oldSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = oldSecret;
  });
  await Promise.all([User.init(), Notification.init(), Receipt.init(), Institution.init()]);
  const id = () => new mongoose.Types.ObjectId();
  const ids = Object.fromEntries(['main', 'sub', 'teacher', 'student', 'parent', 'external_teacher',
    'preview', 'suspended', 'other'].map(key => [key, id()]));
  const inst = id();
  await Institution.create({ _id: inst, name: 'School', code: 'BELL', createdBy: ids.main });
  await User.collection.insertMany(Object.entries(ids).map(([key, _id]) => ({
    _id, name: key, email: key + '@bell.test', role: ['main', 'sub'].includes(key) ? 'admin'
      : ['preview', 'other', 'suspended'].includes(key) ? 'student' : key,
    adminTier: key === 'main' ? 'main' : 'sub', isActive: key !== 'suspended',
    portalTestOwner: key === 'preview' ? ids.main : null,
    institution: key === 'student' ? inst : null, assignedInstitutions: key === 'sub' ? [inst] : [],
  })));
  async function call(who, path, method = 'GET', body, extra = {}) {
    const headers = { 'Content-Type': 'application/json', ...extra };
    if (who) headers.Authorization = 'Bearer ' + jwt.sign({ id: String(ids[who]) }, process.env.JWT_SECRET);
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/notifications' + path, {
      method, headers, body: body && JSON.stringify(body), signal: AbortSignal.timeout(15000),
    });
    return { status: response.status, ...await response.json() };
  }
  const send = (audience, extra) => call('main', '/announce', 'POST',
    { audience, title: 'News', body: 'Read this update', clientId: randomUUID(), ...extra });
  await t.test('release addresses actual staff only and remains unread until opened', async () => {
    assert.equal((await call(null, '/summary')).status, 401);
    assert.equal((await call('suspended', '/summary')).status, 403);
    assert.equal((await call('main', '/summary', 'GET', null, { 'X-Navta-Portal-Test': 'student' })).status, 403);
    const result = await call('sub', '/summary', 'GET', null, { 'X-Navta-Institution': String(id()) });
    assert.equal(result.unreadCount, 2);
    assert.equal(result.latestUnread.kind, 'release');
    assert.equal((await call('sub', '?unread=true')).items.length, 2);
    assert.equal((await call('main', '')).unreadCount, 2);
    assert.equal((await call('student', '')).unreadCount, 0);
    const sent = await call('main', '/sent');
    assert.equal(sent.items.length, 2);
    assert.ok(sent.items.every(item => item.readCount === 0 && item.recipientCount === 2));
    assert.equal((await call('sub', '/sent')).status, 403);
  });
  await t.test('only Main Admin may resolve accounts, send broadcasts and see receipts', async () => {
    for (const who of ['sub', 'parent', 'teacher', 'student', 'external_teacher']) {
      assert.equal((await call(who, '/people')).status, 403);
      assert.equal((await call(who, '/announce', 'POST', { audience: 'all' })).status, 403);
      assert.equal((await call(who, '/' + id() + '/receipts')).status, 403);
    }
    const result = await call('main', '/people?search=%40bell.test');
    assert.equal(result.people.length, 7);
    assert.ok(result.people.every(user => !user.sessionVersion && !user.password && !user.googleId));
    assert.equal((await call('main', '/people?search=.*')).people.length, 0);
    for (const audience of ['selected', '', null, 'everyone', '__proto__']) assert.equal((await send(audience)).status, 400);
    assert.equal((await send('selected', { userIds: [ids.parent, ids.preview] })).status, 400);
    assert.equal((await send('all', { userIds: [ids.parent] })).status, 400);
    assert.equal((await send('all', { title: ' ' })).status, 400);
    assert.equal((await send('all', { body: 'x'.repeat(3001) })).status, 400);
    assert.equal((await call('main', '/sent')).items.length, 2);
  });
  await t.test('retries send once, recipients open independently and first-read times are immutable', async () => {
    const options = { clientId: randomUUID(), userIds: [ids.student, ids.parent, ids.student] };
    const [one, retry] = await Promise.all([send('selected', options), send('selected', options)]);
    assert.equal(one.status, 201, JSON.stringify(one));
    assert.equal(one.recipientCount, 2);
    assert.equal(retry._id, one._id);
    assert.equal((await send('selected', { ...options, body: 'different' })).status, 409);
    const path = '/' + one._id;
    assert.equal((await call('other', path + '/read', 'PATCH')).status, 404);
    assert.equal((await call('parent', '/summary')).unreadCount, 1);
    assert.equal((await call('student', '')).items[0].readAt, null);
    const first = await call('student', path + '/read', 'PATCH');
    assert.ok(first.readAt);
    assert.equal(first.unreadCount, 0);
    assert.equal((await call('student', path + '/read', 'PATCH')).readAt, first.readAt);
    const snapshot = await call('main', path + '/receipts');
    assert.equal(snapshot.readCount, 1);
    assert.equal(snapshot.people.find(p => p.name === 'student').readAt, first.readAt);
    assert.equal(snapshot.people.find(p => p.name === 'parent').readAt, null);
    assert.equal((await call('parent', '/read-all', 'PATCH')).unreadCount, 0);
    assert.equal((await call('main', path + '/receipts')).readCount, 2);
    assert.equal((await call('student', '?unread=true')).items.length, 0);
  });
  await t.test('each role, including guardians and external faculty, receives only its group and account-wide updates', async () => {
    for (const role of ['teacher', 'external_teacher', 'parent', 'student', 'subadmins', 'admins', 'all']) {
      const item = await send(role);
      assert.equal(item.recipientCount, ({ admins: 2, student: 2, all: 7 })[role] || 1);
      const who = { subadmins: 'sub', admins: 'main', all: 'other' }[role] || role;
      assert.equal((await call(who, '/summary')).latestUnread._id, item._id);
    }
    assert.equal((await call('sub', '/read-all', 'PATCH')).unreadCount, 0);
    assert.equal((await call('main', '/summary')).unreadCount, 4);
  });
  await t.test('private activity is excluded from sent reports and institution changes remove access', async () => {
    const event = await publishNotification({ kind: 'chat', title: 'Private conversation', key: 'chat:123',
      institution: inst, recipientIds: [ids.student, ids.other], path: '/institution?tool=chat' });
    assert.equal(event.recipientCount, 1);
    assert.equal((await call('main', '/' + event._id + '/receipts')).status, 404);
    assert.ok(!(await call('main', '/sent')).items.some(item => item.kind === 'chat'));
    const path = '/' + event._id + '/read';
    assert.equal((await call('student', path, 'PATCH')).status, 200);
    await User.collection.updateOne({ _id: ids.student }, { $set: { institution: null } });
    assert.equal((await call('student', path, 'PATCH')).status, 404);
    assert.ok(!(await call('student', '')).items.some(item => item.kind === 'chat'));
  });
});
