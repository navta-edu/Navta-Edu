const catalog = require('../config/institutionFeatures.json');
const { isMain, hasPermission } = require('./institutionAccess');
const facultyRoles = ['teacher', 'external_teacher'];
const isFaculty = user => !!user?.institution && facultyRoles.includes(user.role);
const featureRole = user => facultyRoles.includes(user?.role) ? 'faculty' : user?.role === 'student' ? 'student' : null;
const defaults = role => catalog.filter(item => item.roles.includes(role) && item.default).map(item => item.id);
const validFeatures = (features, role) => Array.isArray(features) && features.length <= catalog.length && features.every(id => catalog.some(item => item.id === id && item.roles.includes(role)));
function effectiveFeatures(user, institution) {
  const role = featureRole(user);
  if (!user?.institution || !role) return null;
  const allowed = institution?.featurePolicy?.[role] || defaults(role);
  return [...new Set(allowed)].filter(id => catalog.some(item => item.id === id && item.roles.includes(role)) && (!Array.isArray(user.featureAccess) || user.featureAccess.includes(id)));
}
function hasFeature(req, feature) {
  if (isMain(req.user)) return true;
  if (['admin','parent'].includes(req.user.role)) return false;
  return !req.user.institution || (req.features || []).includes(feature);
}
const staffFeature = { 'tests.manage':'test-create', 'reports.view':'student-performance', 'announcements.manage':'announce-create', 'content.manage':'notes-upload','attendance.manage':'attendance-manage','timetable.manage':'timetable-manage','assignments.manage':'assignment-manage' };
function staffCan(req, permission) {
  return hasPermission(req.user,permission) || facultyRoles.includes(req.user.role) && hasFeature(req,staffFeature[permission] || permission);
}
function requiredFeature(method, originalUrl) {
  const path = originalUrl.split('?')[0].toLowerCase();
  if (/^\/api\/auth\//.test(path) || /^\/api\/institutions\//.test(path)) return null;
  if (/^\/api\/teacher\/question-bank/.test(path)) return ['paper-builder','test-create'];
  if (/^\/api\/teacher\/student-metrics/.test(path)) return 'student-performance';
  if (/^\/api\/teacher\/notes/.test(path)) return 'notes-upload';
  if (/^\/api\/teacher\/pyqs/.test(path)) return 'pyq-upload';
  if (/^\/api\/teacher\/(tests|questions|chapters)/.test(path)) return 'question-create';
  if (/^\/api\/navta-test\//.test(path)) return 'practice';
  if (/^\/api\/student\/rewards|^\/api\/student\/leaderboard/.test(path)) return 'rewards';
  if (/^\/api\/student\/tests/.test(path)) return 'practice';
  if (/^\/api\/student\/analytics/.test(path)) return 'analytics';
  if (/^\/api\/student\/results\//.test(path))return ['student-performance','analytics','practice'];
  if (/^\/api\/student\//.test(path)) return ['analytics','practice'];
  if (/^\/api\/mistake-notebook/.test(path)) return 'mistakes';
  if (/^\/api\/panic-mode/.test(path)) return 'panic';
  if (/^\/api\/ai\//.test(path)) return 'ai-tutor';
  if (/^\/api\/chapter-revision/.test(path)) return 'revision';
  if (/^\/api\/content\/book-notes|\/notes(?:\/|$)/.test(path)) return 'navta-notes';
  if (/^\/api\/content\/pyqs|\/pyqs$/.test(path)) return 'pyqs';
  if (/^\/api\/content\/.*tests/.test(path)) return 'practice';
  return null;
}
function enforceFeature(req,res,next) {
  if (req.institution && req.method === 'POST' && /^\/api\/teacher\/notes(?:\?|$)/.test(req.originalUrl.toLowerCase())) return res.status(409).json({message:'Use Faculty Notes in your institute workspace for private, authenticated uploads.'});
  if (!req.user.institution || req.user.role === 'admin') return next();
  const needed = requiredFeature(req.method,req.originalUrl);
  if (needed && !(Array.isArray(needed)?needed.some(key=>hasFeature(req,key)):hasFeature(req,needed))) return res.status(403).json({code:'FEATURE_DISABLED',message:'Your administrator has not enabled this feature for your account.'});
  next();
}
module.exports = { catalog, isFaculty, featureRole, defaults, validFeatures, effectiveFeatures, hasFeature, staffCan, enforceFeature };
