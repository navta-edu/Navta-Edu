const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const mongoose = require('mongoose');
const { deploymentSnapshot, deliverReleases } = require('../services/releaseNotifications');

test('deployed source changes are detected without Git, independent of test output, uploads or installation noise', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'navta-release-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const write = async (file, text) => {
    const destination = path.join(root, file);
    await fs.mkdir(path.dirname(destination), { recursive: true });
    await fs.writeFile(destination, text);
  };
  await write('frontend/src/pages/PDFPreflight.jsx', 'original\r\n');
  await write('services/pyqPaperBank.js', 'original');
  const original = await deploymentSnapshot(root);
  await write('frontend/src/pages/PDFPreflight.jsx', 'original\n');
  for (const file of ['tests/qa.js', 'config/regressionReport.json', 'frontend/package-lock.json',
    'frontend/dist/index.html', '.env', 'node_modules/external.js', 'uploads/photo.png']) await write(file, 'noise');
  assert.deepEqual(await deploymentSnapshot(root), original);
  await write('frontend/src/pages/PDFPreflight.jsx', 'sensitive text should never reach the inbox');
  const updated = await deploymentSnapshot(root);
  assert.notEqual(updated._id, original._id);
  assert.notEqual(updated.features['PDF Check & Split'], original.features['PDF Check & Split']);
  assert.doesNotMatch(JSON.stringify(updated), /sensitive|Preflight\.jsx/);
  await fs.unlink(path.join(root, 'services/pyqPaperBank.js'));
  assert.notEqual((await deploymentSnapshot(root))._id, updated._id);
});

const uri = process.env.TEST_MONGODB_URI;
test('admin release receipts survive restarts, concurrent workers, failed delivery and rollbacks', {
  skip: !uri && 'Use a disposable local replica set.'
}, async t => {
  const target = new URL(uri);
  assert.equal(target.protocol, 'mongodb:');
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname));
  assert.equal(target.username + target.password, '');
  const dbName = 'navta_test_release_bell';
  await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 5000 });
  assert.equal(mongoose.connection.name, dbName);
  t.after(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
  await mongoose.connection.dropDatabase();
  const { Notification, Receipt } = require('../models/Notification');
  const User = require('../models/User');
  const { publishNotification } = require('../services/notifications');
  await Promise.all([User.init(), Notification.init(), Receipt.init()]);
  const accounts = ['main', 'sub', 'suspended', 'student'].map(name => ({
    _id: new mongoose.Types.ObjectId(), name, email: name + '@release.invalid',
    role: name === 'student' ? 'student' : 'admin', adminTier: name === 'main' ? 'main' : 'sub',
    portalTestOwner: null, isActive: name !== 'suspended'
  }));
  await User.collection.insertMany(accounts);
  const journal = mongoose.connection.db.collection('notificationReleases');
  const current = { _id: 'abc', features: { 'PDF Check & Split': '1', 'Chat and messages': '1' } };
  const run = (snapshot, publish = publishNotification) => deliverReleases({ journal, snapshot, publish });
  await assert.rejects(run(current, async notice => {
    if (notice.key === 'release:abc') throw new Error('Simulated interruption');
    return publishNotification(notice);
  }), /Simulated interruption/);
  assert.equal(await Notification.countDocuments(), 1);
  await Promise.all([run(current), run(current), run(current)]);
  assert.equal(await Notification.countDocuments(), 2);
  assert.equal(await Receipt.countDocuments(), 4);
  assert.deepEqual(new Set((await Receipt.distinct('recipient')).map(String)), new Set(accounts.slice(0, 2).map(a => String(a._id))));
  const prior = await Notification.findOne({ title: /19 Dec 2026/ });
  assert.match(prior.body, /216/);
  assert.equal(prior.trackable, true);
  const next = { _id: 'def', features: { 'PDF Check & Split': '2', 'Chat and messages': '1', 'Active users': '1' } };
  await Promise.all([run(next), run(next)]);
  await run(current);
  assert.equal(await Notification.countDocuments(), 3);
  const automatic = await Notification.findOne({ key: 'release:def' });
  assert.match(automatic.summary, /Updated PDF Check & Split/);
  assert.match(automatic.summary, /Added Active users/);
  assert.doesNotMatch(automatic.body, /Chat and messages/);
  assert.equal(await Receipt.countDocuments(), 6);
  assert.equal(await journal.countDocuments({ publishedAt: null }), 0);
});
