const { test } = require('node:test');
const assert = require('node:assert/strict');
const { heartbeatFields, leaveFields, summarizePresence, ONLINE_MS, ACTIVE_MS, MAX_RECENT_TABS } = require('../services/sitePresence');

test('presence accepts bounded page keys and takes identity/time from the server', () => {
  const now = Date.now(), user = { _id: '000000000000000000000001', sessionVersion: 4 };
  const fields = heartbeatFields({ tabId: 'tab_12345678', sequence: 2, visible: true, activityKey: 'notes', lastInteractionAt: now + 100000, user: 'other-user', role: 'admin', url: '/notes?answer=secret', typedText: 'not telemetry' }, user, now);
  assert.equal(fields.user, user._id);
  assert.equal(fields.sessionVersion, 4);
  assert.equal(fields.lastSeenAt.getTime(), now);
  assert.equal(fields.lastInteractionAt.getTime(), now);
  assert.equal(fields.sequence, 2);
  assert.deepEqual(Object.keys(fields).sort(), ['activityKey', 'connected', 'lastInteractionAt', 'lastSeenAt', 'sequence', 'sessionVersion', 'tabId', 'user', 'visible'].sort());
  for (const change of [{ activityKey: '/notes?token=secret' }, { visible: 'true' }, { tabId: 'x' }, { lastInteractionAt: NaN }, { sequence: 0 }, { sequence: -1 }, { sequence: 1.5 }, { sequence: '2' }, { sequence: Number.MAX_SAFE_INTEGER + 1 }]) {
    assert.throws(() => heartbeatFields({ tabId: 'tab_12345678', sequence: 1, visible: true, activityKey: 'notes', lastInteractionAt: now, ...change }, user, now), /Invalid activity/);
  }
});

test('leave updates validate a monotonic sequence without accepting client identity or screen data', () => {
  const now = Date.now(), user = { _id: 'self', sessionVersion: 3 };
  const fields = leaveFields({ tabId: 'tab_12345678', sequence: 4, user: 'someone-else', activityKey: 'notes', visible: true }, user, now);
  assert.deepEqual(fields, { user: 'self', sessionVersion: 3, tabId: 'tab_12345678', sequence: 4,
    connected: false, visible: false, lastSeenAt: new Date(now) });
  for (const sequence of [undefined, 0, -1, 1.5, '3', NaN]) assert.throws(() => leaveFields({ tabId: 'tab_12345678', sequence }, user, now), /Invalid activity/);
});

test('a background tab does not hide an active foreground tab', () => {
  const now = Date.now(), user = { _id: 'u1', name: 'Learner', role: 'student', sessionVersion: 0 };
  const people = summarizePresence([
    { user: 'u1', activityKey: 'notes', visible: true, connected: true, lastInteractionAt: new Date(now - 1000), lastSeenAt: new Date(now - 5000) },
    { user: 'u1', activityKey: 'pyqs', visible: false, connected: true, lastInteractionAt: new Date(now - 500), lastSeenAt: new Date(now) },
  ], [user], now);
  assert.equal(people.length, 1);
  assert.equal(people[0].status, 'active');
  assert.equal(people[0].activity, 'Study Notes');
  assert.equal(people[0].lastSeenAt.getTime(), now);
});

test('inactivity and stale or closed tabs are distinct from active study', () => {
  const now = Date.now(), user = { _id: 'u1', name: 'Learner', role: 'student', sessionVersion: 0 };
  const base = { user: 'u1', activityKey: 'practice', visible: true, connected: true, lastInteractionAt: new Date(now - ACTIVE_MS - 1), lastSeenAt: new Date(now) };
  assert.equal(summarizePresence([base], [user], now)[0].status, 'idle');
  assert.equal(summarizePresence([{ ...base, lastSeenAt: new Date(now - ONLINE_MS - 1) }], [user], now)[0].status, 'offline');
  assert.equal(summarizePresence([{ ...base, connected: false }], [user], now)[0].status, 'offline');
});

test('suspended, preview and revoked sessions do not appear in active users', () => {
  const now = Date.now(), session = { user: 'u1', sessionVersion: 2, activityKey: 'notes', visible: true, lastInteractionAt: new Date(now), lastSeenAt: new Date(now) };
  const user = { _id: 'u1', name: 'Learner', role: 'student', sessionVersion: 2 };
  for (const change of [{ isActive: false }, { portalTestOwner: 'owner' }, { sessionVersion: 3 }]) assert.deepEqual(summarizePresence([session], [{ ...user, ...change }], now), []);
});

test('presence API keeps site-wide status Main-Admin-only and user updates self-only', { skip: !process.env.TEST_MONGODB_URI }, async t => {
  const uri = process.env.TEST_MONGODB_URI;
  assert.match(uri, /^mongodb:\/\/(?:127\.0\.0\.1|localhost):\d+\/navta_team_test(?:\?|$)/, 'Use the explicitly named disposable local database.');
  const express = require('express'), mongoose = require('mongoose'), jwt = require('jsonwebtoken');
  const User = require('../models/User'), Presence = require('../models/UserPresence'), Capacity = require('../models/PresenceCapacity'), access = require('../services/institutionAccess');
  const originalSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'local-presence-regression-only';
  await mongoose.connect(uri, { dbName: 'navta_team_test_presence' });
  const app = express(); app.use(express.json()); app.use('/api/presence', require('../routes/presenceRoutes'));
  let server;
  try {
    assert.equal(mongoose.connection.name, 'navta_team_test_presence');
    await mongoose.connection.dropDatabase();
    await Promise.all([User.syncIndexes(), Presence.syncIndexes(), Capacity.syncIndexes()]);
    const [main, sub, student, parent] = await access.system(() => User.create([
      { name: 'Local Main', email: 'main@presence.test', password: 'testpass123', role: 'admin', adminTier: 'main' },
      { name: 'Local Team', email: 'team@presence.test', password: 'testpass123', role: 'admin', adminTier: 'sub' },
      { name: 'Local Student', email: 'student@presence.test', password: 'testpass123', role: 'student', classLevel: 'Class 12' },
      { name: 'Local Guardian', email: 'parent@presence.test', password: 'testpass123', role: 'parent' },
    ]));
    server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
    const request = async (path, person, body) => {
      const headers = { 'Content-Type': 'application/json' };
      if (person) headers.Authorization = 'Bearer ' + jwt.sign({ id: person.id, v: person.sessionVersion || 0 }, process.env.JWT_SECRET);
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/presence${path}`, { method: body === undefined ? 'GET' : 'POST', headers, body: body === undefined ? undefined : JSON.stringify(body) });
      return { status: response.status, data: await response.json() };
    };
    const beat = (key, overrides = {}) => ({ tabId: key, sequence: 1, visible: true, activityKey: 'notes', lastInteractionAt: Date.now(), ...overrides });
    await t.test('anonymous and non-main users cannot inspect site activity', async () => {
      assert.equal((await request('/active')).status, 401);
      for (const person of [student, sub, parent]) assert.equal((await request('/active', person)).status, 403);
      assert.equal((await request('/heartbeat', null, beat('anon_123456'))).status, 401);
    });
    await t.test('students, team admins and guardians can report only their own bounded activity', async () => {
      for (const person of [student, sub, parent]) assert.equal((await request('/heartbeat', person, beat('self_' + person.id, { user: main.id, typedText: 'secret', url: '?token=secret' }))).status, 200);
      const saved = await Presence.find({}).lean();
      assert.equal(saved.length, 3);
      assert.equal(saved.some(row => String(row.user) === main.id), false);
      assert.equal(saved.some(row => 'typedText' in row || 'url' in row), false);
      assert.equal((await request('/heartbeat', student, beat('bad_12345678', { activityKey: '/private?token=secret' }))).status, 400);
    });
    await t.test('multi-tab aggregation, filtering and server-derived labels work through the API', async () => {
      assert.equal((await request('/heartbeat', student, beat('background_123', { visible: false, activityKey: 'pyqs' }))).status, 200);
      const result = await request('/active?role=student&search=Local%20Student', main);
      assert.equal(result.status, 200); assert.equal(result.data.people.length, 1);
      assert.equal(result.data.people[0].status, 'active'); assert.equal(result.data.people[0].activity, 'Study Notes');
      assert.equal(result.data.people[0].classLevel, 'Class 12');
      assert.equal(result.data.summary.active, 3);
      assert.equal((await request('/active?status=invalid', main)).status, 400);
    });
    await t.test('leave affects only the signed-in user, and closed tabs stop counting online', async () => {
      const mainBeat = beat('main_tab_12345', { activityKey: 'active-users' });
      await request('/heartbeat', main, mainBeat);
      await request('/leave', student, { tabId: mainBeat.tabId, sequence: 2, user: main.id });
      assert.equal((await Presence.findOne({ user: main.id, tabId: mainBeat.tabId }).lean()).connected, true);
      await request('/leave', student, { tabId: 'self_' + student.id, sequence: 2 });
      await request('/leave', student, { tabId: 'background_123', sequence: 2 });
      const result = await request('/active?role=student', main);
      assert.equal(result.data.people[0].status, 'offline');
    });
    await t.test('late heartbeats cannot resurrect a closed tab; a newer BFCache resume can', async () => {
      const key = 'sequence_lifecycle_123';
      await request('/heartbeat', student, beat(key));
      await request('/leave', student, { tabId: key, sequence: 3 });
      assert.equal((await request('/heartbeat', student, beat(key, { sequence: 2, activityKey: 'pyqs' }))).status, 200);
      let row = await Presence.findOne({ user: student.id, tabId: key }).lean();
      assert.equal(row.connected, false); assert.equal(row.sequence, 3); assert.equal(row.activityKey, 'notes');
      await request('/heartbeat', student, beat(key, { sequence: 4, activityKey: 'pyqs' }));
      row = await Presence.findOne({ user: student.id, tabId: key }).lean();
      assert.equal(row.connected, true); assert.equal(row.sequence, 4); assert.equal(row.activityKey, 'pyqs');
    });
    await t.test('leave before the first heartbeat leaves a tombstone and ignores older or duplicate updates', async () => {
      const key = 'leave_first_12345';
      assert.equal((await request('/leave', student, { tabId: key, sequence: 2 })).status, 200);
      assert.equal((await request('/heartbeat', student, beat(key))).status, 200);
      assert.equal((await request('/heartbeat', student, beat(key, { sequence: 2 }))).status, 200);
      const row = await Presence.findOne({ user: student.id, tabId: key }).lean();
      assert.equal(row.connected, false); assert.equal(row.visible, false); assert.equal(row.sequence, 2);
      assert.equal(await Presence.countDocuments({ user: student.id, tabId: key }), 1);
    });
    await t.test('concurrent new heartbeat and leave-first admissions cannot exceed the per-user tab cap', async () => {
      const capped = await access.system(() => User.create({ name: 'Capacity fixture', email: 'cap@presence.test', password: 'testpass123', role: 'student' }));
      const now = new Date();
      await Presence.insertMany(Array.from({ length: MAX_RECENT_TABS - 1 }, (_, index) => ({
        user: capped._id, tabId: 'capacity_' + String(index).padStart(8, '0'), sequence: 1, sessionVersion: 0,
        activityKey: 'notes', visible: false, connected: false, lastInteractionAt: now, lastSeenAt: now
      })));
      const results = await Promise.all([
        request('/heartbeat', capped, beat('capacity_new_1001')),
        request('/leave', capped, { tabId: 'capacity_new_1002', sequence: 2 }),
        request('/heartbeat', capped, beat('capacity_new_1003')),
        request('/leave', capped, { tabId: 'capacity_new_1004', sequence: 2 })
      ]);
      assert.equal(results.filter(result => result.status === 200).length, 1, JSON.stringify(results));
      assert.equal(results.filter(result => result.status === 429).length, 3, JSON.stringify(results));
      assert.equal(await Presence.countDocuments({ user: capped._id }), MAX_RECENT_TABS);
      assert.equal((await request('/heartbeat', capped, beat('capacity_00000000', { sequence: 2 }))).status, 200, 'existing tabs can still update at capacity');
    });
    await t.test('suspension and session revocation remove stale online claims', async () => {
      await access.system(() => User.updateOne({ _id: sub.id }, { $inc: { sessionVersion: 1 } }));
      await access.system(() => User.updateOne({ _id: parent.id }, { $set: { isActive: false } }));
      const result = await request('/active', main);
      assert.equal(result.data.people.some(row => row._id === sub.id || row._id === parent.id), false);
      assert.equal((await request('/heartbeat', sub, beat('revoked_12345'))).status, 401);
    });
  } finally {
    if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
    assert.equal(mongoose.connection.name, 'navta_team_test_presence');
    await mongoose.connection.dropDatabase(); await mongoose.disconnect();
    if (originalSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = originalSecret;
  }
});
