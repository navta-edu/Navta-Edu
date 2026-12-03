// Fixed synthetic accounts provisioned by the Main Admin for NAVTA QA.
// Never derive reset targets from a request, email suffix, or institution name.
const User = require('../models/User');
const Institution = require('../models/Institution');
const access = require('./institutionAccess');
const accounts = Object.freeze([
  ['6b10ff09d146036ab8f5cc5f','test.faculty.a@navta.test','teacher','NAVTA_QA_A'],
  ['6b10ff09d146036ab8f5cc62','test.student.a@navta.test','student','NAVTA_QA_A'],
  ['6b10ff09d146036ab8f5cc63','test.student.a12@navta.test','student','NAVTA_QA_A'],
  ['6b10ff09d146036ab8f5cc60','test.faculty.limited@navta.test','teacher','NAVTA_QA_A'],
  ['6b10ff09d146036ab8f5cc61','test.faculty.b@navta.test','teacher','NAVTA_QA_B'],
  ['6b10ff09d146036ab8f5cc64','test.student.b@navta.test','student','NAVTA_QA_B'],
  ['6b10ff0ad146036ab8f5cc93','test.subadmin@navta.test','admin','NAVTA_QA_A']
].map(row => Object.freeze(row)));
const fail = (statusCode,message) => Object.assign(new Error(message),{statusCode});

async function reset(password,actor) {
  if (typeof password !== 'string' || password.length < 8 || Buffer.byteLength(password) > 72) throw fail(400,'QA password must contain at least 8 characters and at most 72 UTF-8 bytes.');
  return access.system(async () => {
    await User.db.transaction(async session => {
      const institutions = await Institution.find({code:{$in:['NAVTA_QA_A','NAVTA_QA_B']}}).session(session).lean();
      const byCode = new Map(institutions.map(row=>[row.code,String(row._id)]));
      const users = await User.find({_id:{$in:accounts.map(row=>row[0])}}).session(session);
      const byId = new Map(users.map(row=>[row.id,row]));
      // Validate the complete set before changing anything. Promoted, moved,
      // missing, inactive, or repurposed accounts must be reviewed manually.
      for (const [id,email,role,code] of accounts) {
        const user=byId.get(id), institution=byCode.get(code);
        const correctScope=role==='admin'
          ? user?.adminTier==='sub' && !user.institution && user.assignedInstitutions?.length===1 && String(user.assignedInstitutions[0])===institution
          : String(user?.institution)===institution;
        if (!institution || !user || user.email!==email || user.role!==role || user.adminTier==='main' || user.portalTestOwner || user.isActive===false || !correctScope) throw fail(409,'The fixed QA account registry has changed. No passwords were reset.');
      }
      for (const user of users) {
        user.password=password;
        // Only these synthetic QA identities use a persistent shared test password.
        user.mustChangePassword=false;
        await user.save({session}); // Hashes the password and revokes prior sessions.
      }
    });
    if(actor)for(const [id] of accounts)await require('./adminActivity').recordAdminActivity(actor,'Reset QA password','QA account',id);
    return {success:true,count:accounts.length,emails:accounts.map(row=>row[1])};
  });
}
module.exports={reset};
