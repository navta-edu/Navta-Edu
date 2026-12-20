const router=require('express').Router();
const mongoose=require('mongoose');
const User=require('../models/User');
const Conversation=require('../models/InstitutionConversation');
const Message=require('../models/InstitutionMessage');
const Report=require('../models/InstitutionChatReport');
const features=require('../services/institutionFeatures');
const {hasPermission}=require('../services/institutionAccess');
const fail=(statusCode,message)=>Object.assign(new Error(message),{statusCode});
const wrap=fn=>async(req,res)=>{try{await fn(req,res);}catch(error){res.status(error.statusCode||(error.name==='CastError'||error.name==='ValidationError'?400:error.code===11000?409:500)).json({message:error.statusCode?error.message:'Chat request could not be completed. Please refresh and retry.'});}};
const clean=(value,max)=>typeof value==='string'?value.trim().slice(0,max):'';
const moderator=req=>hasPermission(req.user,'chat.moderate');
const faculty=req=>['teacher','external_teacher'].includes(req.user.role);
const enabled=req=>features.hasFeature(req,'chat')&&(faculty(req)||req.user.role==='student');
function visibleThreads(req){
  const clauses=[{kind:'direct',participants:req.user.id}];
  if(faculty(req))clauses.push({kind:'class'});
  else clauses.push({kind:'class',classLevel:req.user.classLevel,$or:[{section:''},{section:req.user.section||''}]});
  return {$or:clauses};
}
async function thread(req){
  if(!enabled(req))throw fail(403,'Your administrator has not enabled institute chat.');
  const conversation=await Conversation.findOne({_id:req.params.id,...visibleThreads(req)});
  if(!conversation)throw fail(404,'Conversation not found.');
  return conversation;
}
const rates=new Map();
function allowSend(user){
  const now=Date.now();
  if(rates.size>10000)for(const [key,value]of rates)if(now-value.at>60000)rates.delete(key);
  const bucket=rates.get(user)||{at:now,count:0};if(now-bucket.at>10000){bucket.at=now;bucket.count=0;}bucket.count++;rates.set(user,bucket);return bucket.count<=8;
}
// Only explicitly delegated moderators can inspect reported messages. Unreported direct chats stay participant-only.
router.get('/reports',wrap(async(req,res)=>{
  if(!moderator(req))throw fail(403,'Chat moderation permission is required.');
  const page=Math.max(1,parseInt(req.query.page,10)||1),filter={status:req.query.status==='resolved'?'resolved':'open'};
  const reports=await Report.find(filter).populate('reporter','name role').populate('message','body sender redacted createdAt').populate('conversation','title kind').sort({createdAt:-1,_id:-1}).skip((page-1)*25).limit(25).lean();
  for(const report of reports)if(report.message?.redacted)report.message.body='Message hidden by a moderator';
  const total=await Report.countDocuments(filter);res.json({reports,total,page,pages:Math.ceil(total/25)});
}));
router.patch('/reports/:reportId',wrap(async(req,res)=>{
  if(!moderator(req))throw fail(403,'Chat moderation permission is required.');
  const report=await Report.findById(req.params.reportId);if(!report)throw fail(404,'Report not found.');
  if(req.body.hideMessage===true)await Message.updateOne({_id:report.message},{$set:{redacted:true,redactedBy:req.user.id}});
  report.status='resolved';report.resolvedBy=req.user.id;await report.save();
  await require('../services/adminActivity').recordAdminActivity(req.user,'Reviewed','Institution chat report',report._id);
  res.json({success:true});
}));
router.use((req,res,next)=>enabled(req)?next():res.status(403).json({code:'FEATURE_DISABLED',message:'Your administrator has not enabled institute chat.'}));
router.get('/people',wrap(async(req,res)=>{
  const page=Math.max(1,parseInt(req.query.page,10)||1),filter={isActive:{$ne:false},portalTestOwner:null,role:faculty(req)?'student':{$in:['teacher','external_teacher']}};
  if(typeof req.query.search==='string'&&req.query.search.trim())filter.name=new RegExp(clean(req.query.search,120).replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'i');
  // A member with chat disabled is not offered as a recipient.
  const candidates=await User.find(filter).select('name role classLevel section memberId institution featureAccess').sort({name:1,_id:1}).skip((page-1)*50).limit(50).lean();
  res.json({people:candidates.filter(person=>features.effectiveFeatures(person,req.institution)?.includes('chat')).map(({featureAccess,institution,...person})=>person),page,hasMore:candidates.length===50});
}));
router.get('/',wrap(async(req,res)=>{
  const page=Math.max(1,parseInt(req.query.page,10)||1),filter=visibleThreads(req);
  const conversations=await Conversation.find(filter).sort({lastMessageAt:-1,_id:-1}).skip((page-1)*30).limit(30).populate('participants','name role').lean();
  const total=await Conversation.countDocuments(filter);res.json({conversations,page,pages:Math.ceil(total/30)});
}));
router.post('/',wrap(async(req,res)=>{
  if(!allowSend(req.user.id))throw fail(429,'Please wait a few seconds before starting another conversation.');
  if(req.body.kind==='class'){
    if(!faculty(req))throw fail(403,'Only enabled faculty can create a class conversation.');
    const title=clean(req.body.title,140),classLevel=clean(req.body.classLevel,40),section=clean(req.body.section,30);
    if(!title||!classLevel)throw fail(400,'Enter a title and class.');
    const conversation=await Conversation.create({kind:'class',title,classLevel,section,createdBy:req.user.id});return res.status(201).json({conversation});
  }
  if(req.body.kind!=='direct'||!mongoose.isValidObjectId(req.body.recipientId))throw fail(400,'Choose a faculty member or student.');
  const peer=await User.findOne({_id:req.body.recipientId,role:faculty(req)?'student':{$in:['teacher','external_teacher']},isActive:{$ne:false},portalTestOwner:null}).lean();
  if(!peer||!features.effectiveFeatures(peer,req.institution)?.includes('chat'))throw fail(404,'Available institute recipient not found.');
  const pairKey=[req.user.id,String(peer._id)].sort().join(':');
  let conversation=await Conversation.findOne({pairKey});
  if(!conversation){try{conversation=await Conversation.create({kind:'direct',title:'Faculty–student conversation',participants:[req.user.id,peer._id],pairKey,createdBy:req.user.id});}catch(error){if(error.code!==11000)throw error;conversation=await Conversation.findOne({pairKey});}}
  res.status(201).json({conversation});
}));
router.get('/:id/messages',wrap(async(req,res)=>{
  const conversation=await thread(req),filter={conversation:conversation._id};
  if(req.query.before){if(!mongoose.isValidObjectId(req.query.before))throw fail(400,'Invalid message cursor.');filter._id={$lt:req.query.before};}
  const messages=await Message.find(filter).sort({_id:-1}).limit(51).populate('sender','name role').lean();
  const hasMore=messages.length>50;messages.length=Math.min(messages.length,50);
  res.json({conversation,messages:messages.reverse().map(message=>({...message,body:message.redacted?'Message hidden by a moderator':message.body})),hasMore});
}));
router.post('/:id/messages',wrap(async(req,res)=>{
  const conversation=await thread(req);
  if(conversation.closed)throw fail(409,'This conversation is closed.');
  const body=clean(req.body.body,3001),clientId=clean(req.body.clientId,81);
  if(!body||body.length>3000||!/^[a-zA-Z0-9_-]{8,80}$/.test(clientId))throw fail(400,'Write a message of up to 3,000 characters.');
  const existing=await Message.findOne({conversation:conversation._id,sender:req.user.id,clientId}).lean();
  if(existing)return res.json({message:{...existing,body:existing.redacted?'Message hidden by a moderator':existing.body}});
  if(!allowSend(req.user.id))throw fail(429,'Messages are arriving too quickly. Wait a few seconds and retry.');
  if(conversation.kind==='direct'){
    const peers=await User.find({_id:{$in:conversation.participants},isActive:{$ne:false}}).select('role institution featureAccess').lean();
    if(peers.length!==2||peers.some(peer=>!features.effectiveFeatures(peer,req.institution)?.includes('chat')))throw fail(403,'A participant no longer has institute chat access.');
  }
  let message;
  try{message=await Message.create({conversation:conversation._id,sender:req.user.id,body,clientId});}catch(error){if(error.code!==11000)throw error;message=await Message.findOne({conversation:conversation._id,sender:req.user.id,clientId});}
  await Conversation.updateOne({_id:conversation._id},{$max:{lastMessageAt:message.createdAt}});
  await require('../services/notificationEvents').institutionChat(req, conversation, message);
  res.status(201).json({id:message.id});
}));
router.post('/:id/reports',wrap(async(req,res)=>{
  const conversation=await thread(req),reason=clean(req.body.reason,2000);
  if(!reason)throw fail(400,'Explain what needs review.');
  const message=await Message.findOne({_id:req.body.messageId,conversation:conversation._id}).lean();
  if(!message)throw fail(404,'Message not found.');
  const report=await Report.findOneAndUpdate({message:message._id,reporter:req.user.id},{$setOnInsert:{message:message._id,conversation:conversation._id,reporter:req.user.id,reason}},{upsert:true,new:true,setDefaultsOnInsert:true});
  res.status(201).json({id:report.id});
}));
router.patch('/:id/close',wrap(async(req,res)=>{
  const conversation=await thread(req);
  if(conversation.kind!=='class'||!faculty(req)||String(conversation.createdBy)!==req.user.id)throw fail(403,'Only the class conversation creator can close it.');
  conversation.closed=req.body.closed===true;await conversation.save();res.json({success:true});
}));
module.exports=router;
