// Integration: TEST_MONGODB_URI must point to an isolated replica set database ending in _test.
// Run: node --test tests/institutions.test.js (never loads the production .env).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const express = require('express');
const jwt = require('jsonwebtoken');
const { randomBytes } = require('node:crypto');
const access = require('../services/institutionAccess');
const workbook = require('../services/institutionWorkbook');
const grading = require('../services/institutionAssessment');
const ExcelJS = require('exceljs');
const uri=process.env.TEST_MONGODB_URI;
const enabled=!!uri && /\/[^/?]*_test(?:\?|$)/.test(uri);
let server,base,owner,sub,A,B,teacherA,teacherB,studentA,studentB,question,shortQuestion,tenantQuestion,registryBuffer,initialPassword;
const User=require('../models/User'),Institution=require('../models/Institution'),Question=require('../models/NavtaQuestion'),Result=require('../models/Result'),Attempt=require('../models/InstitutionAttempt');
function token(user){return jwt.sign({id:String(user._id),v:user.sessionVersion||0},process.env.JWT_SECRET,{algorithm:'HS256'});}
async function request(user,path,method='GET',body,scope){
  const headers={};if(user)headers.Authorization='Bearer '+token(user);if(scope)headers['X-Navta-Institution']=String(scope);
  let data=body;if(body && !(body instanceof FormData)){headers['Content-Type']='application/json';data=JSON.stringify(body);}
  const response=await fetch(base+path,{method,headers,body:data});const content=await response.text();let parsed;try{parsed=JSON.parse(content);}catch{parsed=content;}
  return {status:response.status,body:parsed};
}
before(async()=>{
  if(!enabled)return;
  process.env.JWT_SECRET=randomBytes(32).toString('hex');
  await mongoose.connect(uri);
  await mongoose.connection.dropDatabase();
  await access.system(async()=>{
    owner=await User.create({name:'Main Admin',email:'admin@navta.com',password:'LocalMainOnly9876',role:'admin',isProfileComplete:true});
    sub=await User.create({name:'Sub Admin',email:'sub@example.test',password:'LocalSubOnly9876',role:'admin',isProfileComplete:true});
  });
  await access.bootstrapMainAdmin();owner=await access.system(()=>User.findById(owner.id));
  const app=express();app.use(express.json({limit:'1mb'}));app.use((req,res,next)=>access.storage.run({institution:null},next));
  app.use('/api/auth',require('../routes/authRoutes'));
  app.use('/api/institutions',require('../routes/institutionRoutes'));
  app.use('/api/admin',require('../routes/adminRoutes'));
  app.use('/api/content',require('../routes/contentRoutes'));
  app.use('/api/teacher',require('../routes/teacherRoutes'));
  app.use('/api/navta-test',require('../routes/navtaTestRoutes'));
  app.use((err,req,res,next)=>res.status(err.statusCode||500).json({message:err.message}));
  server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));base='http://127.0.0.1:'+server.address().port;
  const book=new ExcelJS.Workbook();await book.xlsx.load(await workbook.template());
  book.getWorksheet('Institutions').addRows([['INST_A','Institution A','Delhi','','',''],['INST_B','Institution B','Pune','','','']]);
  initialPassword='LocalMembersOnly9876';
  book.getWorksheet('Teachers').addRows([['INST_A','Teacher A','teacher.a@example.test',initialPassword,'T1','Physics'],['INST_B','Teacher B','teacher.b@example.test',initialPassword,'T1','Physics']]);
  book.getWorksheet('Students').addRows([['INST_A','Student A','student.a@example.test',initialPassword,'S1','Class 11','A'],['INST_B','Student B','student.b@example.test',initialPassword,'S1','Class 11','A']]);
  registryBuffer=Buffer.from(await book.xlsx.writeBuffer());
});
after(async()=>{if(!enabled)return;if(server)await new Promise(resolve=>server.close(resolve));await mongoose.connection.dropDatabase();await mongoose.disconnect();});

test('answer serialization never exposes answer keys, rubrics or explanation',()=>{
  const safe=grading.publicQuestion({questionId:'one',question:'Question',questionType:'mcq',correctAnswer:2,correctAnswers:[2],numericAnswer:{value:7},modelAnswer:'SECRET',keyPoints:['SECRET'],evaluationInstructions:'SECRET',explanation:'SECRET',questionImages:[{url:'https://example.test/diagram.png'}]});
  assert(!JSON.stringify(safe).includes('SECRET'));assert(!('correctAnswer'in safe));assert.equal(safe.questionImages.length,1);
});
test('objective scoring and written review cannot accept client-supplied grades',()=>{
  const result=grading.scoreAttempt([{questionId:'q1',questionType:'mcq',answerMode:'single',correctAnswer:1,marks:3},{questionId:'q2',questionType:'short',marks:5}],[{questionId:'q1',selectedAnswer:1,marks:99},{questionId:'q2',textAnswer:'My explanation',marks:99}]);
  assert.equal(result.score,3);assert.equal(result.status,'awaiting_review');assert.throws(()=>grading.cleanAnswers([{questionId:'q1'},{questionId:'q1'}],[{questionId:'q1'}]));
});
test('Excel template, empty workbook, formulas and duplicate identities are validated',async()=>{
  const book=new ExcelJS.Workbook();await book.xlsx.load(await workbook.template());
  assert((await workbook.parseWorkbook(Buffer.from(await book.xlsx.writeBuffer()))).errors.some(e=>e.includes('empty')));
  book.getWorksheet('Institutions').addRow(['TEST_X','Example','','','','']);
  book.getWorksheet('Students').addRow(['TEST_X','One','one@example.test','SecureInitial123','S1','Class 11','A']);
  book.getWorksheet('Students').addRow(['TEST_X','Two','one@example.test','SecureInitial123','S1','Class 11','A']);
  book.getWorksheet('Teachers').addRow(['TEST_X',{formula:'1+1'},'two@example.test','SecureInitial123','T1','Physics']);
  const plan=await workbook.parseWorkbook(Buffer.from(await book.xlsx.writeBuffer()));
  assert(plan.errors.some(e=>e.includes('duplicate email')));assert(plan.errors.some(e=>e.includes('member ID')));assert(plan.errors.some(e=>e.includes('plain values')));assert.throws(()=>workbook.checkArchive(Buffer.from('not an Excel workbook')));
});

test('registry import, tenant security and institution assessment lifecycle', {skip:!enabled},async t=>{
  const registry=require('../services/institutionRegistry');
  await t.test('there is exactly one owner; public enrollment and sub-admin self-grants are denied',async()=>{
    await access.bootstrapMainAdmin();assert.equal(await access.system(()=>User.countDocuments({adminTier:'main'})),1);
    await assert.rejects(access.system(()=>User.create({name:'Second',email:'second@example.test',password:'SecureInitial123',role:'admin',adminTier:'main'})),e=>e.code===11000);
    assert.equal((await request(null,'/api/auth/register','POST',{name:'Intruder',email:'x@example.test',password:'SecureInitial123',role:'student',classLevel:'Class 11',institution:'INST_A'})).status,403);
    assert.equal((await request(null,'/api/institutions/registry')).status,401);
    assert.equal((await request(sub,'/api/institutions/registry','POST',{code:'HACK',name:'No'})).status,403);
    assert.equal((await request(sub,'/api/institutions/subadmins/'+sub.id,'PATCH',{permissions:access.PERMISSIONS,assignedInstitutions:[]})).status,403);
    assert.equal((await request(sub,'/api/auth/portal-test','POST',{role:'student'})).status,403);
  });
  await t.test('preview is read-only and import is atomic and retry-safe',async()=>{
    const before=await access.system(()=>User.countDocuments());const plan=await registry.validate(registryBuffer);
    assert.deepEqual(plan.errors,[]);assert.equal(await access.system(()=>User.countDocuments()),before);assert(!JSON.stringify(registry.preview(plan)).includes(initialPassword));
    await assert.rejects(registry.importWorkbook(registryBuffer,'changed',owner.id),/file changed/);
    const result=await registry.importWorkbook(registryBuffer,plan.fingerprint,owner.id);assert.equal(result.students,2);assert.equal(result.teachers,2);
    assert((await registry.importWorkbook(registryBuffer,plan.fingerprint,owner.id)).alreadyImported);
    assert.equal(await access.system(()=>User.countDocuments()),before+4);
    A=await Institution.findOne({code:'INST_A'});B=await Institution.findOne({code:'INST_B'});
    [teacherA,teacherB,studentA,studentB]=await access.system(()=>Promise.all(['teacher.a','teacher.b','student.a','student.b'].map(prefix=>User.findOne({email:prefix+'@example.test'}))));
    const persisted=await access.system(()=>User.findById(studentA.id).select('+password'));assert(persisted.password.startsWith('$2'));assert.notEqual(persisted.password,initialPassword);
  });
  await t.test('initial passwords gate every feature and managed account roles/class cannot be escalated',async()=>{
    assert.equal((await request(studentA,'/api/institutions/workspace')).status,403);
    for(const account of [teacherA,teacherB,studentA,studentB]){assert.equal((await request(account,'/api/auth/change-password','POST',{currentPassword:initialPassword,newPassword:'ChangedForTests9876'})).status,200);account.sessionVersion=1;}
    const revoked=jwt.sign({id:studentA.id,v:0},process.env.JWT_SECRET,{algorithm:'HS256'});
    assert.equal((await fetch(base+'/api/auth/me',{headers:{Authorization:'Bearer '+revoked}})).status,401);
    assert.equal((await request(studentA,'/api/auth/complete-profile','PUT',{role:'teacher'})).status,403);
    assert.equal((await request(studentA,'/api/auth/complete-profile','PUT',{classLevel:'Class 12'})).status,403);
    const login=await request(null,'/api/auth/login','POST',{email:studentA.email,password:'ChangedForTests9876',classLevel:'Class 12'});assert.equal(login.status,200);assert.equal(login.body.user.classLevel,'Class 11');assert.equal(String(login.body.user.institution),A.id);
  });
  await t.test('existing mixed-case email logins still work and cannot be duplicated by registry import',async()=>{
    await access.system(()=>User.create({name:'Legacy Educator',email:'Legacy@example.test',password:'SecureInitial123',role:'teacher'}));
    assert.equal((await request(null,'/api/auth/login','POST',{email:'Legacy@example.test',password:'SecureInitial123'})).status,200);
    const book=new ExcelJS.Workbook();await book.xlsx.load(await workbook.template());
    book.getWorksheet('Teachers').addRow(['INST_A','Duplicate','legacy@example.test','SecureInitial123','OTHER','Physics']);
    const plan=await registry.validate(Buffer.from(await book.xlsx.writeBuffer()));assert(plan.errors.some(e=>e.includes('already registered')));
  });
  await t.test('tenant hooks isolate find, count, aggregate, writes, population and forged headers',async()=>{
    const scope=access.contextFor(teacherA);
    await access.storage.run(scope,async()=>{
      const members=await User.find().lean();assert.equal(members.length,2);assert(members.every(u=>String(u.institution)===A.id));
      assert.equal(await User.countDocuments(),2);assert.equal((await User.aggregate([{$count:'count'}]))[0].count,2);
      assert.equal(await User.findById(studentB.id),null);assert.equal((await User.updateOne({_id:studentB.id},{$set:{name:'HACK'}})).matchedCount,0);
      await assert.rejects(User.create({name:'Forged',email:'forged@example.test',password:'SecureInitial123',institution:B.id}),/Institution access denied/);
      await assert.rejects(User.updateMany({},{$set:{institution:B.id}}),/membership cannot/);
      assert.equal(await User.findOne({$or:[{institution:B.id},{_id:studentB.id}]}),null);
    });
    assert.equal((await request(teacherA,'/api/institutions/members','GET',undefined,B.id)).status,403);
    const members=await request(teacherA,'/api/institutions/members');assert.equal(members.status,200);assert.equal(members.body.members.length,2);assert(members.body.members.every(u=>!u.email.includes('.b@')));
    assert.equal((await request(studentA,'/api/institutions/members')).status,403);
    assert.equal((await request(teacherA,'/api/institutions/members/'+studentB.id,'PATCH',{name:'HACK'})).status,403);
    const parallel=await Promise.all(Array.from({length:12},(_,index)=>request(index%2?teacherA:teacherB,'/api/institutions/members')));
    parallel.forEach((response,index)=>{assert.equal(response.status,200);assert(response.body.members.every(u=>u.email.includes(index%2?'.a@':'.b@')));});
  });
  await t.test('Main Admin grants are effective immediately and cannot reach unassigned institutions',async()=>{
    assert.equal((await request(sub,'/api/institutions/performance','GET',undefined,A.id)).status,403);
    assert.equal((await request(owner,'/api/institutions/subadmins/'+sub.id,'PATCH',{permissions:['members.manage','tests.manage','reports.view'],assignedInstitutions:[A.id]})).status,200);
    assert.equal((await request(sub,'/api/institutions/members','GET',undefined,A.id)).status,200);
    assert.equal((await request(sub,'/api/institutions/members','GET',undefined,B.id)).status,403);
    assert.equal((await request(sub,'/api/admin/users','POST',{name:'X',email:'x@example.test',password:'SecureInitial123',role:'admin'},A.id)).status,403);
    assert.equal((await request(sub,'/api/institutions/members/'+studentB.id,'PATCH',{name:'HACK'},A.id)).status,404);
  });
  await t.test('bank and paper builder share platform questions while isolating institution questions',async()=>{
    const fields={subject:'Physics',exam:'Boards',classLevel:'Class 11',chapter:'Units and Measurements',difficulty:'Easy',questionType:'mcq',question:'2 + 2 = ?',options:['3','4','5','6'],correctAnswer:1,isActive:true,workflowStatus:'published'};
    [question,shortQuestion,tenantQuestion]=await access.system(()=>Promise.all([Question.create(fields),Question.create({...fields,questionType:'short',responseFormat:'short',question:'Explain measurement uncertainty.',options:[],modelAnswer:'All measurements have uncertainty.',keyPoints:['Uncertainty'],maxMarks:5}),Question.create({...fields,institution:B.id,question:'Private question B'})]));
    const bank=await request(teacherA,'/api/institutions/question-bank');assert.equal(bank.status,200);assert(bank.body.questions.some(q=>String(q._id)===question.id));assert(!bank.body.questions.some(q=>String(q._id)===tenantQuestion.id));assert(!JSON.stringify(bank.body).includes('correctAnswer'));
    const paper=await request(teacherA,'/api/teacher/question-bank');assert.equal(paper.status,200);assert(!JSON.stringify(paper.body).includes('Private question B'));
    // A granted sub-admin cannot trigger image or deletion side effects on shared or foreign questions.
    await request(owner,'/api/institutions/subadmins/'+sub.id,'PATCH',{permissions:['questions.manage','members.manage','tests.manage','reports.view'],assignedInstitutions:[A.id]});
    assert.equal((await request(sub,'/api/navta-test/questions/'+question.id,'DELETE',undefined,A.id)).status,404);
    assert.equal((await request(sub,'/api/navta-test/questions/'+tenantQuestion.id,'DELETE',undefined,A.id)).status,404);
  });
  let testA,attemptId;
  await t.test('scheduled class tests hide solutions and reject foreign IDs',async()=>{
    const input={title:'Physics Test',classLevel:'Class 11',section:'A',duration:20,opensAt:new Date(Date.now()-60000),closesAt:new Date(Date.now()+3600000),questionIds:[question.id,shortQuestion.id],marks:{[question.id]:3,[shortQuestion.id]:5}};
    assert.equal((await request(teacherA,'/api/institutions/tests','POST',{...input,questionIds:[tenantQuestion.id]})).status,400);
    const created=await request(teacherA,'/api/institutions/tests','POST',input);assert.equal(created.status,201,JSON.stringify(created.body));testA=created.body.id;
    assert.equal((await request(studentB,'/api/institutions/tests/'+testA+'/start','POST',{})).status,404);
    assert.equal((await request(teacherB,'/api/institutions/tests/'+testA+'/results')).status,404);
    assert.equal((await request(studentA,'/api/institutions/tests/'+testA+'/results')).status,403);
    const started=await request(studentA,'/api/institutions/tests/'+testA+'/start','POST',{});assert.equal(started.status,200);attemptId=started.body.attempt.id;
    assert(!JSON.stringify(started.body).includes('modelAnswer'));assert(!JSON.stringify(started.body).includes('correctAnswer'));assert(!JSON.stringify(started.body).includes('All measurements have uncertainty'));
    assert.equal((await request(studentA,'/api/institutions/tests/'+testA+'/start','POST',{})).body.attempt.id,attemptId);
    assert.equal((await request(studentB,'/api/institutions/attempts/'+attemptId+'/answers','PUT',{answers:[]})).status,404);
  });
  await t.test('server scoring, idempotent submission and teacher review persist institution results',async()=>{
    const answers=[{questionId:question.id,selectedAnswer:1},{questionId:shortQuestion.id,textAnswer:'Some error is always present.'}];
    assert.equal((await request(studentA,'/api/institutions/attempts/'+attemptId+'/answers','PUT',{answers})).status,200);
    const submitted=await request(studentA,'/api/institutions/attempts/'+attemptId+'/submit','POST',{answers,score:999});assert.equal(submitted.status,200);assert.equal(submitted.body.score,3);assert.equal(submitted.body.status,'awaiting_review');
    assert.equal((await request(studentA,'/api/institutions/attempts/'+attemptId+'/submit','POST',{answers:[]})).body.score,3);
    assert.equal((await request(teacherB,'/api/institutions/attempts/'+attemptId+'/grade','PATCH',{grades:[{questionId:shortQuestion.id,marks:5}]})).status,404);
    assert.equal((await request(studentA,'/api/institutions/attempts/'+attemptId+'/grade','PATCH',{grades:[{questionId:shortQuestion.id,marks:5}]})).status,403);
    assert.equal((await request(teacherA,'/api/institutions/attempts/'+attemptId+'/grade','PATCH',{grades:[{questionId:shortQuestion.id,marks:9}]})).status,400);
    assert.equal((await request(teacherA,'/api/institutions/attempts/'+attemptId+'/grade','PATCH',{grades:[{questionId:shortQuestion.id,marks:4,feedback:'Good explanation.'}]})).status,200);
    const performance=await request(teacherA,'/api/institutions/performance');assert.equal(performance.status,200);assert.equal(performance.body.students[0].average,88);assert.equal(performance.body.students[0].pendingReview,0);
    const ownReview=await request(studentA,'/api/institutions/attempts/'+attemptId+'/result');assert.equal(ownReview.status,200);assert(!JSON.stringify(ownReview.body).includes('modelAnswer'));assert(JSON.stringify(ownReview.body).includes('Good explanation.'));
    assert.equal((await request(studentB,'/api/institutions/attempts/'+attemptId+'/result')).status,404);
  });
  await t.test('announcements are private to institution and selected class',async()=>{
    assert.equal((await request(teacherA,'/api/institutions/announcements','POST',{title:'Private A notice',message:'Test tomorrow',classLevel:'Class 11',section:'A'})).status,201);
    assert((await request(studentA,'/api/institutions/workspace')).body.announcements.some(a=>a.title==='Private A notice'));
    assert(!(await request(studentB,'/api/institutions/workspace')).body.announcements.some(a=>a.title==='Private A notice'));
    assert.equal((await request(studentA,'/api/institutions/announcements','POST',{title:'HACK',message:'HACK'})).status,403);
  });
  await t.test('a failed member write rolls back the entire workbook, including new institutions',async()=>{
    const book=new ExcelJS.Workbook();await book.xlsx.load(await workbook.template());
    book.getWorksheet('Institutions').addRow(['ROLLBACK','Rollback School','','','','']);
    book.getWorksheet('Students').addRow(['ROLLBACK','Rollback Student','rollback@example.test','SecureInitial123','R1','Class 11','A']);
    const buffer=Buffer.from(await book.xlsx.writeBuffer()),plan=await registry.validate(buffer);
    assert.deepEqual(plan.errors,[]);
    const Student=require('../models/Student'),insert=Student.insertMany;
    Student.insertMany=async()=>{throw new Error('Simulated test-only profile write failure');};
    try{await assert.rejects(registry.importWorkbook(buffer,plan.fingerprint,owner.id),/Simulated/);}finally{Student.insertMany=insert;}
    assert.equal(await Institution.countDocuments({code:'ROLLBACK'}),0);assert.equal(await access.system(()=>User.countDocuments({email:'rollback@example.test'})),0);
    const result=await registry.importWorkbook(buffer,plan.fingerprint,owner.id);assert.equal(result.students,1);
  });
  await t.test('deadline prevents answer changes, revoked grants and suspension block access',async()=>{
    await access.system(()=>Attempt.updateOne({_id:attemptId},{$set:{status:'in_progress',deadline:new Date(Date.now()-1000)}}));
    assert.equal((await request(studentA,'/api/institutions/attempts/'+attemptId+'/answers','PUT',{answers:[]})).status,409);
    const expired=await request(studentA,'/api/institutions/attempts/'+attemptId+'/submit','POST',{answers:[]});assert.equal(expired.body.score,3);
    await request(owner,'/api/institutions/subadmins/'+sub.id,'PATCH',{permissions:[],assignedInstitutions:[]});assert.equal((await request(sub,'/api/institutions/performance','GET',undefined,A.id)).status,403);
    await request(owner,'/api/institutions/registry/'+A.id,'PATCH',{status:'suspended'});assert.equal((await request(studentA,'/api/institutions/workspace')).status,403);
    assert.equal((await request(owner,'/api/institutions/registry','GET',undefined,A.id)).status,200);
  });
});
