const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const User = require('../models/User');
const Student = require('../models/Student');
const Teacher = require('../models/Teacher');
const Streak = require('../models/Streak');
const Institution = require('../models/Institution');
const { system } = require('./institutionAccess');
const workbook = require('./institutionWorkbook');
const receiptSchema = new mongoose.Schema({ fingerprint: { type: String, unique: true }, owner: mongoose.Schema.Types.ObjectId, counts: mongoose.Schema.Types.Mixed }, { timestamps: true });
const Receipt = mongoose.model('InstitutionImportReceipt', receiptSchema);

async function validate(buffer) {
  const plan = await workbook.parseWorkbook(buffer);
  return system(async () => {
    await Receipt.init();
    const codes = [...new Set([...plan.institutions.map(i => i.code), ...plan.members.map(m => m.code)])];
    const existing = await Institution.find({ code: { $in: codes } }).lean();
    const byCode = new Map(existing.map(item => [item.code, item]));
    for (const item of plan.institutions) if (byCode.has(item.code)) plan.errors.push(`Institutions row ${item.row}: code ${item.code} is already registered. Omit its row to add new members.`);
    const planned = new Set(plan.institutions.map(i => i.code));
    for (const item of plan.members) {
      if (!planned.has(item.code) && !byCode.has(item.code)) plan.errors.push(`${item.sheet} row ${item.row}: institution code is not registered or present in Institutions.`);
      if (byCode.get(item.code)?.status === 'suspended') plan.errors.push(`${item.sheet} row ${item.row}: institution is suspended.`);
    }
    const directory=require('./institutionDirectory'),allowedClasses=(await directory.options()).classes;
    for(const member of plan.members){if(member.role==='student'){member.classLevel=directory.className(member.classLevel);if(!allowedClasses.includes(member.classLevel))plan.errors.push(member.sheet+' row '+member.row+': choose a registered curriculum class.');}try{member.section=directory.sectionName(member.section||'');}catch(e){plan.errors.push(member.sheet+' row '+member.row+': '+e.message);}}
    const accounts = await User.find({ $or: [{ email: { $in: plan.members.map(m => m.email) } }, { institution: { $in: existing.map(i => i._id) }, memberId: { $in: plan.members.map(m => m.memberId) } }] }).collation({ locale: 'en', strength: 2 }).select('email institution memberId role').lean();
    const knownEmails = new Set(accounts.map(u => u.email.toLowerCase()));
    const knownIds = new Set(accounts.map(u => `${u.institution}|${u.role}|${u.memberId?.toLowerCase()}`));
    for (const item of plan.members) {
      if (knownEmails.has(item.email)) plan.errors.push(`${item.sheet} row ${item.row}: email is already registered. Existing accounts are never moved or overwritten.`);
      if (knownIds.has(`${byCode.get(item.code)?._id}|${item.role}|${item.memberId.toLowerCase()}`)) plan.errors.push(`${item.sheet} row ${item.row}: member ID is already registered.`);
    }
    plan.errors = plan.errors.slice(0, 100);
    return plan;
  });
}
function preview(plan) {
  return { fingerprint: plan.fingerprint, valid: !plan.errors.length, errors: plan.errors, counts: { institutions: plan.institutions.length, teachers: plan.members.filter(m => m.role === 'teacher').length, students: plan.members.filter(m => m.role === 'student').length }, institutions: plan.institutions.map(({ code, name }) => ({ code, name })), members: plan.members.slice(0, 20).map(({ code, name, email, role, memberId, classLevel, section }) => ({ code, name, email, role, memberId, classLevel, section })) };
}
let importing = false;
async function importWorkbook(buffer, fingerprint, owner) {
  return system(async () => {
    const hash = require('node:crypto').createHash('sha256').update(buffer).digest('hex');
    if (hash !== fingerprint) throw Object.assign(new Error('The file changed. Preview it again before importing.'), { statusCode: 409 });
    const old = await Receipt.findOne({ fingerprint: hash }).lean();
    if (old) return { ...old.counts, alreadyImported: true };
    if (importing) throw Object.assign(new Error('Another registry import is running. Please wait before retrying.'), { statusCode: 409 });
    importing = true;
    try {
      const plan = await validate(buffer);
      if (plan.errors.length) throw Object.assign(new Error('Validation failed. Preview the workbook again.'), { statusCode: 400, errors: plan.errors });
      // Hash in bounded batches before opening the transaction. No plaintext credentials are persisted.
      for (let offset = 0; offset < plan.members.length; offset += 8) await Promise.all(plan.members.slice(offset, offset + 8).map(async m => { m.password = await bcrypt.hash(m.password, 10); }));
      const counts = preview(plan).counts;
      await mongoose.connection.transaction(async session => {
        await Receipt.create([{ fingerprint: hash, owner, counts }], { session });
        const institutions = await Institution.find({ code: { $in: plan.members.map(m => m.code) } }).session(session).lean();
        if (plan.institutions.length) institutions.push(...await Institution.insertMany(plan.institutions.map(({ row, ...item }) => ({ ...item, createdBy: owner })), { session }));
        const byCode = new Map(institutions.map(i => [i.code, i]));
        for (let offset = 0; offset < plan.members.length; offset += 100) {
          const members = plan.members.slice(offset, offset + 100);
          const users = members.map(member => ({ _id: new mongoose.Types.ObjectId(), institution: byCode.get(member.code)._id, name: member.name, email: member.email, password: member.password, role: member.role, memberId: member.memberId, classLevel: member.classLevel, section: member.section, schoolName: byCode.get(member.code).name, isProfileComplete: true, isVerified: true, mustChangePassword: true }));
          await User.insertMany(users, { session });
          const students = users.filter(u => u.role === 'student'), teachers = users.filter(u => u.role === 'teacher');
          if (students.length) {
            await Student.insertMany(students.map(u => ({ user: u._id, institution: u.institution, stream: 'General' })), { session });
            await Streak.insertMany(students.map(u => ({ user: u._id, institution: u.institution })), { session });
          }
          if (teachers.length) await Teacher.insertMany(teachers.map(u => ({ user: u._id, institution: u.institution, qualification: 'Institution Educator', subjects: members.find(m => m.email === u.email).subjects })), { session });
        }
      });
      return counts;
    } finally { importing = false; }
  });
}
module.exports = { validate, preview, importWorkbook };
