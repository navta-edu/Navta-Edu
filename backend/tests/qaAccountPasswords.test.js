// Uses only an explicitly supplied isolated replica-set database; never loads .env.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const mongoose=require('mongoose');
const express=require('express');
const jwt=require('jsonwebtoken');
const access=require('../services/institutionAccess');
const User=require('../models/User'),Institution=require('../models/Institution');
const uri=process.env.TEST_MONGODB_URI;
const enabled=!!uri && /\/[^/?]*_test(?:\?|$)/.test(uri);

test('QA password reset is Main-only, atomic, and limited to the fixed synthetic identities',{skip:!enabled},async()=>{
  process.env.JWT_SECRET=require('node:crypto').randomBytes(32).toString('hex');
  // Separate database so this suite can run alongside the institution suite.
  await mongoose.connect(uri.replace(/\/[^/?]+(?=\?|$)/,'/navta_qa_passwords_test'));
  let server;
  try {
    await mongoose.connection.dropDatabase();
    const [owner,sub,real]=await access.system(()=>User.create([
      {name:'Owner',email:'owner@example.test',password:'OriginalOnly9876',role:'admin',adminTier:'main'},
      {name:'Sub',email:'sub@example.test',password:'OriginalOnly9876',role:'admin'},
      {name:'Real',email:'real@example.test',password:'OriginalOnly9876',role:'student'}
    ]));
    const A=await Institution.create({code:'NAVTA_QA_A',name:'QA A',createdBy:owner._id});
    const B=await Institution.create({code:'NAVTA_QA_B',name:'QA B',createdBy:owner._id});
    const specs=[
      ['6b10ff09d146036ab8f5cc5f','test.faculty.a@navta.test','teacher',A],
      ['6b10ff09d146036ab8f5cc62','test.student.a@navta.test','student',A],
      ['6b10ff09d146036ab8f5cc63','test.student.a12@navta.test','student',A],
      ['6b10ff09d146036ab8f5cc60','test.faculty.limited@navta.test','teacher',A],
      ['6b10ff09d146036ab8f5cc61','test.faculty.b@navta.test','teacher',B],
      ['6b10ff09d146036ab8f5cc64','test.student.b@navta.test','student',B],
      ['6b10ff0ad146036ab8f5cc93','test.subadmin@navta.test','admin',A]
    ];
    await access.system(()=>User.create(specs.map(([id,email,role,institute],i)=>({_id:id,name:'QA '+i,email,role,password:'OriginalOnly9876',memberId:'QA'+i,institution:role==='admin'?null:institute._id,assignedInstitutions:role==='admin'?[institute._id]:[],mustChangePassword:true}))));
    const app=express();app.use(express.json());app.use((req,res,next)=>access.storage.run({institution:null},next));
    app.use('/api/institutions',require('../routes/institutionRoutes'));
    app.use('/api/auth',require('../routes/authRoutes'));
    server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
    const base='http://127.0.0.1:'+server.address().port;
    const token=user=>jwt.sign({id:user.id,v:user.sessionVersion||0},process.env.JWT_SECRET);
    async function request(user,path,body){
      const headers={'Content-Type':'application/json'};if(user)headers.Authorization='Bearer '+token(user);
      const response=await fetch(base+path,{method:'POST',headers,body:JSON.stringify(body)});
      return {status:response.status,body:await response.json()};
    }
    const route='/api/institutions/testing-accounts/password';
    assert.equal((await request(null,route,{password:'password123'})).status,401);
    assert.equal((await request(sub,route,{password:'password123'})).status,403);
    assert.equal((await request(real,route,{password:'password123'})).status,403);
    assert.equal((await request(owner,route,{password:'short'})).status,400);
    assert.equal((await request(owner,route,{password:'password123',ids:[real.id]})).status,400);
    // A repurposed identity prevents the entire batch from being changed.
    await access.system(()=>User.updateOne({_id:specs[6][0]},{$set:{assignedInstitutions:[B._id]}}));
    assert.equal((await request(owner,route,{password:'password123'})).status,409);
    assert.equal(await access.system(()=>User.countDocuments({sessionVersion:{$gt:0}})),0);
    await access.system(()=>User.updateOne({_id:specs[6][0]},{$set:{assignedInstitutions:[A._id]}}));
    const oldToken=jwt.sign({id:specs[0][0],v:0},process.env.JWT_SECRET);
    const reset=await request(owner,route,{password:'password123'});
    assert.equal(reset.status,200,JSON.stringify(reset.body));assert.equal(reset.body.count,7);
    for(const [id,email] of specs){
      const user=await access.system(()=>User.findById(id).select('+password'));
      assert(await user.matchPassword('password123'));assert(!(await user.matchPassword('OriginalOnly9876')));
      assert.notEqual(user.password,'password123');assert.equal(user.mustChangePassword,false);assert.equal(user.sessionVersion,1);
      const login=await request(null,'/api/auth/login',{email,password:'password123'});
      assert.equal(login.status,200,JSON.stringify(login.body));assert.equal(login.body.user.mustChangePassword,false);
    }
    assert.equal((await fetch(base+'/api/auth/me',{headers:{Authorization:'Bearer '+oldToken}})).status,401);
    for(const account of [owner,sub,real]){
      const user=await access.system(()=>User.findById(account.id).select('+password'));
      assert(await user.matchPassword('OriginalOnly9876'));assert.equal(user.sessionVersion,0);
    }
    // Ordinary member reset validation still requires the original 12 characters.
    const response=await fetch(base+'/api/institutions/members/'+specs[0][0],{method:'PATCH',headers:{Authorization:'Bearer '+token(owner),'Content-Type':'application/json','X-Navta-Institution':A.id},body:JSON.stringify({password:'password123'})});
    assert.equal(response.status,400);
  } finally {
    if(server)await new Promise(resolve=>server.close(resolve));
    await mongoose.connection.dropDatabase();await mongoose.disconnect();
  }
});
