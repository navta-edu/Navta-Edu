const express = require('express');
const mongoose = require('mongoose');
const multer = require('multer');
const User = require('../models/User');
const Institution = require('../models/Institution');
const Assessment = require('../models/InstitutionAssessment');
const Attempt = require('../models/InstitutionAttempt');
const Announcement = require('../models/InstitutionAnnouncement');
const NavtaQuestion = require('../models/NavtaQuestion');
const access = require('../services/institutionAccess');
const grading = require('../services/institutionAssessment');
const { protect, mainOnly } = require('../middleware/auth');
const { buildQuestionBankFilter } = require('../services/navtaQuestionBankService');
const router = express.Router();
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const wrap = handler => async (req, res, next) => { try { await handler(req, res); } catch (err) {
  if (err.code === 11000 || err.name === 'VersionError') return res.status(409).json({ message: 'This record changed or already exists. Refresh before trying again.' });
  if (err.name === 'ValidationError' || err.name === 'CastError') return res.status(400).json({ message: 'Please check the supplied details.' });
  if (err.statusCode) return res.status(err.statusCode).json({ message: err.message, errors: err.errors });
  console.error('Institution request failed:', err.name);
  return res.status(500).json({ message: 'The institution request could not be completed. Please try again.' });
} };
const staff = (req, permission) => require('../services/institutionFeatures').staffCan(req,permission);
const requirePermission = permission => (req,res,next) => access.hasPermission(req.user, permission) ? next() : res.status(403).json({ message: 'Main Admin permission required.' });
const requireStaff = permission => (req,res,next) => staff(req, permission) ? next() : res.status(403).json({ message: 'This feature is available to institution staff only.' });
const requireInstitution = (req,res,next) => req.institution ? next() : res.status(400).json({ message: 'Select an assigned institution to continue.' });
const objectId = value => { if (typeof value !== 'string' || !/^[a-f0-9]{24}$/i.test(value)) throw fail(400, 'Invalid record ID.'); return value; };
const text = (value, max = 500) => typeof value === 'string' ? value.trim().slice(0,max) : '';
const paging = req => ({ page: Math.max(1, Math.min(10000, Number.parseInt(req.query.page,10) || 1)), size: 50 });
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 2 }, fileFilter: (req,file,cb) => cb(/\.xlsx$/i.test(file.originalname) ? null : fail(400, 'Use the .xlsx template.'), true) }).single('file');
const workbookUpload = (req,res,next) => upload(req,res,err => err ? res.status(400).json({ message: err.message }) : next());
router.use(protect);
router.use((req,res,next) => { res.set('Cache-Control','no-store'); next(); });

// Registry and permission changes exist only behind authenticated Main Admin routes.
router.get('/registry', wrap(async (req,res) => {
  let filter;
  if (access.isMain(req.user)) filter = {};
  else if (req.user.role === 'admin') filter = req.user.assignedInstitutions?.length?{ _id: { $in: req.user.assignedInstitutions } }:req.user.permissions?.length?{}:{_id:{$exists:false}};
  else filter = { _id: req.user.institution || null };
  const institutions = await Institution.find(filter).sort({ name: 1 }).lean();
  res.json({ institutions, permissions: access.PERMISSIONS, isMainAdmin: access.isMain(req.user) });
}));
router.post('/registry', mainOnly, wrap(async (req,res) => {
  const code = text(req.body.code,32).toUpperCase(), name = text(req.body.name,160);
  if (!/^[A-Z0-9][A-Z0-9_-]{1,31}$/.test(code) || !name) throw fail(400,'Enter a name and a unique institution code (2–32 letters, digits, dash or underscore).');
  const institution = await Institution.create({ code, name, city: text(req.body.city,120), address: text(req.body.address,500), contactEmail: text(req.body.contactEmail,254), phone: text(req.body.phone,40), createdBy: req.user.id });
  await require('../services/adminActivity').recordAdminActivity(req.user,'Registered','Institution',institution._id); res.status(201).json({ institution });
}));
router.patch('/registry/:id', mainOnly, wrap(async (req,res) => {
  const institution = await Institution.findById(objectId(req.params.id));
  if (!institution) throw fail(404,'Institution not found.');
  if (req.body.status && !['active','suspended'].includes(req.body.status)) throw fail(400,'Invalid institution status.');
  for (const key of ['name','city','address','contactEmail','phone']) if (req.body[key] !== undefined) institution[key] = text(req.body[key], key === 'name' ? 160 : key === 'city' ? 120 : key === 'phone' ? 40 : key === 'contactEmail' ? 254 : 500);
  if (req.body.status) institution.status = req.body.status;
  await institution.save(); await require('../services/adminActivity').recordAdminActivity(req.user,'Updated registry','Institution',institution._id,{status:institution.status}); res.json({ institution });
}));
router.get('/template', mainOnly, wrap(async (req,res) => { res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); res.attachment('NAVTA-Institution-Registry.xlsx'); res.send(Buffer.from(await require('../services/institutionWorkbook').template())); }));
router.post('/import/preview', mainOnly, workbookUpload, wrap(async (req,res) => {
  if (!req.file) throw fail(400,'Choose a completed Excel workbook.');
  const registry = require('../services/institutionRegistry');
  res.json(registry.preview(await registry.validate(req.file.buffer)));
}));
router.post('/import/confirm', mainOnly, workbookUpload, wrap(async (req,res) => {
  if (!req.file) throw fail(400,'Choose the previewed Excel workbook.');
  res.json({ success: true, counts: await require('../services/institutionRegistry').importWorkbook(req.file.buffer,req.body.fingerprint,req.user.id) });
}));
router.get('/subadmins', mainOnly, wrap(async (req,res) => { res.json({ subadmins: await access.system(() => User.find({ role:'admin', adminTier: { $ne:'main' }, portalTestOwner:null }).select('name email permissions assignedInstitutions isActive').sort({ name:1 }).lean()) }); }));
router.post('/subadmins', mainOnly, wrap(async (req,res) => {
  const { password } = req.body;
  if (typeof password !== 'string' || password.length < 12 || Buffer.byteLength(password) > 72) throw fail(400,'Use an initial password of 12–72 characters.');
  const user = await access.system(() => User.create({ name: text(req.body.name,160), email: text(req.body.email,254).toLowerCase(), password, role:'admin', adminTier:'sub', permissions:[], assignedInstitutions:[], isProfileComplete:true, isVerified:true, mustChangePassword:true }));
  await require('../services/adminActivity').recordAdminActivity(req.user,'Created','Sub-admin',user._id);
  res.status(201).json({ id:user.id, message:'Sub-admin created with no module or institution access. Grant access below.' });
}));
router.patch('/subadmins/:id/password',mainOnly,wrap(async(req,res)=>{
    const password=req.body?.password;if(typeof password!=='string'||password.length<12||Buffer.byteLength(password)>72)throw fail(400,'Use an initial password of 12–72 characters.');
    const user=await access.system(()=>User.findOne({_id:objectId(req.params.id),role:'admin',adminTier:'sub',portalTestOwner:null}));if(!user)throw fail(404,'Sub-admin not found.');
    user.password=password;user.mustChangePassword=true;await access.system(()=>user.save());await require('../services/adminActivity').recordAdminActivity(req.user,'Reset initial password','Sub-admin',user._id);res.json({success:true});
  }));
router.patch('/subadmins/:id', mainOnly, wrap(async (req,res) => {
  const { permissions, assignedInstitutions, isActive } = req.body;
  if (!Array.isArray(permissions) || permissions.some(p => !access.PERMISSIONS.includes(p)) || !Array.isArray(assignedInstitutions) || assignedInstitutions.length > 100 || assignedInstitutions.some(id => !mongoose.isValidObjectId(id))) throw fail(400,'Select valid module permissions and institutions.');
  if (await Institution.countDocuments({ _id: { $in: assignedInstitutions } }) !== new Set(assignedInstitutions).size) throw fail(400,'An assigned institution does not exist.');
  const user = await access.system(() => User.findOne({ _id: objectId(req.params.id), role:'admin', adminTier:{ $ne:'main' }, portalTestOwner:null }));
  if (!user) throw fail(404,'Sub-admin not found.');
  const accessBefore={permissions:user.permissions,assignedInstitutions:user.assignedInstitutions,isActive:user.isActive};
  user.permissions=[...new Set(permissions)]; user.assignedInstitutions=[...new Set(assignedInstitutions)];
  if (typeof isActive === 'boolean') user.isActive=isActive;
  await access.system(() => user.save()); await require('../services/adminActivity').recordAdminActivity(req.user,'Updated access','Sub-admin',user._id,{permissions:{before:accessBefore.permissions,after:user.permissions},assignedInstitutions:{before:accessBefore.assignedInstitutions,after:user.assignedInstitutions},isActive:{before:accessBefore.isActive,after:user.isActive}}); res.json({ success:true });
}));

// Main Admin maintenance for the seven fixed, synthetic QA identities only.
// The normal member and first-login password policies remain unchanged.
router.post('/testing-accounts/password', mainOnly, wrap(async (req,res) => {
  if (!req.body || Object.keys(req.body).some(key=>key!=='password')) throw fail(400,'Supply only the QA password.');
  res.json(await require('../services/qaAccountPasswords').reset(req.body.password,req.user));
}));
router.use('/access',require('./institutionAccessRoutes'));
router.use(requireInstitution);
router.use('/resources',require('./institutionResourceRoutes'));
router.use('/authoring',require('./institutionAuthoringRoutes'));
router.use('/chat',require('./institutionChatRoutes'));
router.get('/upcoming',wrap(async(req,res)=>{
    const features=require('../services/institutionFeatures');const activities=[];
    if(req.user.role==='student'&&features.hasFeature(req,'assigned-tests')){
      const tests=await Assessment.find({status:'published',closesAt:{$gt:new Date()},...grading.studentAudience(req.user)}).select('title opensAt closesAt').sort({opensAt:1}).limit(10).lean();
      const attempts=await Attempt.find({user:req.user.id,assessment:{$in:tests.map(t=>t._id)},status:{$ne:'in_progress'}}).select('assessment').lean();const completed=new Set(attempts.map(a=>String(a.assessment)));
      activities.push(...tests.filter(t=>!completed.has(String(t._id))).map(t=>({id:String(t._id),title:t.title,type:'Test',startsAt:t.opensAt,tool:'tests'})));
    }
    if(features.hasFeature(req,'lesson-plans')){const filter={kind:'lesson',status:'published',plannedFor:{$gte:new Date()}};if(req.user.role==='student')Object.assign(filter,{classLevel:req.user.classLevel,$or:[{section:''},{section:req.user.section||''}]});const lessons=await require('../models/InstitutionResource').find(filter).select('title plannedFor').sort({plannedFor:1}).limit(5).lean();activities.push(...lessons.map(l=>({id:String(l._id),title:l.title,type:'Lesson',startsAt:l.plannedFor,tool:'lessons'})));}
    res.json({activities:activities.sort((a,b)=>+new Date(a.startsAt)-+new Date(b.startsAt)).slice(0,5)});
  }));
router.get('/workspace', wrap(async (req,res) => {
  const teacher = staff(req,'reports.view');
  const audience = req.user.role === 'student' ? { $and:[{ $or:[{classLevel:''},{classLevel:req.user.classLevel}] }, { $or:[{section:''},{section:req.user.section || ''}] }] } : {};
  const canReadAnnouncements = require('../services/institutionFeatures').hasFeature(req,'announcements') || staff(req,'announcements.manage');
  const announcements = await Announcement.find(canReadAnnouncements?audience:{_id:{$exists:false}}).sort({ createdAt:-1 }).limit(50).populate('createdBy','name').lean();
  const stats = teacher ? { students: await User.countDocuments({ role:'student', isActive:{ $ne:false } }), teachers:await User.countDocuments({ role: { $in:['teacher','external_teacher'] }, isActive:{ $ne:false } }), tests:await Assessment.countDocuments({ status:'published' }) } : {};
  res.json({ institution:{_id:req.institution._id,name:req.institution.name,code:req.institution.code}, announcements, stats,features:req.features||[],isFaculty:require('../services/institutionFeatures').isFaculty(req.user) });
}));
router.get('/directory-options',wrap(async(req,res)=>res.json(await require('../services/institutionDirectory').options())));
router.get('/members', (req,res,next) => staff(req,'reports.view') || access.hasPermission(req.user,'members.manage') ? next() : res.status(403).json({message:'Member access has not been granted.'}), wrap(async (req,res) => {
  const {page,size}=paging(req), filter={ role: { $in:['student','teacher','external_teacher'] }, portalTestOwner:null };
  if(typeof req.query.search==='string'&&req.query.search.trim()){const escaped=require('../services/institutionDirectory').escapeSearch(req.query.search.trim().slice(0,120));filter.$or=['name','email','memberId'].map(key=>({[key]:new RegExp(escaped,'i')}));}
  if(req.query.role==='student')filter.role='student';else if(req.query.role==='faculty')filter.role={$in:['teacher','external_teacher']};
  if(req.query.classLevel)filter.classLevel=req.query.classLevel;if(req.query.section)filter.section=req.query.section;
  if(req.query.status==='suspended')filter.isActive=false;else if(req.query.status==='active')filter.isActive={$ne:false};else if(req.query.status==='initial')filter.mustChangePassword=true;
  const sort=['name','classLevel','memberId','role'].includes(req.query.sort)?req.query.sort:'role';
  const [members,total]=await Promise.all([User.find(filter).select('name email role memberId classLevel section isActive mustChangePassword featureAccess').sort({[sort]:1,name:1,_id:1}).skip((page-1)*size).limit(size).lean(),User.countDocuments(filter)]);
  res.json({ members,total,page,pages:Math.ceil(total/size), canManage:access.hasPermission(req.user,'members.manage') });
}));
router.patch('/members/:id', requirePermission('members.manage'), wrap(async (req,res) => {
  const user=await User.findOne({ _id:objectId(req.params.id), role: { $in:['student','teacher','external_teacher'] } });
  if (!user) throw fail(404,'Member not found.');
  const memberBefore={name:user.name,classLevel:user.classLevel,section:user.section,isActive:user.isActive};
  if (typeof req.body.isActive === 'boolean') user.isActive=req.body.isActive;
  if(req.body.name!==undefined)user.name=text(req.body.name,160);
  if(req.body.classLevel!==undefined)user.classLevel=user.role==='student'?await require('../services/institutionDirectory').validateClass(req.body.classLevel):text(req.body.classLevel,40);
  if(req.body.section!==undefined)user.section=require('../services/institutionDirectory').sectionName(req.body.section);
  if(!user.name || user.role==='student' && !user.classLevel)throw fail(400,'A member needs a name, and students need a class.');
  if (req.body.password !== undefined) {
    if (typeof req.body.password !== 'string' || req.body.password.length < 12 || Buffer.byteLength(req.body.password)>72) throw fail(400,'Initial password must be 12–72 characters.');
    user.password=req.body.password;user.mustChangePassword=true;
  }
  await user.save(); await require('../services/adminActivity').recordAdminActivity(req.user,req.body.password!==undefined?'Updated member and reset password':'Updated','Institution member',user._id,Object.fromEntries(Object.keys(memberBefore).map(key=>[key,{before:memberBefore[key],after:user[key]}]))); res.json({success:true});
}));
router.get('/performance', requireStaff('reports.view'), wrap(async (req,res) => {
  const {page,size}=paging(req), filter={role:'student',portalTestOwner:null};
  if (req.query.classLevel) filter.classLevel=text(req.query.classLevel,40);
  if(req.query.section)filter.section=text(req.query.section,30);
  if(typeof req.query.search==='string'&&req.query.search.trim()){const pattern=new RegExp(require('../services/institutionDirectory').escapeSearch(req.query.search.trim().slice(0,120)),'i');filter.$or=['name','email','memberId'].map(key=>({[key]:pattern}));}
  const students=await User.find(filter).select('name email memberId classLevel section role').sort({name:1,_id:1}).skip((page-1)*size).limit(size).lean();
  const [institutionResults,practiceResults,total]=await Promise.all([Attempt.find({ user:{$in:students.map(s=>s._id)},status:{$ne:'in_progress'} }).select('user score totalMarks status assessment submittedAt').lean(),require('../models/Result').find({user:{$in:students.map(s=>s._id)}}).select('user percentage score createdAt').lean(),User.countDocuments(filter)]);
  res.json({ students: students.map(student=>{ const tests=institutionResults.filter(r=>String(r.user)===String(student._id)), practices=practiceResults.filter(r=>String(r.user)===String(student._id)); const graded=tests.filter(r=>r.status==='graded'); return {...student,tests:tests.length,pendingReview:tests.length-graded.length,average:graded.length ? Math.round(graded.reduce((sum,r)=>sum+100*r.score/r.totalMarks,0)/graded.length):null,practiceTests:practices.length}; }), total,page,pages:Math.ceil(total/size) });
}));
router.post('/announcements', requireStaff('announcements.manage'), wrap(async (req,res) => {
  const title=text(req.body.title,180),message=text(req.body.message,5000);
  if (!title || !message) throw fail(400,'Enter an announcement title and message.');
  const announcement=await Announcement.create({title,message,classLevel:req.body.classLevel?await require('../services/institutionDirectory').validateClass(req.body.classLevel):'',section:require('../services/institutionDirectory').sectionName(req.body.section||''),createdBy:req.user.id});
  await require('../services/notificationEvents').institutionAnnouncement(req, announcement);
  res.status(201).json({announcement});
}));
router.delete('/announcements/:id', requireStaff('announcements.manage'), wrap(async (req,res) => {
  const filter={_id:objectId(req.params.id)};if(req.user.role!=='admin')filter.createdBy=req.user.id;
  if (!(await Announcement.deleteOne(filter)).deletedCount) throw fail(404,'Announcement not found.');res.json({success:true});
}));
router.get('/question-bank', requireStaff('tests.manage'), wrap(async (req,res) => {
  const {page,size}=paging(req), filter=buildQuestionBankFilter({...req.query,workflowStatus:'published'});
  const [questions,total]=await Promise.all([NavtaQuestion.find(filter).select('question questionType responseFormat subject exam classLevel chapter difficulty options answerMode questionImage questionImages caseStudy caseParts matchColumns maxMarks').sort({_id:-1}).skip((page-1)*size).limit(size).lean(),NavtaQuestion.countDocuments(filter)]);
  res.json({questions:questions.map(q=>({...q,caseParts:require('../services/questionStructure').publicCaseParts(q.caseParts)})),total,page,pages:Math.ceil(total/size)});
}));
router.get('/tests', wrap(async (req,res) => {
  if(req.user.role==='student'&&!require('../services/institutionFeatures').hasFeature(req,'assigned-tests'))throw fail(403,'Assigned tests are disabled for your account.');
  const {page,size}=paging(req), filter=req.user.role==='student'?{status:'published',...grading.studentAudience(req.user)}:{};
  if(req.user.role!=='student' && !staff(req,'tests.manage') && !staff(req,'reports.view'))throw fail(403,'Test access has not been granted.');
  const [tests,total]=await Promise.all([Assessment.find(filter).sort({opensAt:-1,_id:-1}).skip((page-1)*size).limit(size).lean(),Assessment.countDocuments(filter)]);
  const attempts=req.user.role==='student'?await Attempt.find({user:req.user.id,assessment:{$in:tests.map(t=>t._id)}}).select('assessment status score totalMarks deadline').lean():[];
  res.json({tests:tests.map(t=>({...t,attempt:attempts.find(a=>String(a.assessment)===String(t._id))||null})),total,page,pages:Math.ceil(total/size),serverTime:new Date()});
}));
router.post('/tests', requireStaff('tests.manage'), wrap(async (req,res) => {
  const {questionIds,marks}=req.body, title=text(req.body.title,180),classLevel=await require('../services/institutionDirectory').validateClass(req.body.classLevel),duration=Number(req.body.duration),opensAt=new Date(req.body.opensAt),closesAt=new Date(req.body.closesAt);
  if(!title||!classLevel||!Number.isInteger(duration)||duration<1||duration>300||!Number.isFinite(+opensAt)||!Number.isFinite(+closesAt)||closesAt<=opensAt||closesAt<=new Date()||closesAt-opensAt>90*86400000)throw fail(400,'Enter a title, class, duration (1–300 minutes), and a valid test window of up to 90 days.');
  if(!Array.isArray(questionIds)||!questionIds.length||questionIds.length>100||new Set(questionIds).size!==questionIds.length)throw fail(400,'Choose 1–100 unique bank questions.');
  questionIds.forEach(objectId);
  const questions=await NavtaQuestion.find({...buildQuestionBankFilter({workflowStatus:'published'}),_id:{$in:questionIds}}).lean();
  if(questions.length!==questionIds.length)throw fail(400,'Some questions are unavailable. Refresh the question bank.');
  const selected=questionIds.map(id=>{const q=questions.find(q=>String(q._id)===id);const max=Number(marks?.[id] ?? q.maxMarks ?? 1);if(!Number.isFinite(max)||max<1||max>100||require('../services/navtaScoring').roundMarks(max)!==max)throw fail(400,'Marks must be between 1 and 100, with at most two decimal places.');if(q.caseParts?.length&&max!==require('../services/navtaScoring').roundMarks(q.caseParts.reduce((n,p)=>n+p.marks,0)))throw fail(400,'Case marks must match the sum of its parts. Edit the question parts to change marks.');return {...q,questionId:id,marks:max};});
  // Keep every case-study group complete, including groups spanning bank pages.
  for(const question of selected){const group=question.caseStudy?.id;if(!group)continue;const groupIds=await NavtaQuestion.find({...buildQuestionBankFilter({workflowStatus:'published'}),'caseStudy.id':group}).distinct('_id');if(groupIds.some(id=>!questionIds.includes(String(id))))throw fail(400,'Select all questions belonging to each case study.');}
  const assessment=await Assessment.create({title,description:text(req.body.description,3000),classLevel,section:text(req.body.section,30),duration,opensAt,closesAt,createdBy:req.user.id,questions:selected,totalMarks:require('../services/navtaScoring').roundMarks(selected.reduce((sum,q)=>sum+q.marks,0))});
  await require('../services/notificationEvents').assignedTest(req, assessment);
  res.status(201).json({id:assessment.id,message:'Test published for the selected institution class.'});
}));
router.patch('/tests/:id/archive', requireStaff('tests.manage'), wrap(async (req,res) => {
  const filter={_id:objectId(req.params.id)};if(req.user.role!=='admin')filter.createdBy=req.user.id;
  const assessment=await Assessment.findOneAndUpdate(filter,{$set:{status:'archived'}},{new:true});if(!assessment)throw fail(404,'Test not found.');res.json({success:true});
}));
router.post('/tests/:id/start', wrap(async (req,res) => {
  if(!require('../services/institutionFeatures').hasFeature(req,'assigned-tests'))throw fail(403,'Assigned tests are disabled for your account.');
  const assessment=await Assessment.findOne({_id:objectId(req.params.id),status:'published'}).select('+questions');
  if(!assessment||!grading.mayTake(req.user,assessment))throw fail(404,'Assigned test not found.');
  const now=new Date();if(now<assessment.opensAt||now>=assessment.closesAt)throw fail(409,'This test is not open.');
  let attempt=await Attempt.findOne({assessment:assessment.id,user:req.user.id}).select('+answers');
  if(!attempt)attempt=await Attempt.create({assessment:assessment.id,user:req.user.id,startedAt:now,deadline:new Date(Math.min(+assessment.closesAt,+now+assessment.duration*60000)),totalMarks:assessment.totalMarks});
  if(attempt.status!=='in_progress')throw fail(409,'This test has already been submitted.');
  res.json({attempt:{id:attempt.id,deadline:attempt.deadline,answers:attempt.answers},questions:assessment.questions.map(grading.publicQuestion),serverTime:now,title:assessment.title});
}));
router.put('/attempts/:id/answers', wrap(async (req,res) => {
  if(!require('../services/institutionFeatures').hasFeature(req,'assigned-tests'))throw fail(403,'Assigned tests are disabled for your account.');
  const attempt=await Attempt.findOne({_id:objectId(req.params.id),user:req.user.id,status:'in_progress'}).select('+answers');if(!attempt)throw fail(404,'Active attempt not found.');
  if(Date.now()>+attempt.deadline)throw fail(409,'Time is over. Submit the last saved answers.');
  const assessment=await Assessment.findById(attempt.assessment).select('+questions');if(!assessment)throw fail(404,'Test not found.');
  attempt.answers=grading.cleanAnswers(req.body.answers,assessment.questions);await attempt.save();res.json({savedAt:new Date()});
}));
router.post('/attempts/:id/submit', wrap(async (req,res) => {
  if(!require('../services/institutionFeatures').hasFeature(req,'assigned-tests'))throw fail(403,'Assigned tests are disabled for your account.');
  const attempt=await Attempt.findOne({_id:objectId(req.params.id),user:req.user.id}).select('+answers');if(!attempt)throw fail(404,'Attempt not found.');
  if(attempt.status!=='in_progress')return res.json({id:attempt.id,status:attempt.status,score:attempt.score,totalMarks:attempt.totalMarks});
  const assessment=await Assessment.findById(attempt.assessment).select('+questions');if(!assessment)throw fail(404,'Test not found.');
  // After the deadline only the previously saved answers can be graded.
  if(Date.now()<=+attempt.deadline && req.body.answers!==undefined)attempt.answers=grading.cleanAnswers(req.body.answers,assessment.questions);
  Object.assign(attempt,grading.scoreAttempt(assessment.questions,attempt.answers),{submittedAt:new Date()});await attempt.save();
  res.json({id:attempt.id,status:attempt.status,score:attempt.score,totalMarks:attempt.totalMarks});
}));
router.get('/tests/:id/results', requireStaff('reports.view'), wrap(async (req,res) => {
  const assessment=await Assessment.findById(objectId(req.params.id)).select('+questions');if(!assessment)throw fail(404,'Test not found.');
  const {page,size}=paging(req),filter={assessment:assessment.id,status:{$ne:'in_progress'}};
  const attempts=await Attempt.find(filter).select('+answers').populate('user','name email memberId classLevel section').sort({submittedAt:-1,_id:1}).skip((page-1)*size).limit(size).lean();
  res.json({title:assessment.title,questions:assessment.questions.map(q=>({...grading.publicQuestion(q),modelAnswer:q.modelAnswer,keyPoints:q.keyPoints})),attempts,total:await Attempt.countDocuments(filter),page,pages:Math.ceil(await Attempt.countDocuments(filter)/size)});
}));
router.patch('/attempts/:id/grade', requireStaff('reports.view'), wrap(async (req,res) => {
  const attempt=await Attempt.findOne({_id:objectId(req.params.id),status:{$ne:'in_progress'}}).select('+answers');if(!attempt)throw fail(404,'Submitted attempt not found.');
  if(!Array.isArray(req.body.grades)||req.body.grades.length>100)throw fail(400,'Invalid grading details.');
  const assessment=await Assessment.findById(attempt.assessment).select('+questions');if(!assessment)throw fail(404,'Test not found.');
  const seen=new Set();for(const grade of req.body.grades){const q=assessment.questions.find(q=>q.questionId===grade.questionId),stored=attempt.grades.find(g=>g.questionId===grade.questionId);if(!q||!stored||q.questionType==='mcq'||seen.has(grade.questionId)||!Number.isFinite(grade.marks)||grade.marks<0||grade.marks>q.marks)throw fail(400,'Written marks must be within each question maximum.');seen.add(grade.questionId);Object.assign(stored,{marks:Math.round(grade.marks*100)/100,reviewed:true,feedback:text(grade.feedback,2000),gradedBy:req.user.id});}
  attempt.markModified('grades');attempt.score=Math.round(attempt.grades.reduce((sum,g)=>sum+g.marks,0)*100)/100;attempt.status=attempt.grades.every(g=>g.reviewed)?'graded':'awaiting_review';await attempt.save();res.json({success:true});
}));
router.get('/attempts/:id/result', wrap(async (req,res) => {
  if(!require('../services/institutionFeatures').hasFeature(req,'assigned-tests'))throw fail(403,'Assigned tests are disabled for your account.');
  const attempt=await Attempt.findOne({_id:objectId(req.params.id),user:req.user.id,status:{$ne:'in_progress'}}).select('+answers').lean();
  if(!attempt)throw fail(404,'Submitted result not found.');
  const assessment=await Assessment.findById(attempt.assessment).select('+questions');
  if(!assessment)throw fail(404,'Test not found.');
  res.json({title:assessment.title,attempt,questions:assessment.questions.map(grading.publicQuestion)});
}));
module.exports = router;
