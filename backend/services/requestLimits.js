const mongoose = require('mongoose');
const {createHash} = require('node:crypto');
const schema = new mongoose.Schema({key:{type:String,unique:true,required:true}, count:{type:Number,default:0}, expiresAt:{type:Date,required:true}});
schema.index({expiresAt:1},{expireAfterSeconds:0});
const Rate = mongoose.models.RequestLimit || mongoose.model('RequestLimit',schema);

async function take(scope, subject, limit, windowMs) {
  await Rate.init();
  const bucket = Math.floor(Date.now()/windowMs);
  const key = createHash('sha256').update(scope+':'+String(subject).slice(0,512)+':'+bucket).digest('hex');
  const update = {$inc:{count:1},$setOnInsert:{expiresAt:new Date((bucket+2)*windowMs)}};
  let row;
  try {row=await Rate.findOneAndUpdate({key},update,{upsert:true,new:true});}
  catch(error) {if(error.code!==11000)throw error;row=await Rate.findOneAndUpdate({key},{$inc:{count:1}},{new:true});}
  return {allowed:!!row&&row.count<=limit,retryAfter:Math.max(1,Math.ceil(((bucket+1)*windowMs-Date.now())/1000))};
}

function limit({scope, max, windowMs=15*60000, subject=req=>req.user?.id||req.ip||'unknown'}) {
  return async(req,res,next)=>{try{const result=await take(scope,subject(req),max,windowMs);if(!result.allowed){res.set('Retry-After',String(result.retryAfter));return res.status(429).json({message:'Too many requests. Please try again later.'});}next();}catch(error){console.error('Request limiter unavailable:',error.name);res.status(503).json({message:'This service is temporarily unavailable. Please retry.'});}};
}

async function authentication(req,res,next) {
  res.set('Cache-Control','no-store');
  const route=req.path.toLowerCase();
  if(req.method!=='POST'||!['/login','/register','/google','/confirm-account-action'].includes(route))return next();
  const signup=route==='/register',network=signup?20:300,windowMs=signup?3600000:900000;
  try{
    for(const [scope,subject,max]of [['auth-network:'+route,req.ip||'unknown',network],['auth-identity:'+route,(req.ip||'unknown')+':'+(typeof req.body?.email==='string'?req.body.email.trim().toLowerCase():typeof req.body?.credential==='string'?createHash('sha256').update(req.body.credential.slice(0,8192)).digest('hex'):'anonymous'),signup?5:20]]){
      const result=await take(scope,subject,max,windowMs);if(!result.allowed){res.set('Retry-After',String(result.retryAfter));return res.status(429).json({message:'Too many sign-in or account requests. Please try again later.'});}
    }
    next();
  }catch(error){console.error('Authentication limiter unavailable:',error.name);res.status(503).json({message:'Sign-in is temporarily unavailable. Please retry.'});}
}
module.exports={authentication,limit,take};
