const {take}=require('../services/requestLimits');
const active=new Map();
const configured=(name,fallback)=>{const n=Number(process.env[name]);return Number.isInteger(n)&&n>0&&n<=100000?n:fallback;};
module.exports=async(req,res,next)=>{
 const id=String(req.user.id);if((active.get(id)||0)>=2)return res.status(429).json({message:'Two AI requests are already running. Wait for them to finish.'});
 try{
  for(const [scope,subject,max,window]of [['ai-user-minute',id,20,60000],['ai-user-day',id,configured('NAVTA_AI_USER_DAILY_LIMIT',200),86400000],['ai-site-day','site',configured('NAVTA_AI_SITE_DAILY_LIMIT',2000),86400000]]){
   const result=await take(scope,subject,max,window);if(!result.allowed){res.set('Retry-After',String(result.retryAfter));return res.status(429).json({message:'The AI usage limit has been reached. Please try again later.'});}
  }
  // Recheck after database awaits so simultaneous requests cannot all take the final slot.
  if((active.get(id)||0)>=2)return res.status(429).json({message:'Two AI requests are already running. Wait for them to finish.'});
  active.set(id,(active.get(id)||0)+1);let released=false;
  const release=()=>{if(released)return;released=true;const count=(active.get(id)||1)-1;if(count)active.set(id,count);else active.delete(id);};res.once('finish',release);res.once('close',release);next();
 }catch(error){console.error('AI usage limiter unavailable:',error.name);res.status(503).json({message:'AI is temporarily unavailable. Please retry.'});}
};
