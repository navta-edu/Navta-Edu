const { AsyncLocalStorage } = require('node:async_hooks');
const mongoose = require('mongoose');
const storage = new AsyncLocalStorage();
const PERMISSIONS = Object.freeze(['members.manage', 'content.manage', 'questions.manage', 'tests.manage', 'reports.view', 'announcements.manage', 'chat.moderate','attendance.manage','timetable.manage','assignments.manage']);
const mainEmail = 'admin@navta.com';
const isMain = user => user?.role === 'admin' && user.adminTier === 'main';
const hasPermission = (user, permission) => isMain(user) || (user?.role === 'admin' && user.permissions?.includes(permission));
const system = fn => storage.run({ system: true }, async () => await fn());
const current = () => storage.getStore() || { institution: null };
const denied = message => Object.assign(new Error(message), { statusCode: 403 });
const same = (a, b) => String(a || '') === String(b || '');

function contextFor(user, selected) {
  if (selected && !mongoose.isValidObjectId(selected)) throw denied('Select a valid institution.');
  if (isMain(user)) return selected ? { institution: selected, userId: user.id } : { system: true, userId: user.id };
  if (user.role === 'admin') {
    const ids = (user.assignedInstitutions || []).map(String);
    if(!ids.length){if(selected&&!user.permissions?.length)throw denied('The Main Admin has not assigned work modules.');return selected?{institution:selected,userId:user.id}:{system:true,userId:user.id};}
    if (selected && !ids.includes(selected)) throw denied('You do not have access to this institution.');
    return selected ? { institution: selected, userId: user.id } : { institutions: ids, userId: user.id };
  }
  if (selected && !same(selected, user.institution)) throw denied('Institution access denied.');
  return { institution: user.institution || null, userId: user.id };
}

// Only these server-side scopes may bypass tenant filtering. Nothing is read from query/body options.
function tenantFilter(shared = false, write = false) {
  const scope = current();
  if (scope.system) return null;
  const ids = (scope.institutions || (scope.institution ? [scope.institution] : [])).map(id => new mongoose.Types.ObjectId(String(id)));
  if (shared && !write) return { institution: { $in: [null, ...ids] } };
  return ids.length ? { institution: { $in: ids } } : { institution: null, ...(scope.institutions ? { _id: { $exists: false } } : {}) };
}

function tenantPlugin(schema, { shared = false } = {}) {
  schema.add({ institution: { type: mongoose.Schema.Types.ObjectId, ref: 'Institution', default: null, immutable: true, index: true } });
  const stamp = doc => {
    const scope = current();
    if (scope.system) return;
    if (scope.institutions) throw denied('Select an assigned institution before making changes.');
    if (doc.institution && !same(doc.institution, scope.institution)) throw denied('Institution access denied.');
    doc.institution = scope.institution || null;
  };
  schema.pre('validate', function () { if (this.isNew) stamp(this); });
  schema.pre('save', function () {
    if (this.isNew) return stamp(this);
    const scope = current();
    if (!scope.system && (!same(this.institution, scope.institution) || scope.institutions)) throw denied('This record belongs to another institution or the shared NAVTA library.');
  });
  schema.pre('insertMany', function (next, docs) { try { docs.forEach(stamp); next(); } catch (err) { next(err); } });
  const reads = ['find', 'findOne', 'countDocuments', 'distinct'];
  const writes = ['updateOne', 'updateMany', 'findOneAndUpdate', 'deleteOne', 'deleteMany', 'findOneAndDelete', 'replaceOne', 'findOneAndReplace'];
  schema.pre([...reads, ...writes], function () {
    const write = writes.includes(this.op);
    if (write && current().institutions) throw denied('Select an assigned institution before making changes.');
    const filter = tenantFilter(shared, write);
    if (filter) this.setQuery({ $and: [this.getFilter(), filter] });
    if (write && !current().system) {
      const update = this.getUpdate();
      if (Array.isArray(update)) throw denied('Pipeline updates are unavailable here.');
      if (update) {
        for (const value of Object.values(update)) {
          if (value && typeof value === 'object' && Object.keys(value).some(key => key === 'institution' || key.startsWith('institution.'))) throw denied('Institution membership cannot be changed here.');
        }
        if (Object.hasOwn(update, 'institution')) throw denied('Institution membership cannot be changed here.');
        if (this.getOptions().upsert) this.setUpdate({ ...update, $setOnInsert: { ...update.$setOnInsert, institution: current().institution || null } });
      }
    }
  });
  schema.pre('aggregate', function () { const filter = tenantFilter(shared); if (filter) this.pipeline().unshift({ $match: filter }); });
  // estimatedDocumentCount cannot be filtered; use countDocuments for tenant-safe totals.
  schema.pre('estimatedDocumentCount', function () { if (!current().system) throw denied('Use a scoped record count.'); });
}

function subAdminPermission(method, url, user) {
  const path = url.split('?')[0].toLowerCase();
  const platform=user?.role==='admin'&&!isMain(user)&&!user.assignedInstitutions?.length;
  if (/^\/api\/(?:team-chat|notifications)(?:\/|$)/.test(path)) return true;
  if (method === 'POST' && /^\/api\/presence\/(heartbeat|leave)$/.test(path)) return true;
  if (/^\/api\/auth\/(me|profile|preferences|complete-profile|change-password|verify-email|request-verification)$/.test(path)) return true;
  if(/^\/api\/learning-ops(?:\/|$)/.test(path))return true;
  if(/^\/api\/quality(?:\/|$)/.test(path))return 'questions.manage';
  if(/^\/api\/papers(?:\/|$)/.test(path))return 'tests.manage';
  if (/^\/api\/institutions(?:\/|$)/.test(path)) return true; // each institution endpoint applies its own permission
  if (/^\/api\/content\//.test(path)) {
    if(!platform)return true;
    if(/\/notes(?:\/|$)|\/pyqs(?:\/|$)|\/book-notes(?:\/|$)/.test(path))return 'content.manage';
    if(/\/tests(?:\/|$)/.test(path))return 'tests.manage';
    return ['content.manage','questions.manage','tests.manage'].find(permission=>user.permissions?.includes(permission))||'content.manage';
  }
  if(/^\/api\/curriculum/.test(path)&&method==='GET')return true;
  if(platform&&/^\/api\/curriculum(?:\/|$)/.test(path))return 'content.manage';
  if(platform&&/^\/api\/admin\/(users|students)(?:\/|$)/.test(path))return 'members.manage';
  if(platform&&/^\/api\/admin\/subjects(?:\/|$)/.test(path))return 'content.manage';
  if (/^\/api\/admin\/dashboard-stats$/.test(path)) return 'reports.view';
  if (/^\/api\/admin\/(users|students|activity|subjects|rewards)(?:\/|$)/.test(path) || /^\/api\/tocho(?:\/|$)/.test(path)) return false;
  if (/scoring/.test(path)) return method === 'GET' ? 'questions.manage' : false;
  if (/^\/api\/teacher\/question-bank/.test(path)) return 'tests.manage';
  if(platform&&method==='GET'&&/^\/api\/navta-test\/(subjects|chapters)(?:\/|$)/.test(path))return user.permissions?.includes('questions.manage')?'questions.manage':'tests.manage';
  if(platform&&/^\/api\/admin\/quizzes(?:\/|$)/.test(path))return 'tests.manage';
  if (/^\/api\/question-separator(?:\/|$)/.test(path)) return 'questions.manage';
  if (/^\/api\/question-duplicates(?:\/|$)/.test(path)) return 'questions.manage';
  if (/^\/api\/navta-test\//.test(path) || /^\/api\/teacher\/(question|bank)/.test(path)) return 'questions.manage';
  if(method==='GET'&&/^\/api\/student\/results\/[a-f0-9]{24}\/?$/.test(path))return 'reports.view';
  if (/student-metrics/.test(path)) return 'reports.view';
  if (/^\/api\/teacher\/tests/.test(path)) return 'tests.manage';
  if (/^\/api\/(admin|teacher)\/(chapters|notes|pyqs)/.test(path) || /^\/api\/chapter-revision/.test(path)) return 'content.manage';
  if (/^\/api\/admin\/questions/.test(path)) return 'questions.manage';
  return false;
}

async function bootstrapMainAdmin() {
  const User = require('../models/User');
  await system(async () => {
    await User.init();
    const owner = await User.findOne({ adminTier: 'main' });
    // A trusted, existing account only. Never claim ownership through registration or a public route.
    if (!owner) {
      const account = await User.findOne({ email: mainEmail, role: 'admin', portalTestOwner: null });
      if (!account) throw new Error('The configured Main Admin account is missing.');
      account.adminTier = 'main'; account.isActive = true; await account.save();
    }
    // Build the stronger tenant key first; remove only its exact predecessor after it exists.
    for (const [modelName, oldKey] of [['Chapter', {subject:1,examination:1,classLevel:1,title:1}],['ChapterRevision',{subject:1,classLevel:1,exam:1,chapter:1}]]) {
      const Model = require('../models/'+modelName);
      await Model.createIndexes();
      const indexes = await Model.collection.indexes();
      const predecessor = indexes.find(index => index.unique && JSON.stringify(index.key) === JSON.stringify(oldKey));
      if (predecessor) await Model.collection.dropIndex(predecessor.name);
    }
  });
}

function accountFields(user, institution) {
  const features=require('./institutionFeatures');
  return { institution: user.institution || null, section: user.section || '', memberId: user.memberId || '', isFaculty:features.isFaculty(user), features:features.effectiveFeatures(user,institution), isMainAdmin: isMain(user), adminTier: user.role === 'admin' ? user.adminTier : undefined, permissions: user.permissions || [], assignedInstitutions: user.assignedInstitutions || [], mustChangePassword: !!user.mustChangePassword };
}
module.exports = { PERMISSIONS, isMain, hasPermission, system, current, storage, contextFor, tenantFilter, tenantPlugin, subAdminPermission, bootstrapMainAdmin, accountFields };
