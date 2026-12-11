const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const User = require('../models/User');
const Conversation = require('../models/TeamConversation');
const Message = require('../models/TeamMessage');
const access = require('../services/institutionAccess');
const router = require('../routes/teamChatRoutes');

const uri = process.env.TEST_MONGODB_URI;
const dbName = 'navta_team_test_team_chat';
const ids = {
  main: '100000000000000000000101', a: '100000000000000000000102', b: '100000000000000000000103',
  c: '100000000000000000000104', suspended: '100000000000000000000105',
  student: '100000000000000000000106', teacher: '100000000000000000000107'
};

function assertDisposable() {
  const target = new URL(uri);
  assert.equal(target.protocol, 'mongodb:', 'Use a disposable local MongoDB replica set.');
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname), 'Team chat tests never connect to remote databases.');
  assert.equal(target.username, '');
  assert.equal(target.password, '');
  assert.equal(dbName, 'navta_team_test_team_chat');
}

test('team chat real MongoDB authentication, membership, retries and concurrent group changes', {
  skip: !uri && 'Set TEST_MONGODB_URI to a disposable loopback MongoDB replica set.'
}, async t => {
  assertDisposable();
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'local-team-chat-regression-fixtures-only-2026';
  let server;
  try {
    await mongoose.connect(uri, { dbName });
    assert.equal(mongoose.connection.name, dbName);
    await mongoose.connection.dropDatabase();
    await access.system(() => User.create(Object.entries(ids).map(([name, _id]) => ({
      _id, name: 'QA ' + name, email: `${name}@team-chat-fixture.test`, password: 'Local-test-password-123!',
      role: ['student', 'teacher'].includes(name) ? name : 'admin',
      adminTier: name === 'main' ? 'main' : 'sub', isActive: name !== 'suspended', isProfileComplete: true
    }))));
    await Promise.all([User.syncIndexes(), Conversation.syncIndexes(), Message.syncIndexes()]);
    const app = express();
    app.use(express.json({ limit: '32kb' }));
    app.use('/api/team-chat', router);
    server = http.createServer(app);
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const origin = `http://127.0.0.1:${server.address().port}/api/team-chat`;
    const request = async (path = '', { as = 'a', method = 'GET', body, headers = {} } = {}) => {
      const auth = as ? { Authorization: 'Bearer ' + jwt.sign({ id: ids[as], v: 0 }, process.env.JWT_SECRET) } : {};
      const response = await fetch(origin + path, {
        method, headers: { ...auth, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
        body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(15000)
      });
      return { status: response.status, data: await response.json() };
    };

    await t.test('real JWT guard rejects anonymous, student, teacher and suspended accounts', async () => {
      for (const [as, status] of [[null, 401], ['student', 403], ['teacher', 403], ['suspended', 403]]) {
        assert.equal((await request('/people', { as })).status, status);
      }
      const list = await request('/people');
      assert.equal(list.status, 200, JSON.stringify(list.data));
      assert.deepEqual(new Set(list.data.people.map(person => person._id)), new Set([ids.main, ids.b, ids.c]));
      assert.ok(list.data.people.every(person => person.email === undefined && person.password === undefined));
      // The platform staff workspace does not inherit an institution selector.
      assert.equal((await request('/people', { headers: { 'X-Navta-Institution': '100000000000000000000999' } })).status, 200);
    });

    let direct;
    await t.test('simultaneous direct opens deduplicate one pair and Main Admin cannot inspect it', async () => {
      const opens = await Promise.all([request('', { method: 'POST', body: { kind: 'direct', recipientId: ids.b } }),
        request('', { method: 'POST', body: { kind: 'direct', recipientId: ids.b } })]);
      assert.ok(opens.every(result => result.status === 201), JSON.stringify(opens));
      assert.equal(opens[0].data.conversation._id, opens[1].data.conversation._id);
      direct = opens[0].data.conversation;
      assert.equal(await Conversation.countDocuments({ kind: 'direct' }), 1);
      assert.equal((await request('/' + direct._id + '/messages', { as: 'main' })).status, 404);
      assert.equal((await request('/' + direct._id + '/messages', { as: 'c' })).status, 404);
      const mainList = await request('', { as: 'main' });
      assert.equal(mainList.status, 200);
      assert.equal(mainList.data.conversations.length, 0);
    });

    await t.test('Unicode messages, concurrent retries and different-body retry conflicts persist correctly', async () => {
      const body = { body: 'Issue fixed ✅ 😀 α + β ≤ 10 → check PYQs', clientId: 'integration-retry-0001' };
      const sends = await Promise.all([request('/' + direct._id + '/messages', { method: 'POST', body }),
        request('/' + direct._id + '/messages', { method: 'POST', body })]);
      assert.deepEqual(sends.map(result => result.status).sort(), [200, 201], JSON.stringify(sends));
      assert.equal(await Message.countDocuments({ conversation: direct._id, clientId: body.clientId }), 1);
      assert.ok(sends.every(result => result.data.message.sender._id === ids.a));
      assert.equal((await request('/' + direct._id + '/messages', { method: 'POST', body: { ...body, body: 'other' } })).status, 409);
      const read = await request('/' + direct._id + '/messages', { as: 'b' });
      assert.equal(read.status, 200);
      assert.equal(read.data.messages[0].body, body.body);
      assert.equal(read.data.messages[0].sender.name, 'QA a');
      assert.equal((await request('/' + direct._id + '/messages', { as: 'main', method: 'POST', body: { body: 'No access', clientId: 'unauthorized-0001' } })).status, 404);
    });

    await t.test('group eligibility, owner-only changes and stale versions work against real documents', async () => {
      for (const participant of [ids.student, ids.teacher, ids.suspended]) {
        assert.equal((await request('', { method: 'POST', body: { kind: 'group', title: 'No ineligible accounts', participantIds: [participant] } })).status, 400);
      }
      const created = await request('', { method: 'POST', body: { kind: 'group', title: 'QA release group', participantIds: [ids.b, ids.c] } });
      assert.equal(created.status, 201, JSON.stringify(created.data));
      const group = created.data.conversation;
      assert.equal((await request('/' + group._id, { as: 'b', method: 'PATCH', body: { title: 'Not creator' } })).status, 403);
      assert.equal((await request('/' + group._id, { as: 'main', method: 'PATCH', body: { title: 'Not a participant' } })).status, 404);
      const updated = await request('/' + group._id, { method: 'PATCH', body: { title: 'QA updated', participantIds: [ids.c], version: group.__v } });
      assert.equal(updated.status, 200, JSON.stringify(updated.data));
      assert.deepEqual(updated.data.conversation.participants.map(person => person._id), [ids.a, ids.c]);
      assert.equal((await request('/' + group._id + '/messages', { as: 'b' })).status, 404);
      assert.equal((await request('/' + group._id + '/messages', { as: 'b', method: 'POST', body: { body: 'Removed member', clientId: 'removed-0001' } })).status, 404);
      assert.equal((await request('/' + group._id, { method: 'PATCH', body: { title: 'Stale change', version: group.__v } })).status, 409);
    });

    await t.test('removing a member while their request is in flight prevents the message commit', async t => {
      const created = await request('', { method: 'POST', body: { kind: 'group', title: 'QA concurrent membership', participantIds: [ids.b, ids.c] } });
      assert.equal(created.status, 201);
      const group = created.data.conversation;
      let releaseSend, reachedRead;
      const released = new Promise(resolve => { releaseSend = resolve; });
      const readReached = new Promise(resolve => { reachedRead = resolve; });
      const findOne = Message.findOne;
      t.mock.method(Message, 'findOne', function (filter, ...args) {
        const query = findOne.call(this, filter, ...args);
        if (filter.clientId !== 'race-remove-0001') return query;
        return { lean: async () => { const found = await query.lean(); reachedRead(); await released; return found; } };
      });
      const sending = request('/' + group._id + '/messages', { as: 'b', method: 'POST', body: { body: 'Membership race', clientId: 'race-remove-0001' } });
      let timeout;
      try {
        await Promise.race([readReached, new Promise((_, reject) => { timeout = setTimeout(() => reject(Error('Message request did not reach the race barrier.')), 5000); })]);
        const removal = await request('/' + group._id, { method: 'PATCH', body: { participantIds: [ids.c], version: group.__v } });
        assert.equal(removal.status, 200, JSON.stringify(removal.data));
      } finally { clearTimeout(timeout); releaseSend(); }
      const result = await sending;
      assert.equal(result.status, 409, JSON.stringify(result.data));
      assert.equal(await Message.countDocuments({ conversation: group._id, clientId: 'race-remove-0001' }), 0);
    });

    await t.test('a failed conversation update rolls the inserted message back', async t => {
      const updateOne = Conversation.updateOne;
      t.mock.method(Conversation, 'updateOne', function (filter, update, options) {
        if (update.$set?.lastMessagePreview === 'Rollback fixture') throw Error('Synthetic failure after insertion');
        return updateOne.call(this, filter, update, options);
      });
      const result = await request('/' + direct._id + '/messages', { method: 'POST', body: { body: 'Rollback fixture', clientId: 'rollback-0001' } });
      assert.equal(result.status, 500);
      assert.equal(await Message.countDocuments({ conversation: direct._id, clientId: 'rollback-0001' }), 0);
      assert.doesNotMatch(result.data.message, /Synthetic|insertion/);
    });

    await t.test('cursor pagination stays inside the participant conversation', async () => {
      await Message.insertMany(Array.from({ length: 55 }, (_, index) => ({
        conversation: direct._id, sender: ids.a, body: 'Cursor fixture ' + index, clientId: 'cursor-' + String(index).padStart(4, '0')
      })));
      const latest = await request('/' + direct._id + '/messages');
      assert.equal(latest.status, 200);
      assert.equal(latest.data.messages.length, 50);
      assert.equal(latest.data.hasMore, true);
      const older = await request('/' + direct._id + '/messages?before=' + latest.data.messages[0]._id);
      assert.equal(older.status, 200);
      assert.ok(older.data.messages.length > 0);
      const latestIds = new Set(latest.data.messages.map(message => message._id));
      assert.ok(older.data.messages.every(message => !latestIds.has(message._id)));
      assert.equal((await request('/' + direct._id + '/messages?before=invalid')).status, 400);
    });

    await t.test('inactive direct recipients stop new sends while participant history remains readable', async () => {
      await access.system(() => User.updateOne({ _id: ids.b }, { $set: { isActive: false } }));
      assert.equal((await request('/' + direct._id + '/messages', { method: 'POST', body: { body: 'Cannot send', clientId: 'inactive-0001' } })).status, 403);
      assert.equal((await request('/' + direct._id + '/messages')).status, 200);
      assert.equal((await request('/' + direct._id + '/messages', { as: 'b' })).status, 403);
    });
  } finally {
    if (server) {
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    }
    if (mongoose.connection.readyState) {
      assertDisposable();
      assert.equal(mongoose.connection.name, dbName);
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    }
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});
