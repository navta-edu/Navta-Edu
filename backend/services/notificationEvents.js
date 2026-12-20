const User = require('../models/User');
const Institution = require('../models/Institution');
const access = require('./institutionAccess');
const { effectiveFeatures } = require('./institutionFeatures');
const notifications = require('./notifications');
const { chatPath } = require('./chatNotifications');

const actor = req => String(req.user._id || req.user.id);
const title = value => value.trim().slice(0, 120).replace(/[\uD800-\uDBFF]$/, '');
const displayDate = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short'
});

// Run after the source write commits. A failed notification must never cause
// the client to repeat an already successful send or publication.
function event(build) {
  return async (req, ...args) => {
    if (req.portalTest || req.user.portalTestOwner || req.user.isActive === false) return;
    try {
      const notice = await build(req, ...args);
      if (notice?.recipientIds.length) await notifications.publishNotification(notice);
    } catch (error) {
      console.error('Notification delivery failed', build.name, error.name);
    }
  };
}

// Keep chat text out of the bell, including for messages subsequently
// redacted by moderators or conversations a recipient can no longer access.
function chatDetails(req, conversation, message, team) {
  const direct = conversation.kind === 'direct';
  const place = team ? 'Team Chat' : 'institute chat';
  const sender = req.user.name || 'A member';
  return {
    key: (team ? 'team-chat:' : 'institution-chat:') + message._id,
    kind: direct ? 'message' : 'chat',
    title: direct ? title('Message from ' + sender) : title('New message in ' + conversation.title),
    summary: direct ? 'Open ' + place + ' to read your message.' : sender + ' sent a message in ' + place + '.',
    conversation: conversation._id, path: chatPath(team, conversation._id)
  };
}

exports.teamChat = event(async function teamChat(req, conversation, message) {
  const peers = conversation.participants.map(String).filter(id => id !== actor(req));
  const people = await access.system(() => User.find({
    ...notifications.activeAccounts, role: 'admin', _id: { $in: peers }
  }).select('_id').lean());
  return { ...chatDetails(req, conversation, message, true), recipientIds: people.map(user => user._id) };
});

// Mirror the workspace and class-chat visibility rules. Faculty can access
// all classes, while a student's class and section must match the post.
function classAudience(post, withFaculty) {
  const students = { role: 'student' };
  if (post.classLevel) students.classLevel = post.classLevel;
  if (post.section) students.section = post.section;
  return withFaculty ? { $or: [students, { role: { $in: ['teacher', 'external_teacher'] } }] } : students;
}

async function institutionRecipients(req, source, audience, ...features) {
  if (!source.institution || String(req.institution?._id) !== String(source.institution)) return [];
  const people = await User.find({
    ...notifications.activeAccounts, ...audience, institution: source.institution,
    _id: { $ne: actor(req), ...audience._id }
  }).select('role institution featureAccess').lean();
  return people.filter(person => {
    const enabled = effectiveFeatures(person, req.institution);
    return features.some(feature => enabled?.includes(feature));
  }).map(person => person._id);
}

exports.institutionChat = event(async function institutionChat(req, conversation, message) {
  const audience = conversation.kind === 'class' ? classAudience(conversation, true) : {
    _id: { $in: conversation.participants }, role: { $in: ['teacher', 'external_teacher', 'student'] }
  };
  return {
    ...chatDetails(req, conversation, message, false), institution: conversation.institution,
    recipientIds: await institutionRecipients(req, conversation, audience, 'chat')
  };
});

exports.institutionAnnouncement = event(async function institutionAnnouncement(req, post) {
  return {
    key: 'institution-announcement:' + post._id, kind: 'announcement', title: title(post.title),
    summary: 'Read the new announcement from ' + req.institution.name + '.',
    path: '/institution?tool=announcements', institution: post.institution,
    recipientIds: await institutionRecipients(req, post, classAudience(post, true), 'announcements', 'announce-create')
  };
});

exports.assignedTest = event(async function assignedTest(req, assessment) {
  if (assessment.status !== 'published' || !assessment.classLevel) return;
  return {
    key: 'assigned-test:' + assessment._id, kind: 'test', title: title('New test: ' + assessment.title),
    summary: assessment.duration + ' minutes · ' + displayDate.format(assessment.opensAt) +
      ' to ' + displayDate.format(assessment.closesAt) + ' IST',
    path: '/institution?tool=tests', institution: assessment.institution,
    recipientIds: await institutionRecipients(req, assessment, classAudience(assessment, false), 'assigned-tests')
  };
});

exports.quiz = event(async function quiz(req, test) {
  if (!test.questions.length || test.questions.length > 200 || test.duration < 1 || test.duration > 300) return;
  if (!test.institution && (req.institution || req.user.role !== 'admin')) return;
  const subject = await require('../models/Subject').findOne({ _id: test.subject, isActive: { $ne: false } })
    .select('name classes').lean();
  if (!subject) return;
  const audience = { role: 'student' };
  if (test.chapter) {
    const chapter = await require('../models/Chapter').findOne({
      _id: test.chapter, subject: test.subject, institution: { $in: [null, test.institution] }
    }).select('classLevel').lean();
    if (!chapter?.classLevel) return;
    audience.classLevel = chapter.classLevel;
  } else if (subject.classes?.length) {
    const classes = await require('../models/CurriculumClass').find({
      _id: { $in: subject.classes }, isActive: { $ne: false }
    }).distinct('name');
    audience.classLevel = { $in: classes };
  }
  let recipientIds;
  if (test.institution) {
    recipientIds = await institutionRecipients(req, test, audience, 'practice');
  } else {
    // Shared NAVTA quizzes are available to independent students and to
    // students in active institutions where practice is enabled.
    const schools = await Institution.find({ status: 'active' }).select('featurePolicy').lean();
    const policies = new Map(schools.map(school => [String(school._id), school]));
    const people = await access.system(() => User.find({ ...notifications.activeAccounts, ...audience })
      .select('institution role featureAccess').lean());
    recipientIds = people.filter(person => {
      if (!person.institution) return true;
      const school = policies.get(String(person.institution));
      return school && effectiveFeatures(person, school)?.includes('practice');
    }).map(person => person._id);
  }
  return {
    key: 'quiz:' + test._id, kind: 'test', title: title('New ' + test.type + ': ' + test.title),
    summary: subject.name + ' · ' + test.duration + ' minutes. Open Assessments to take this test.',
    path: '/assessments', institution: test.institution, recipientIds
  };
});
