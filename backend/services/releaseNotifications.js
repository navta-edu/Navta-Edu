const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const mongoose = require('mongoose');

// Publish this once when the bell is introduced. Its date is the date of the
// fix, not the date the recipients first see the announcement.
const previousRelease = {
  key: 'release:2026-12-19:b718659',
  title: '19 Dec 2026 · Question Studio saves to the selected institution',
  summary: 'Question Studio and PDF Question Cropper now save to the institution you select. You can also prepare PDFs, use the updated NCERT syllabus and prevent duplicate questions.',
  body: [
    'Before saving a question, check Institution scope. On 19 December we fixed an issue that could put a draft in the shared library even when you had selected an institution.',
    'The 14 December update also added these tools:',
    '• PDF Check & Split checks sample pages on your device. Download the parts or send one straight to Question Studio. The check uses no AI quota.',
    '• The NCERT catalogue now includes 216 Maths, Science and Social Science chapters for Classes 6–10.',
    '• Exact copies are skipped when saving or importing questions. Use Duplicate Questions to review older copies before archiving them.',
  ].join('\n\n')
};

// Replace this note for a release with a custom explanation. If it hasn't
// changed, subsequent deployments summarize only the features that changed.
const releaseNote = {
  title: 'Your notification bell is live',
  summary: 'Check the bell beside the theme switch for updates and announcements. Admins and subadmins receive a summary whenever NAVTA changes.',
  body: [
    'Open a notification to mark it as read, or use Mark as read from your inbox. The number on the bell shows what you still have to read.',
    'Subadmins get a reminder when they visit with unread notifications. Dismissing the reminder keeps those notifications unread.',
    'The Main Admin can choose who gets an announcement and see who has read it, including the time it was opened or marked as read.'
  ].join('\n\n')
};

// Use a fixed vocabulary. No commit messages, source text, filenames, build
// logs or environment values are put in the inbox.
const areas = [
  [/notification/i, 'Notifications and announcements'],
  [/chat|message|conversation|emoji/i, 'Chat and messages'],
  [/presence|activeusers|siteactivities/i, 'Active users'],
  [/pyq/i, 'PYQ and sample papers'],
  [/revision|flashcard|flowchart/i, 'Flashcards and flowcharts'],
  [/tocho|booknotes/i, 'Book imports'],
  [/preflight|pdfscan|preparedpdf/i, 'PDF Check & Split'],
  [/crop|diagram|image|visual/i, 'Question images and cropping'],
  [/duplicate|deduplication/i, 'Duplicate question checks'],
  [/aiimport|aiquestion|aitransport|importquality|ocr|cleaner|watermark|separator/i, 'AI scans and question imports'],
  [/paper|draft/i, 'Paper Builder'],
  [/adminnavtatest|question|mathtext/i, 'Question Studio and question bank'],
  [/syllabus|chapter|curriculum|schoolsubject|preparationscope|classlevel|subjectcatalog/i, 'Syllabus and chapter selection'],
  [/test|quiz|scoring|assessment|attempt|answer/i, 'Tests and scoring'],
  [/result|review|analytic|reward|streak/i, 'Results and progress'],
  [/note|resource/i, 'Notes and learning resources'],
  [/guardian|parent/i, 'Parent portal'],
  [/auth|account|password|signup|login|security/i, 'Sign-in and account access'],
  [/institution|member|faculty/i, 'Institutions and members'],
  [/teacher|educator/i, 'Teacher workspace'],
  [/student/i, 'Student workspace'],
  [/admin|quality/i, 'Admin workspace'],
  [/navbar|sidebar|navigation|theme/i, 'Navigation and appearance'],
];
const hash = input => createHash('sha256').update(input).digest('hex');
const sourceHash = (file, bytes) => hash(/\.(?:png|webp|jpe?g|ico|woff2?)$/i.test(file)
  ? bytes : bytes.toString('utf8').replace(/\r\n/g, '\n'));
const folders = new Set(['config', 'controllers', 'middleware', 'models', 'routes', 'services',
  'data', 'ai-gateway', 'frontend', 'frontend/src', 'frontend/public']);

// Hostinger can strip .git and regenerate lockfiles. Read the running app
// once per process and ignore timestamps, test output, uploads and QA reports.
async function deploymentSnapshot(root) {
  const groups = new Map();
  async function scan(dir) {
    const entries = await fs.readdir(path.join(root, dir), { withFileTypes: true });
    for (const entry of entries) {
      const file = dir ? dir + '/' + entry.name : entry.name;
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
      if (entry.isDirectory()) {
        if (folders.has(file) || (dir && dir !== 'frontend')) await scan(file);
        continue;
      }
      if (!entry.isFile() || !/\.(?:[cm]?[jt]sx?|html|css|json|svg|png|webp|jpe?g|ico|woff2?)$/i.test(file)) continue;
      if (/^(?:package-lock\.json|regressionReport\.json|testCleaner\.js|eslint\.config\.js)$/.test(entry.name)) continue;
      const area = areas.find(([match]) => match.test(file))?.[1] || (file.startsWith('frontend/') ? 'Website layout and tools' : 'NAVTA services');
      if (!groups.has(area)) groups.set(area, []);
      const contents = await fs.readFile(path.join(root, file));
      groups.get(area).push(file + ':' + sourceHash(file, contents));
    }
    // If a build ships only the compiled frontend, its index references
    // the content-hashed asset graph. Never hash both source and build noise.
    if (dir === 'frontend' && !entries.some(entry => entry.name === 'src' && entry.isDirectory())) {
      const file = await fs.readFile(path.join(root, 'frontend/dist/index.html'));
      const area = 'Website layout and tools';
      groups.set(area, [...(groups.get(area) || []), 'dist:' + sourceHash('index.html', file)]);
    }
  }
  await scan('');
  const features = Object.fromEntries([...groups.keys()].sort().map(area => [area, hash(JSON.stringify(groups.get(area).sort()))]));
  return { _id: hash(JSON.stringify(features)), features };
}

function automaticNote(current, previous) {
  const changed = [...new Set([...Object.keys(current), ...Object.keys(previous)])]
    .filter(key => current[key] !== previous[key]);
  const details = changed.map(area => (!previous[area] ? 'Added ' : !current[area] ? 'Removed ' : 'Updated ') + area);
  const remaining = changed.length - 3;
  return {
    title: changed.length === 1 ? 'NAVTA update · ' + changed[0] : 'NAVTA update · ' + changed.length + ' areas changed',
    summary: details.slice(0, 3).join('. ') + (remaining > 0 ? ' and ' + remaining + ' more' : '') + '.',
    body: 'This release includes the following changes.\n\n' + details.map(name => '• ' + name).join('\n')
      + '\n\nIf you have NAVTA open in another tab, save your work and refresh that tab to load the changes.'
  };
}

// Keep a history, not just the latest version. An old worker restarting during
// a rollout or rollback must not announce its version again. Incomplete sends
// remain pending for the next attempt, even if a different build starts.
async function deliverReleases({ journal, snapshot, publish, note = releaseNote }) {
  if (!await journal.findOne({ _id: snapshot._id })) {
    const previous = await journal.findOne({}, { sort: { observedAt: -1 } });
    const noteDigest = hash(JSON.stringify(note));
    const custom = !previous || !await journal.findOne({ noteDigest });
    await journal.updateOne({ _id: snapshot._id }, { $setOnInsert: {
      ...snapshot, observedAt: new Date(), noteDigest, initial: !previous, publishedAt: null,
      notice: custom ? note : automaticNote(snapshot.features, previous.features)
    } }, { upsert: true });
  }
  // The notification service claims each key atomically. Workers may race,
  // or crash after delivery, without sending the same release twice.
  for await (const row of journal.find({ publishedAt: null }).sort({ observedAt: 1 })) {
    const notices = [{ ...row.notice, key: 'release:' + row._id }];
    if (row.initial) notices.unshift(previousRelease);
    for (const item of notices) {
      const result = await publish({ ...item, kind: 'release', audience: 'admins' });
      if (!(result?.recipientCount > 0)) throw new Error('Release notification delivery is pending.');
    }
    await journal.updateOne({ _id: row._id, publishedAt: null }, { $set: { publishedAt: new Date() } });
  }
}

let ready;
function ensureReleaseNotifications() {
  if (!ready) ready = (async () => {
    const snapshot = await deploymentSnapshot(path.resolve(__dirname, '..'));
    await deliverReleases({
      snapshot, journal: mongoose.connection.db.collection('notificationReleases'),
      publish: require('./notifications').publishNotification
    });
  })().catch(error => { ready = null; throw error; });
  return ready;
}

module.exports = { ensureReleaseNotifications, deploymentSnapshot, deliverReleases };
