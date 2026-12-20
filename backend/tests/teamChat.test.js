const test = require('node:test');
const assert = require('node:assert/strict');
const User = require('../models/User');
const Conversation = require('../models/TeamConversation');
const Message = require('../models/TeamMessage');
const access = require('../services/institutionAccess');
const router = require('../routes/teamChatRoutes');

const owner = '000000000000000000000101';
const peer = '000000000000000000000102';
const outsider = '000000000000000000000103';
const extra = '000000000000000000000104';
const threadId = '000000000000000000000201';
const messageId = '000000000000000000000301';
const actor = (id = owner) => ({ _id: id, id, role: 'admin', adminTier: id === owner ? 'main' : 'sub', isActive: true });
const person = id => ({ _id: id, name: id === owner ? 'Owner' : 'Colleague', role: 'admin', adminTier: id === owner ? 'main' : 'sub', isActive: true });
const group = () => ({ _id: threadId, kind: 'group', title: 'Review group', participants: [owner, peer], createdBy: owner, __v: 3 });
const direct = () => ({ ...group(), kind: 'direct', title: 'Direct conversation', pairKey: [owner, peer].sort().join(':') });

function chain(value) {
  const query = { then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); } };
  for (const name of ['select', 'sort', 'skip', 'limit', 'lean']) query[name] = () => query;
  return query;
}
function response() {
  return { statusCode: 200, body: undefined, headers: {},
    set(key, value) { this.headers[key] = value; return this; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}
function request({ user = actor(), body = {}, query = {}, params = { id: threadId }, ...rest } = {}) {
  return { user, body, query, params, ...rest };
}
function handler(path, method) {
  const route = router.stack.find(layer => layer.route?.path === path && layer.route.methods[method]);
  assert.ok(route, `${method} ${path} exists`);
  return route.route.stack.at(-1).handle;
}
async function run(path, method, req) {
  const res = response();
  let permitted = false;
  // Route-unit checks exercise the staff guard; integration checks below use
  // real HTTP requests and JWT protection through the first middleware.
  await router.stack[1].handle(req, res, () => { permitted = true; });
  if (permitted) await handler(path, method)(req, res);
  return res;
}
function identities(t) {
  return t.mock.method(User, 'find', filter => {
    assert.equal(access.current().system, true, 'platform names do not inherit the selected institution');
    assert.equal(filter.role, 'admin');
    assert.equal(filter.portalTestOwner, null);
    const ids = filter._id.$in || [peer];
    return chain(ids.map(person));
  });
}
function threadFor(t, value = group()) {
  return t.mock.method(Conversation, 'findOne', filter => {
    assert.equal(filter.participants, owner, 'even Main Admin reads require participant membership');
    return chain(value);
  });
}

test('team chat rejects anonymous, learner, educator, suspended and preview identities', async () => {
  const blocked = [null, { ...actor(), role: 'student' }, { ...actor(), role: 'teacher' },
    { ...actor(), role: 'external_teacher' }, { ...actor(), isActive: false }, { ...actor(), portalTestOwner: peer }];
  for (const user of blocked) {
    const res = await run('/', 'get', request({ user }));
    assert.equal(res.statusCode, user ? 403 : 401);
    assert.equal(res.headers['Cache-Control'], 'no-store');
  }
  assert.equal((await run('/', 'get', request({ portalTest: { role: 'student' } }))).statusCode, 403);
});

test('staff directory lists only active real admins, escapes search and bounds pagination', async t => {
  t.mock.method(User, 'find', filter => {
    assert.equal(access.current().system, true);
    assert.equal(filter.role, 'admin');
    assert.deepEqual(filter.isActive, { $ne: false });
    assert.equal(filter.portalTestOwner, null);
    assert.deepEqual(filter._id, { $ne: owner });
    assert.equal(filter.name.source, 'A\\+B');
    return chain(Array.from({ length: 51 }, (_, index) => ({ _id: String(index), name: 'Admin' })));
  });
  const res = await run('/people', 'get', request({ query: { search: 'A+B', page: '2' } }));
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.people.length, 50);
  assert.equal(res.body.hasMore, true);
  for (const query of [{ page: '-1' }, { page: '2x' }, { page: {} }, { search: {} }, { search: 'x'.repeat(121) }]) {
    assert.equal((await run('/people', 'get', request({ query }))).statusCode, 400);
  }
});

test('conversation list is participant-scoped even with selected foreign institution', async t => {
  identities(t);
  t.mock.method(Conversation, 'find', filter => {
    assert.deepEqual(filter, { participants: owner });
    return chain([group()]);
  });
  t.mock.method(Conversation, 'countDocuments', async filter => {
    assert.deepEqual(filter, { participants: owner }); return 1;
  });
  const res = await access.storage.run({ institution: outsider }, () => run('/', 'get', request()));
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.conversations[0].participants[1].name, 'Colleague');
  assert.equal(res.body.pages, 1);
});

test('a nonparticipant cannot read or send, including Main Admin and malformed IDs', async t => {
  threadFor(t, null);
  t.mock.method(Message, 'find', () => { throw Error('Unauthorized messages must not be read'); });
  t.mock.method(Message, 'create', () => { throw Error('Unauthorized messages must not be written'); });
  for (const method of ['get', 'post']) {
    assert.equal((await run('/:id/messages', method, request({ body: { body: 'hello', clientId: 'retry-0001' } }))).statusCode, 404);
    assert.equal((await run('/:id/messages', method, request({ params: { id: 'not-an-id' } }))).statusCode, 404);
  }
});

test('direct creation validates recipient role, refuses self and reuses the same pair', async t => {
  identities(t);
  t.mock.method(Conversation, 'findOne', filter => {
    assert.equal(filter.kind, 'direct');
    assert.equal(filter.participants, owner);
    assert.equal(filter.pairKey, [owner, peer].sort().join(':'));
    return chain(direct());
  });
  t.mock.method(Conversation, 'create', () => { throw Error('Existing direct conversations must be reused'); });
  let res = await run('/', 'post', request({ body: { kind: 'direct', recipientId: peer } }));
  assert.equal(res.statusCode, 201);
  assert.equal(res.body.conversation.participants[1].name, 'Colleague');
  assert.equal((await run('/', 'post', request({ body: { kind: 'direct', recipientId: owner } }))).statusCode, 400);
  assert.equal((await run('/', 'post', request({ body: { kind: 'direct', recipientId: { $ne: null } } }))).statusCode, 400);
});

test('group creation retains creator, deduplicates members and rejects unavailable staff', async t => {
  const lookup = identities(t);
  let saved;
  t.mock.method(Conversation, 'create', async input => { saved = input; return { ...input, _id: threadId, __v: 0 }; });
  const res = await run('/', 'post', request({ body: { kind: 'group', title: ' Review ✅ ', participantIds: [peer, peer] } }));
  assert.equal(res.statusCode, 201);
  assert.deepEqual(saved.participants, [owner, peer]);
  assert.equal(saved.title, 'Review ✅');
  assert.equal(saved.createdBy, owner);
  for (const body of [
    { kind: 'group', title: 'Review', participantIds: [] },
    { kind: 'group', title: '', participantIds: [peer] },
    { kind: 'group', title: 'x'.repeat(141), participantIds: [peer] },
    { kind: 'group', title: 'Review', participantIds: Array(31).fill(peer) }
  ]) assert.equal((await run('/', 'post', request({ body }))).statusCode, 400);
  lookup.mock.mockImplementation(() => chain([person(owner)]));
  assert.equal((await run('/', 'post', request({ body: { kind: 'group', title: 'Review', participantIds: [peer] } }))).statusCode, 400);
});

test('messages use conversation-scoped cursors, return 50 oldest-to-newest and preserve Unicode', async t => {
  threadFor(t);
  identities(t);
  const messages = Array.from({ length: 51 }, (_, index) => ({ _id: `m${51 - index}`, sender: peer, body: 'Fix ✅ → α ≤ β' }));
  t.mock.method(Message, 'find', filter => {
    assert.equal(filter.conversation, threadId);
    assert.deepEqual(filter._id, { $lt: messageId });
    return chain(messages);
  });
  let res = await run('/:id/messages', 'get', request({ query: { before: messageId } }));
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.messages.length, 50);
  assert.equal(res.body.messages[0]._id, 'm2');
  assert.equal(res.body.messages.at(-1)._id, 'm51');
  assert.equal(res.body.messages[0].body, 'Fix ✅ → α ≤ β');
  assert.equal(res.body.messages[0].sender.name, 'Colleague');
  assert.equal(res.body.hasMore, true);
  res = await run('/:id/messages', 'get', request({ query: { before: { $gt: '' } } }));
  assert.equal(res.statusCode, 400);
});

test('message retries are idempotent and cannot reuse an identifier for another body', async t => {
  threadFor(t);
  identities(t);
  t.mock.method(Message, 'findOne', key => {
    assert.deepEqual(key, { conversation: threadId, sender: owner, clientId: 'retry-0001' });
    return chain({ _id: messageId, ...key, body: 'Confirmed ✅' });
  });
  t.mock.method(Message, 'create', () => { throw Error('Duplicate retries must not create another message'); });
  let res = await run('/:id/messages', 'post', request({ body: { body: 'Confirmed ✅', clientId: 'retry-0001' } }));
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.message.sender._id, owner);
  res = await run('/:id/messages', 'post', request({ body: { body: 'Different text', clientId: 'retry-0001' } }));
  assert.equal(res.statusCode, 409);
});

test('new sends recheck atomic membership/version and expose a populated sender', async t => {
  const publish = t.mock.method(require('../services/notifications'), 'publishNotification', async () => {});
  threadFor(t);
  identities(t);
  t.mock.method(Message, 'findOne', () => chain(null));
  t.mock.method(Message.db, 'transaction', async work => work(null));
  let checked = false;
  t.mock.method(Conversation, 'updateOne', async filter => {
    if (filter.participants) {
      assert.deepEqual(filter, { _id: threadId, participants: owner, __v: 3 });
      checked = true;
    }
    return { matchedCount: 1 };
  });
  t.mock.method(Message, 'create', async ([input]) => {
    assert.equal(checked, true, 'membership is rechecked before the write');
    return [{ ...input, _id: messageId, createdAt: new Date() }];
  });
  const res = await run('/:id/messages', 'post', request({ body: { body: '<script>visible plain text</script> 🙂 ∑', clientId: 'send-0001' } }));
  assert.equal(res.statusCode, 201);
  assert.equal(res.body.message.sender.name, 'Owner');
  assert.equal(publish.mock.callCount(), 1);
  const notice = publish.mock.calls[0].arguments[0];
  assert.equal(notice.kind, 'chat');
  assert.deepEqual(notice.recipientIds, [peer]);
  assert.doesNotMatch(JSON.stringify(notice), /visible plain text/);
  assert.equal(res.body.message.body, '<script>visible plain text</script> 🙂 ∑');
});

test('direct sends reject an inactive recipient and stale group sends cannot write', async t => {
  const found = threadFor(t, direct());
  t.mock.method(Message, 'findOne', () => chain(null));
  t.mock.method(Message.db, 'transaction', async work => work(null));
  t.mock.method(User, 'find', () => chain([person(owner)]));
  t.mock.method(Message, 'create', () => { throw Error('Unavailable recipients and stale memberships must not receive writes'); });
  let res = await run('/:id/messages', 'post', request({ body: { body: 'hello', clientId: 'send-0002' } }));
  assert.equal(res.statusCode, 403);
  found.mock.mockImplementation(() => chain(group()));
  t.mock.method(Conversation, 'updateOne', async () => ({ matchedCount: 0 }));
  res = await run('/:id/messages', 'post', request({ body: { body: 'hello', clientId: 'send-0003' } }));
  assert.equal(res.statusCode, 409);
});

test('conversation previews preserve complete emoji code points within the stored limit', async t => {
  const publish = t.mock.method(require('../services/notifications'), 'publishNotification', async () => { throw Error('Storage unavailable'); });
  const logged = t.mock.method(console, 'error', () => {});
  threadFor(t);
  identities(t);
  t.mock.method(Message, 'findOne', () => chain(null));
  t.mock.method(Message.db, 'transaction', async work => work(null));
  let preview;
  t.mock.method(Conversation, 'updateOne', async (filter, update) => {
    if (update.$set) preview = update.$set.lastMessagePreview;
    return { matchedCount: 1 };
  });
  t.mock.method(Message, 'create', async ([input]) => [{ ...input, _id: messageId, createdAt: new Date() }]);
  const res = await run('/:id/messages', 'post', request({ body: { body: 'a' + '😀'.repeat(150), clientId: 'emoji-preview-0001' } }));
  assert.equal(res.statusCode, 201);
  assert.ok(preview.length <= 200);
  assert.equal(Array.from(preview).length, 100);
  assert.equal(preview, 'a' + '😀'.repeat(99));
  assert.equal(publish.mock.callCount(), 1);
  assert.equal(logged.mock.callCount(), 1, 'Failure to notify must not undo a sent message');
});

test('message validation rejects empty, oversized and malformed retry payloads before writes', async t => {
  threadFor(t);
  t.mock.method(Message, 'findOne', () => { throw Error('Invalid messages must not query or write messages'); });
  for (const body of [{ body: '', clientId: 'retry-0001' }, { body: 'x'.repeat(3001), clientId: 'retry-0001' },
    { body: 'hello', clientId: 'tiny' }, { body: 'hello', clientId: {} }, { body: { $ne: '' }, clientId: 'retry-0001' }]) {
    assert.equal((await run('/:id/messages', 'post', request({ body }))).statusCode, 400);
  }
});

test('only the group creator can edit membership and stale versions fail before writes', async t => {
  const found = threadFor(t, { ...group(), createdBy: peer });
  t.mock.method(Conversation, 'findOneAndUpdate', () => { throw Error('Unauthorized or stale updates must not write'); });
  let res = await run('/:id', 'patch', request({ body: { title: 'Not allowed' } }));
  assert.equal(res.statusCode, 403);
  found.mock.mockImplementation(() => chain(direct()));
  assert.equal((await run('/:id', 'patch', request({ body: { title: 'Cannot edit direct' } }))).statusCode, 403);
  found.mock.mockImplementation(() => chain(group()));
  assert.equal((await run('/:id', 'patch', request({ body: { title: 'Stale', version: 2 } }))).statusCode, 409);
});

test('group management replaces member list, retains creator and uses an atomic creator/version filter', async t => {
  threadFor(t);
  identities(t);
  t.mock.method(Conversation, 'findOneAndUpdate', (filter, update, options) => {
    assert.deepEqual(filter, { _id: threadId, kind: 'group', createdBy: owner, participants: owner, __v: 3 });
    assert.deepEqual(update.$set, { title: 'Release team', participants: [owner, extra] });
    assert.deepEqual(update.$inc, { __v: 1 });
    assert.equal(options.runValidators, true);
    return chain({ ...group(), ...update.$set, __v: 4 });
  });
  const res = await run('/:id', 'patch', request({ body: { title: 'Release team', participantIds: [extra], version: 3 } }));
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.conversation.participants.map(p => p._id), [owner, extra]);
  assert.equal(res.body.conversation.__v, 4);
});

test('conversation and message schemas keep bounds and do not inherit institution filters', async () => {
  await new Conversation({ kind: 'direct', title: 'Chat', participants: [owner, peer], createdBy: owner }).validate();
  await assert.rejects(new Conversation({ kind: 'direct', title: 'Chat', participants: [owner, peer, extra], createdBy: owner }).validate(), /participants/);
  await assert.rejects(new Conversation({ kind: 'group', title: 'Chat', participants: [owner, owner], createdBy: owner }).validate(), /participants/);
  await assert.rejects(new Conversation({ kind: 'group', title: 'Chat', participants: [peer, extra], createdBy: owner }).validate(), /participants/);
  await new Message({ conversation: threadId, sender: owner, body: '😀 π ±', clientId: 'schema-0001' }).validate();
  await assert.rejects(new Message({ conversation: threadId, sender: owner, body: 'x'.repeat(3001), clientId: 'schema-0002' }).validate(), /body/);
  assert.equal(Conversation.schema.path('institution'), undefined);
  assert.equal(Message.schema.path('institution'), undefined);
  assert.ok(Message.schema.indexes().some(([keys, options]) => keys.clientId === 1 && options.unique));
});
