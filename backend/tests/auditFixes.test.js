// Integration checks use a separate disposable replica-set database. Never reads .env.
const {test}=require('node:test'),assert=require('node:assert/strict'),mongoose=require('mongoose'),express=require('express'),jwt=require('jsonwebtoken');
const access=require('../services/institutionAccess'),User=require('../models/User'),Institution=require('../models/Institution'),Student=require('../models/Student'),Subject=require('../models/Subject'),Question=require('../models/NavtaQuestion');
const uri=process.env.TEST_MONGODB_URI,enabled=!!uri&&/\/[^/?]*_test(?:\?|$)/.test(uri);
test('audited account, directory, faculty and library workflows',{skip:!enabled},async t=>{
  process.env.JWT_SECRET=require('node:crypto').randomBytes(32).toString('hex');
  await mongoose.connect(uri.replace(/\/[^/?]+(?=\?|$)/,'/navta_audit_fixes_test'));
  let server;const mail=require('../services/accountMail'),original={configured:mail.configured,send:mail.send},sent=[];
  try{
    await mongoose.connection.dropDatabase();await User.init();
    const owner=await access.system(()=>User.create({name:'Owner',email:'owner@example.test',password:'OriginalPassword9876',role:'admin',adminTier:'main'}));
    const [A,B]=await Institution.create([{name:'A',code:'AUDIT_A',createdBy:owner._id},{name:'B',code:'AUDIT_B',createdBy:owner._id}]);
    const [faculty,limited,student,otherClass,foreign,sub]=await access.system(()=>User.create([
      {name:'Faculty',email:'faculty@example.test',role:'teacher',institution:A._id,memberId:'F1'},
      {name:'Limited',email:'limited@example.test',role:'teacher',institution:A._id,memberId:'F2',featureAccess:['institute-notes']},
      {name:'Student',email:'student@example.test',role:'student',institution:A._id,memberId:'S1',classLevel:'Class 11',section:'A'},
      {name:'Other Class',email:'otherclass@example.test',role:'student',institution:A._id,memberId:'S2',classLevel:'Class 12',section:'A'},
      {name:'Foreign',email:'foreign@example.test',role:'student',institution:B._id,memberId:'S1',classLevel:'Class 11',section:'A'},
      {name:'Sub',email:'sub@example.test',role:'admin',permissions:['members.manage'],assignedInstitutions:[A._id]}
    ].map(row=>({...row,password:'OriginalPassword9876',isProfileComplete:true,isVerified:true}))));
    await access.system(()=>Student.create([{user:student._id,institution:A._id},{user:otherClass._id,institution:A._id},{user:foreign._id,institution:B._id},{user:faculty._id,institution:A._id,isFacultyLearner:true}]));
    const app=express();app.use(express.json());app.use((req,res,next)=>access.storage.run({institution:null},next));
    for(const [prefix,file]of[['auth','authRoutes'],['institutions','institutionRoutes'],['content','contentRoutes'],['teacher','teacherRoutes'],['admin','adminRoutes']])app.use('/api/'+prefix,require('../routes/'+file));
    server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));const base='http://127.0.0.1:'+server.address().port;
    async function token(user){const current=await access.system(()=>User.findById(user.id));return jwt.sign({id:user.id,v:current.sessionVersion||0},process.env.JWT_SECRET);}
    async function request(user,route,{method='GET',body,scope,rawToken}={}){const headers={};if(user||rawToken)headers.Authorization='Bearer '+(rawToken||await token(user));if(scope)headers['X-Navta-Institution']=scope;const form=body instanceof FormData;if(body&&!form)headers['Content-Type']='application/json';const response=await fetch(base+'/api'+route,{method,headers,body:form?body:body?JSON.stringify(body):undefined});const data=response.headers.get('content-type')?.includes('json')?await response.json():await response.arrayBuffer();return {status:response.status,data};}
    await t.test('profile persists while role, class, institute and feature grants cannot be self-edited',async()=>{
      assert.equal((await request(student,'/auth/profile',{method:'PATCH',body:{name:'Saved Student',stream:'Commerce'}})).status,200);
      const me=await request(student,'/auth/me');assert.equal(me.data.user.name,'Saved Student');assert.equal(me.data.profile.stream,'Commerce');
      for(const field of ['role','institution','classLevel','permissions','isVerified','featureAccess'])assert.equal((await request(student,'/auth/profile',{method:'PATCH',body:{name:'Hack',[field]:'admin'}})).status,400);
      assert.equal((await request(null,'/auth/profile',{method:'PATCH',body:{name:'No'}})).status,401);
      assert.equal((await request(sub,'/auth/profile',{method:'PATCH',body:{name:'Sub Renamed'},scope:A.id})).status,200);
    });
    await t.test('directory search is literal, scoped, filterable and class edits are canonical',async()=>{
      const scoped={scope:A.id};
      assert.equal((await request(owner,'/institutions/members?search=S1',scoped)).data.total,1);
      assert.equal((await request(owner,'/institutions/members?search=%5B',scoped)).data.total,0);
      assert.equal((await request(owner,'/institutions/members?role=faculty',scoped)).data.total,2);
      assert.equal((await request(owner,'/institutions/members?classLevel=Class%2012',scoped)).data.total,1);
      assert.equal((await request(student,'/institutions/members')).status,403);
      assert.equal((await request(faculty,'/institutions/members',{scope:B.id})).status,403);
      assert.equal((await request(owner,'/institutions/members/'+student.id,{...scoped,method:'PATCH',body:{classLevel:'11',section:'a'}})).status,200);
      const saved=await access.system(()=>User.findById(student.id));assert.equal(saved.classLevel,'Class 11');assert.equal(saved.section,'A');
      assert.equal((await request(owner,'/institutions/members/'+student.id,{...scoped,method:'PATCH',body:{classLevel:'Clas 11'}})).status,400);
      const activity=await access.system(()=>require('../models/AdminActivity').findOne({resource:'Institution member',resourceId:student._id}));assert(activity);assert.equal(activity.details.classLevel.after,'Class 11');
    });
    await t.test('student counts use account roles, excluding faculty learner profiles',async()=>{
      const result=await request(owner,'/admin/dashboard-stats');assert.equal(result.status,200);assert.equal(result.data.stats.studentsCount,3);
      const users=await request(owner,'/admin/users?role=all&page=1&limit=100');assert.equal(users.data.roleCounts.student,3);assert.equal(users.data.data.find(u=>u._id===owner.id).adminTier,'main');
    });
    let privateQuestion;
    await t.test('faculty questions enter the institute test bank and cannot alter shared questions',async()=>{
      const body={subject:'Physics',exam:'Boards',classLevel:'Class 11',chapter:'Units and Measurements',difficulty:'Easy',questionType:'mcq',responseFormat:'mcq',question:'A private question?',options:['A1','B1','C1','D1'],correctAnswer:0,explanation:'A1 is the answer.',maxMarks:2,workflowStatus:'published'};
      const created=await request(faculty,'/institutions/authoring/questions',{method:'POST',body});assert.equal(created.status,201,JSON.stringify(created.data));
      privateQuestion=await access.system(()=>Question.findOne({question:body.question}));assert.equal(String(privateQuestion.institution),A.id);
      const bank=await request(faculty,'/institutions/question-bank');assert(bank.data.questions.some(q=>q._id===privateQuestion.id));
      assert.equal((await request(limited,'/institutions/authoring/questions',{method:'POST',body})).status,403);
      assert.equal((await request(student,'/institutions/authoring/questions')).status,403);
      const shared=await access.system(()=>Question.create({...body,question:'Shared question'}));
      assert.equal((await request(faculty,'/institutions/authoring/questions/'+shared.id,{method:'PATCH',body:{changes:{question:'Hijack'}}})).status,404);
      assert.equal((await request(faculty,'/institutions/authoring/questions/'+privateQuestion.id,{method:'PATCH',body:{updatedAt:privateQuestion.updatedAt.toISOString(),version:privateQuestion.__v,changes:{question:'Edited private question'}}})).status,200);
      assert.equal((await request(foreign,'/institutions/authoring/questions')).status,403);
    });
    await t.test('upcoming test schedule uses real class-scoped assignments',async()=>{
      const body={title:'Real upcoming test',classLevel:'Class 11',section:'A',duration:10,opensAt:new Date(Date.now()+60000),closesAt:new Date(Date.now()+3600000),questionIds:[privateQuestion.id],marks:{[privateQuestion.id]:2}};
      assert.equal((await request(faculty,'/institutions/tests',{method:'POST',body})).status,201);
      assert((await request(student,'/institutions/upcoming')).data.activities.some(a=>a.title==='Real upcoming test'));
      assert.equal((await request(otherClass,'/institutions/upcoming')).data.activities.length,0);assert.equal((await request(foreign,'/institutions/upcoming')).data.activities.length,0);
    });
    let maths,mathematics;
    await t.test('subject aliases merge without deleting linked records',async()=>{
      [maths,mathematics]=await Subject.create([{name:'Maths',code:'M1'},{name:'Mathematics',code:'M2'}]);
      const Chapter=require('../models/Chapter');await access.system(()=>Chapter.create([{subject:maths._id,title:'Alias Chapter One',chapterNumber:1,classLevel:'Class 11',examination:'Boards'},{subject:mathematics._id,title:'Alias Chapter Two',chapterNumber:2,classLevel:'Class 11',examination:'Boards'}]));
      const subjects=await request(student,'/content/subjects');assert.equal(subjects.data.data.filter(s=>s.name==='Maths').length,1);assert.equal(subjects.data.data[0].subjectIds.length,2);
      const chapters=await request(student,'/content/subjects/'+maths.id+'/chapters');assert.equal(chapters.data.data.length,2);
      const master=await request(student,'/content/navta-subjects');assert.equal(master.data.data.filter(s=>s.name==='Maths').length,1);assert.equal(await Subject.countDocuments(),2);
    });
    await t.test('alias chapter notes stay accessible without mixing preparation or class',async()=>{
      const Chapter=require('../models/Chapter'),Note=require('../models/Note');
      const chapters=await access.system(()=>Chapter.create([{subject:maths._id,title:'Shared alias chapter',classLevel:'Class 11',examination:'Boards'},{subject:mathematics._id,title:'Shared alias chapter',classLevel:'Class 11',examination:'Boards'}]));
      await access.system(()=>Note.create([{chapter:chapters[0]._id,title:'Original Maths note',subjectName:'Maths',exam:'Boards',className:'Class 11'},{chapter:chapters[1]._id,title:'Legacy Mathematics note',subjectName:'Mathematics',exam:'Boards',className:'Class 11'},{chapter:chapters[0]._id,title:'Other preparation',subjectName:'Maths',exam:'JEE',className:'Class 11'},{chapter:chapters[0]._id,title:'Other class',subjectName:'Maths',exam:'Boards',className:'Class 12'}].map(row=>({...row,content:'Synthetic alias note.',uploadedBy:owner._id}))));
      const notes=await request(student,'/content/chapters/'+chapters[0].id+'/notes?className=Class%2011&exam=Boards&subjectName=Maths');
      assert.equal(notes.status,200);assert.equal(notes.data.data.length,2);assert(notes.data.data.every(note=>note.exam==='Boards'&&note.className==='Class 11'));
    });
    await t.test('faculty PDF upload and download enforce institute, class and feature access',async()=>{
      const pdf=Buffer.from('%PDF-1.4\nSynthetic QA PDF\n%%EOF');
      function form(buffer=pdf){const f=new FormData();for(const [key,value]of Object.entries({title:'Private QA Paper',subjectId:maths.id,examName:'Boards',year:'2026',classLevel:'Class 11',section:'A'}))f.set(key,value);f.set('file',new Blob([buffer],{type:'application/pdf'}),'qa.pdf');return f;}
      const created=await request(faculty,'/institutions/authoring/pyqs',{method:'POST',body:form()});assert.equal(created.status,201,JSON.stringify(created.data));
      const id=created.data.id,papers=await request(student,'/institutions/authoring/pyqs');assert.equal(papers.data.total,1);assert(!JSON.stringify(papers.data).includes('Synthetic QA PDF'));assert(!('data'in papers.data.papers[0].privateFile));
      const file=await request(student,'/institutions/authoring/pyqs/'+id+'/file');assert.equal(file.status,200);assert(Buffer.from(file.data).equals(pdf));
      for(const account of [otherClass,foreign,limited])assert([403,404].includes((await request(account,'/institutions/authoring/pyqs/'+id+'/file')).status));
      assert.equal((await request(null,'/institutions/authoring/pyqs/'+id+'/file')).status,401);
      assert.equal((await request(limited,'/institutions/authoring/pyqs',{method:'POST',body:form()})).status,403);
      assert.equal((await request(faculty,'/institutions/authoring/pyqs',{method:'POST',body:form(Buffer.from('not a PDF'))})).status,400);
    });
    await t.test('paper bank is paged, keeps accurate totals and isolates private records',async()=>{
      const records=Array.from({length:29},(_,i)=>({subject:'Physics',exam:'Boards',classLevel:'Class 11',chapter:'Units and Measurements',difficulty:'Easy',questionType:'mcq',question:'Paged '+i,options:['a','b','c','d'],correctAnswer:0,isActive:true,workflowStatus:'published'}));await access.system(()=>Question.insertMany(records));
      const first=await request(faculty,'/teacher/question-bank?page=1&limit=10'),second=await request(faculty,'/teacher/question-bank?page=2&limit=10');assert.equal(first.status,200);assert.equal(first.data.questions.length,10);assert(first.data.total>=30);assert.equal(new Set([...first.data.questions,...second.data.questions].map(q=>q._id)).size,20);
      assert.equal((await request(limited,'/teacher/question-bank?page=1')).status,403);
    });
    await t.test('NAVTA team admins work by module without institution assignment and cannot manage admins',async()=>{
      const team=await access.system(()=>User.create({name:'Team Admin',email:'team@example.test',password:'OriginalPassword9876',role:'admin',permissions:['members.manage','content.manage','questions.manage','tests.manage','reports.view']}));
      const empty=await access.system(()=>User.create({name:'No Work',email:'empty@example.test',password:'OriginalPassword9876',role:'admin'}));
      assert.equal(access.contextFor(team).system,true);
      const registry=await request(team,'/admin/users?role=all');assert.equal(registry.status,200);assert(registry.data.data.some(u=>u._id===foreign.id));assert(registry.data.data.every(u=>u.role!=='admin'));
      for(const target of [owner,team,sub]){
        assert.equal((await request(team,'/admin/users/'+target.id,{method:'PUT',body:{name:'Changed'}})).status,403);
        assert.equal((await request(team,'/admin/users/'+target.id,{method:'DELETE'})).status,403);
      }
      assert.equal((await request(team,'/admin/users/'+student.id,{method:'PUT',body:{role:'admin'}})).status,403);
      assert.equal((await request(team,'/admin/users/'+student.id,{method:'PUT',body:{permissions:access.PERMISSIONS}})).status,403);
      assert.equal((await request(team,'/institutions/subadmins/'+team.id,{method:'PATCH',body:{permissions:access.PERMISSIONS,assignedInstitutions:[]}})).status,403);
      assert.equal((await request(team,'/admin/questions')).status,200);
      assert.equal((await request(team,'/teacher/question-bank?limit=5')).status,200);
      assert.equal((await request(team,'/admin/dashboard-stats')).status,200);
      assert.equal((await request(empty,'/admin/users?role=all')).status,403);
      assert.equal((await request(empty,'/admin/dashboard-stats')).status,403);
      assert.equal((await request(empty,'/content/subjects')).status,403);
      assert.equal((await request(empty,'/institutions/workspace',{scope:A.id})).status,403);
      assert.equal((await request(team,'/admin/users/'+student.id,{method:'PUT',body:{name:'Team Managed Student'}})).status,200);
      const limitedTeam=await access.system(()=>User.create({name:'Questions Only',email:'questions-only@example.test',password:'OriginalPassword9876',role:'admin',permissions:['questions.manage']}));
      assert.equal((await request(limitedTeam,'/admin/questions')).status,200);
      for(const route of ['/admin/users?role=all','/admin/dashboard-stats','/teacher/question-bank','/content/chapters/'+new mongoose.Types.ObjectId()+'/notes'])assert.equal((await request(limitedTeam,route)).status,403);
      await access.system(()=>User.deleteMany({_id:{$in:[team._id,empty._id,limitedTeam._id]}}));
    });
    await t.test('Main-only sub-admin recovery revokes sessions without changing grants',async()=>{
      const old=await token(sub),grants=[...sub.permissions];assert.equal((await request(sub,'/institutions/subadmins/'+sub.id+'/password',{method:'PATCH',body:{password:'ReplacementPassword9876'}})).status,403);
      assert.equal((await request(owner,'/institutions/subadmins/'+sub.id+'/password',{method:'PATCH',body:{password:'ReplacementPassword9876'}})).status,200);
      const saved=await access.system(()=>User.findById(sub.id).select('+password'));assert(await saved.matchPassword('ReplacementPassword9876'));assert.equal(saved.mustChangePassword,true);assert.deepEqual([...saved.permissions],grants);assert.equal((await request(null,'/auth/me',{rawToken:old})).status,401);
    });
    await t.test('unconfigured mail gives an honest service state and does not verify accounts',async()=>{
      mail.configured=()=>false;assert.equal((await request(null,'/auth/account-services')).data.emailDelivery,false);
      assert.equal((await request(null,'/auth/request-reset',{method:'POST',body:{email:student.email}})).status,503);
      assert.equal((await request(student,'/auth/verify-email',{method:'POST',body:{}})).status,503);
      assert.equal((await access.system(()=>User.findById(student.id))).emailVerifiedAt,null);
    });
    mail.configured=()=>true;mail.send=async(email,purpose,token)=>{sent.push({email,purpose,token});};
    await t.test('verification requires an emailed token, rejects the wrong purpose and cannot be replayed',async()=>{
      const result=await request(student,'/auth/verify-email',{method:'POST',body:{}});assert.equal(result.status,202);assert.equal((await access.system(()=>User.findById(student.id))).emailVerifiedAt,null);
      const link=sent.at(-1);assert(!JSON.stringify(result.data).includes(link.token));
      assert.equal((await request(null,'/auth/confirm-account-action',{method:'POST',body:{token:link.token,purpose:'reset',password:'NewPasswordForQA9876'}})).status,400);
      assert.equal((await request(null,'/auth/confirm-account-action',{method:'POST',body:{token:link.token,purpose:'verify'}})).status,200);
      assert((await access.system(()=>User.findById(student.id))).emailVerifiedAt);
      assert.equal((await request(null,'/auth/confirm-account-action',{method:'POST',body:{token:link.token,purpose:'verify'}})).status,400);
    });
    await t.test('reset tokens expire and concurrent consumption changes a password once',async()=>{
      await request(null,'/auth/request-reset',{method:'POST',body:{email:foreign.email}});const expired=sent.at(-1);
      await mongoose.model('AccountChallenge').updateOne({user:foreign._id},{$set:{expiresAt:new Date(Date.now()-1000)}});
      assert.equal((await request(null,'/auth/confirm-account-action',{method:'POST',body:{token:expired.token,purpose:'reset',password:'NewPasswordForQA9876'}})).status,400);
      const old=await token(foreign);await request(null,'/auth/request-reset',{method:'POST',body:{email:foreign.email}});const link=sent.at(-1);
      const results=await Promise.all([1,2].map(()=>request(null,'/auth/confirm-account-action',{method:'POST',body:{token:link.token,purpose:'reset',password:'NewPasswordForQA9876'}})));
      assert.deepEqual(results.map(r=>r.status).sort(),[200,400]);assert.equal((await request(null,'/auth/me',{rawToken:old})).status,401);
      const saved=await access.system(()=>User.findById(foreign.id).select('+password'));assert(await saved.matchPassword('NewPasswordForQA9876'));assert.equal(saved.sessionVersion,1);
    });
    await t.test('unknown addresses and SMTP failures do not reveal registered emails; requests are limited',async()=>{
      await mongoose.model('AccountMailRate').deleteMany({});mail.send=async()=>{throw Object.assign(new Error('Test-only delivery failure'),{code:'QA_MAIL_FAILURE'});};
      const known=await request(null,'/auth/request-reset',{method:'POST',body:{email:faculty.email}}),unknown=await request(null,'/auth/request-reset',{method:'POST',body:{email:'unknown@example.test'}});assert.equal(known.status,202);assert.equal(unknown.status,202);assert.deepEqual(known.data,unknown.data);
      for(let i=0;i<4;i++)assert.equal((await request(null,'/auth/request-reset',{method:'POST',body:{email:'unknown@example.test'}})).status,202);
      assert.equal((await request(null,'/auth/request-reset',{method:'POST',body:{email:'unknown@example.test'}})).status,429);
    });
  }finally{mail.configured=original.configured;mail.send=original.send;if(server)await new Promise(resolve=>server.close(resolve));await mongoose.connection.dropDatabase();await mongoose.disconnect();}
});
