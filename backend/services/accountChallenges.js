const crypto=require('node:crypto');
const mongoose=require('mongoose');
const access=require('./institutionAccess');
const User=require('../models/User');
const mail=require('./accountMail');
const schema=new mongoose.Schema({tokenHash:{type:String,unique:true,required:true},user:{type:mongoose.Schema.Types.ObjectId,required:true},email:String,purpose:{type:String,enum:['reset','verify']},version:Number,expiresAt:Date});
schema.index({expiresAt:1},{expireAfterSeconds:0});
const Challenge=mongoose.models.AccountChallenge||mongoose.model('AccountChallenge',schema);
const rateSchema=new mongoose.Schema({key:{type:String,unique:true},count:Number,expiresAt:Date});
rateSchema.index({expiresAt:1},{expireAfterSeconds:0});
const Rate=mongoose.models.AccountMailRate||mongoose.model('AccountMailRate',rateSchema);
const fail=(statusCode,message)=>Object.assign(new Error(message),{statusCode});
const hash=text=>crypto.createHash('sha256').update(text).digest('hex');
const generic='Check your inbox and spam folder for an account link. If no email arrives, contact your administrator.';
async function request(email,purpose,ip){
  if(!mail.configured())throw fail(503,'Email delivery is not configured. Contact your administrator for account recovery.');
  email=typeof email==='string'?email.trim().toLowerCase():'';
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254)throw fail(400,'Enter a valid email address.');
  await Promise.all([Rate.init(),Challenge.init()]);
  const hour=Math.floor(Date.now()/3600000);
  for(const [subject,limit] of [[email,5],[ip||'unknown',20]]){
    const rate=await Rate.findOneAndUpdate({key:hash(purpose+':'+subject+':'+hour)},{$inc:{count:1},$setOnInsert:{expiresAt:new Date((hour+2)*3600000)}},{upsert:true,new:true});
    if(rate.count>limit)throw fail(429,'Too many requests. Please try again later.');
  }
  return access.system(async()=>{
    const user=await User.findOne({email}).collation({locale:'en',strength:2});
    if(!user||user.portalTestOwner||user.isActive===false||purpose==='verify'&&user.emailVerifiedAt)return generic;
    const raw=crypto.randomBytes(32).toString('hex');
    const challenge=await Challenge.create({tokenHash:hash(raw),user:user._id,email:user.email,purpose,version:user.sessionVersion||0,expiresAt:new Date(Date.now()+30*60000)});
    try{await mail.send(user.email,purpose,raw);}catch(error){await Challenge.deleteOne({_id:challenge._id});console.error('Account mail delivery failed:',error.code||error.name);}
    return generic;
  });
}
async function consume({token,purpose,password}){
  if(!['reset','verify'].includes(purpose)||typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token))throw fail(400,'This account link is invalid or expired. Request a new one.');
  if(purpose==='reset'&&(typeof password!=='string'||password.length<12||Buffer.byteLength(password)>72))throw fail(400,'Use a password with at least 12 characters and at most 72 UTF-8 bytes.');
  return access.system(()=>User.db.transaction(async session=>{
    const challenge=await Challenge.findOneAndDelete({tokenHash:hash(token),purpose,expiresAt:{$gt:new Date()}},{session});
    if(!challenge)throw fail(400,'This account link is invalid or expired. Request a new one.');
    const user=await User.findById(challenge.user).session(session);
    if(!user||user.portalTestOwner||user.isActive===false||user.email!==challenge.email||(user.sessionVersion||0)!==challenge.version)throw fail(400,'This account link is invalid or expired. Request a new one.');
    if(purpose==='reset'){user.password=password;user.mustChangePassword=false;}
    else {user.emailVerifiedAt=new Date();user.isVerified=true;}
    await user.save({session});
    await Challenge.deleteMany({user:user._id,purpose}).session(session);
    return {success:true,message:purpose==='reset'?'Password updated. Sign in with your new password.':'Email address verified. Your administrator still controls your permissions.'};
  }));
}
module.exports={request,consume};
