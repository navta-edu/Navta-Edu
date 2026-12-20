const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const access = require('../services/institutionAccess');
const User = require('../models/User');
const Institution = require('../models/Institution');
const { Receipt } = require('../models/Notification');

const uri = process.env.TEST_MONGODB_URI;
test('published events reach only eligible recipients via real HTTP routes', {
  skip: !uri && 'Set TEST_MONGODB_URI to a disposable loopback replica set.'
}, async t => {
  const target = new URL(uri);
  assert.equal(target.protocol, 'mongodb:');
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname));
  assert.equal(target.username + target.password, '');
  const dbName = 'navta_team_test_notification_events_' + process.pid;
  const oldSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'local-notification-event-fixtures-only';
  let server;
  try {
    await mongoose.connect(uri, { dbName });
    assert.equal(mongoose.connection.name, dbName);
    const app = express();
    app.use(express.json());
    app.use('/api/notifications', require('../routes/notificationRoutes'));
    app.use('/api/team-chat', require('../routes/teamChatRoutes'));
    app.use('/api/institutions', require('../routes/institutionRoutes'));
    app.use('/api/teacher', require('../routes/teacherRoutes'));
    const member = (name, role, fields = {}) => access.system(() => User.create({
      name, role, memberId: name, email: name + '@events.test', googleId: 'test-' + name,
      isProfileComplete: true, ...fields
    }));
    const main = await member('main', 'admin', { adminTier: 'main' });
    const sender = await member('sender', 'admin');
    const peer = await member('peer', 'admin');
    const school = await Institution.create({
      name: 'Example', code: 'EXAMPLE', createdBy: main._id,
      featurePolicy: {
        student: ['chat', 'practice', 'announcements', 'assigned-tests'],
        faculty: ['chat', 'announce-create', 'test-create', 'question-create']
      }
    });
    const other = await Institution.create({ name: 'Other', code: 'OTHER', createdBy: main._id });
    const faculty = await member('faculty', 'teacher', { institution: school.id });
    const colleague = await member('colleague', 'external_teacher', { institution: school.id });
    const student = (name, fields) => member(name, 'student', {
      institution: school.id, classLevel: 'Class 11', section: 'A', ...fields
    });
    const alice = await student('alice');
    const otherSection = await student('section', { section: 'B' });
    const otherClass = await student('class', { classLevel: 'Class 12' });
    const disabled = await student('disabled', { featureAccess: [] });
    const outside = await student('outside', { institution: other.id });
    const independent = await student('independent', { institution: null });
    const preview = await student('preview', { portalTestOwner: main.id });
    const inactive = await student('inactive', { isActive: false });

    await new Promise(resolve => { server = app.listen(0, '127.0.0.1', resolve); });
    const base = 'http://127.0.0.1:' + server.address().port + '/api/';
    async function request(user, path, body, expected = body ? 201 : 200) {
      const response = await fetch(base + path, {
        method: body ? 'POST' : 'GET', body: JSON.stringify(body),
        headers: { 'Content-Type': 'application/json',
          Authorization: 'Bearer ' + jwt.sign({ id: user.id, v: 0 }, process.env.JWT_SECRET) },
        signal: AbortSignal.timeout(15000)
      });
      const result = await response.json();
      assert.equal(response.status, expected, path + ' ' + JSON.stringify(result));
      return result;
    }
    const inbox = async person => (await request(person, 'notifications')).items.filter(item => item.kind !== 'release');
    const kinds = async person => (await inbox(person)).map(item => item.kind).sort();

    await t.test('team direct sends are private and retries produce one delivery', async () => {
      const { conversation } = await request(sender, 'team-chat', { kind: 'direct', recipientId: peer.id });
      const path = 'team-chat/' + conversation._id + '/messages';
      const message = { clientId: 'send-0001', body: 'Sensitive text for peer only' };
      await request(sender, path, message);
      await request(sender, path, message, 200);
      const items = await inbox(peer);
      assert.deepEqual(items.map(n => n.kind), ['message']);
      assert.equal(items[0].path, '/admin/team-chat');
      assert.doesNotMatch(JSON.stringify(items), /Sensitive text/);
      assert.deepEqual(await inbox(sender), []);
      assert.deepEqual(await inbox(main), []);
      await request(main, 'notifications/' + items[0]._id + '/receipts', undefined, 404);
    });

    const audience = { classLevel: 'Class 11', section: 'A' };
    await t.test('direct and class chats respect participant, faculty, class and feature access', async () => {
      for (const input of [{ kind: 'direct', recipientId: alice.id }, { kind: 'class', title: 'Physics', ...audience }]) {
        const { conversation } = await request(faculty, 'institutions/chat', input);
        await request(faculty, 'institutions/chat/' + conversation._id + '/messages', {
          clientId: 'send-' + input.kind, body: 'Private chat text'
        });
      }
      assert.deepEqual(await kinds(alice), ['chat', 'message']);
      assert.doesNotMatch(JSON.stringify(await inbox(alice)), /Private chat text/);
      assert.deepEqual(await kinds(colleague), ['chat']);
      assert.deepEqual(await kinds(faculty), []);
    });

    await t.test('published class announcements and assigned tests respect the exact audience', async () => {
      await request(faculty, 'institutions/announcements', { ...audience, title: 'Reminder', message: 'Study tonight' });
      const question = await require('../models/NavtaQuestion').create({
        subject: 'Physics', exam: 'Boards', classLevel: audience.classLevel, chapter: 'Units and Measurements',
        difficulty: 'Easy', questionType: 'mcq', question: '2 + 2 = ?', options: ['3','4','5','6'],
        correctAnswer: 1, isActive: true, workflowStatus: 'published'
      });
      await request(faculty, 'institutions/tests', {
        ...audience, questionIds: [question.id], title: 'Physics', duration: 20,
        opensAt: new Date(), closesAt: new Date(Date.now() + 3600000)
      });
      assert.deepEqual(await kinds(alice), ['announcement', 'chat', 'message', 'test']);
      const [notice] = await inbox(alice);
      assert.equal(notice.path, '/institution?tool=tests');
      assert.match(notice.summary, /20 minutes/);
      assert.doesNotMatch(JSON.stringify(notice), /correctAnswer|2 \+ 2/);
      assert.deepEqual(await kinds(colleague), ['announcement', 'chat']);
      for (const person of [faculty, independent, disabled, outside, otherSection, otherClass]) {
        assert.deepEqual(await inbox(person), [], person.name);
      }
    });

    await t.test('private and shared quizzes respect tenant, active practice and chapter class', async () => {
      const subject = await require('../models/Subject').create({ name: 'Physics', code: 'PHY' });
      const chapter = await require('../models/Chapter').create({
        subject: subject.id, classLevel: audience.classLevel, title: 'Units', examination: 'Boards'
      });
      const quiz = { subjectId: subject.id, chapterId: chapter.id, duration: 15,
        questions: [{ text: '2 + 2', options: ['3', '4'], correctOption: 1 }] };
      await request(faculty, 'teacher/tests', { ...quiz, title: 'Private quiz' });
      assert.deepEqual(await kinds(otherSection), ['test']);
      for (const person of [outside, independent, disabled, otherClass]) assert.deepEqual(await inbox(person), []);
      await request(main, 'teacher/tests', { ...quiz, title: 'Shared quiz' });
      for (const person of [outside, independent]) {
        assert.deepEqual(await kinds(person), ['test']);
        assert.match((await inbox(person))[0].title, /Shared quiz/);
      }
      assert.deepEqual(await kinds(otherSection), ['test', 'test']);
      for (const person of [disabled, otherClass]) assert.deepEqual(await inbox(person), []);
      assert.equal(await Receipt.countDocuments({ recipient: { $in: [preview.id, inactive.id] } }), 0);
    });
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    if (mongoose.connection.name === dbName) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
    if (oldSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = oldSecret;
  }
});
