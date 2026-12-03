const router=require('express').Router();
const multer=require('multer');
const Resource=require('../models/InstitutionResource');
const {hasFeature,staffCan}=require('../services/institutionFeatures');
const {isMain}=require('../services/institutionAccess');
const fail=(statusCode,message)=>Object.assign(new Error(message),{statusCode});
const wrap=fn=>async(req,res)=>{try{await fn(req,res);}catch(error){res.status(error.statusCode||(error.name==='CastError'||error.name==='ValidationError'?400:500)).json({message:error.statusCode?error.message:'Resource request could not be completed. Check the details and retry.'});}};
const clean=(value,max)=>typeof value==='string'?value.trim().slice(0,max):'';
const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:10*1024*1024,files:1,fields:16,fieldSize:40000}}).single('file');
const parseUpload=(req,res,next)=>upload(req,res,error=>error?res.status(400).json({message:'Use one PDF or image attachment up to 10 MB.'}):next());
const kindOf=input=>['note','lesson'].includes(input)?input:null;
const writer=(req,kind)=>req.user.role==='admin'?staffCan(req,'content.manage'):hasFeature(req,kind==='note'?'notes-upload':'lesson-create')&&['teacher','external_teacher'].includes(req.user.role);
function audience(req,kind){
  if(req.user.role==='admin')return staffCan(req,'content.manage')?{}:{_id:{$exists:false}};
  const read=hasFeature(req,kind==='note'?'institute-notes':'lesson-plans');
  const write=writer(req,kind);
  const filters=[];
  if(write)filters.push({createdBy:req.user.id});
  if(read){const published={status:'published'};if(req.user.role==='student'){published.classLevel=req.user.classLevel;published.$or=[{section:''},{section:req.user.section||''}];}filters.push(published);}
  return filters.length?{$or:filters}:{_id:{$exists:false}};
}
function content(input,kind){
  const out={title:clean(input.title,180),subject:clean(input.subject,120),chapter:clean(input.chapter,180),classLevel:clean(input.classLevel,40),section:clean(input.section,30),content:clean(input.content,30000),status:input.status||'draft'};
  if(!out.title||!out.classLevel||!['draft','published','archived'].includes(out.status))throw fail(400,'Enter a title, class and valid publication status.');
  if(kind==='lesson'){
    out.objectives=clean(input.objectives,6000);out.activities=clean(input.activities,10000);out.homework=clean(input.homework,6000);
    out.duration=Number(input.duration||40);if(!Number.isInteger(out.duration)||out.duration<1||out.duration>600)throw fail(400,'Lesson duration must be 1–600 minutes.');
    out.plannedFor=input.plannedFor?new Date(input.plannedFor):null;if(out.plannedFor&&!Number.isFinite(+out.plannedFor))throw fail(400,'Enter a valid lesson date.');
    if(!out.objectives||!out.activities)throw fail(400,'Add lesson objectives and activities.');
  }
  return out;
}
function attachment(file){
  if(!file)return undefined;
  const b=file.buffer;
  let mime;
  if(b.toString('ascii',0,5)==='%PDF-')mime='application/pdf';
  else if(b.length>8&&b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))mime='image/png';
  else if(b.length>3&&b[0]===255&&b[1]===216&&b[2]===255)mime='image/jpeg';
  else if(b.length>12&&b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP')mime='image/webp';
  if(!mime)throw fail(400,'Attach a valid PDF, PNG, JPG or WebP file.');
  const extension={'application/pdf':'.pdf','image/png':'.png','image/jpeg':'.jpg','image/webp':'.webp'}[mime];
  const name=String(file.originalname||'attachment').replace(/[\\/\u0000-\u001f\u007f]/g,'_').replace(/\.[^.]*$/,'').slice(0,170)+extension;
  return {name,mime,size:b.length,data:b};
}
router.get('/',wrap(async(req,res)=>{
  const kind=kindOf(req.query.kind)||'note',page=Math.max(1,parseInt(req.query.page,10)||1),filter={kind,...audience(req,kind)};
  if(req.query.subject)filter.subject=clean(req.query.subject,120);if(req.query.chapter)filter.chapter=clean(req.query.chapter,180);
  const [resources,total]=await Promise.all([Resource.find(filter).sort({plannedFor:-1,createdAt:-1,_id:-1}).skip((page-1)*25).limit(25).populate('createdBy','name').lean(),Resource.countDocuments(filter)]);
  res.json({resources,total,page,pages:Math.ceil(total/25),canCreate:writer(req,kind)});
}));
router.post('/',(req,res,next)=>{
  if(!writer(req,'note')&&!writer(req,'lesson'))return res.status(403).json({message:'Your administrator has not enabled resource creation.'});next();
},parseUpload,wrap(async(req,res)=>{
  const kind=kindOf(req.body.kind);if(!kind||!writer(req,kind))throw fail(403,'This resource type is not enabled for your account.');
  req.body.classLevel=await require('../services/institutionDirectory').validateClass(req.body.classLevel);req.body.section=require('../services/institutionDirectory').sectionName(req.body.section||'');
  const data=content(req.body,kind),file=attachment(req.file);
  if(kind==='note'&&!data.content&&!file)throw fail(400,'Add note content or an attachment.');
  const resource=await Resource.create({...data,kind,attachment:file,createdBy:req.user.id});
  res.status(201).json({id:resource.id});
}));
router.patch('/:id',(req,res,next)=>{
  if(!writer(req,'note')&&!writer(req,'lesson'))return res.status(403).json({message:'Resource editing is not enabled.'});next();
},parseUpload,wrap(async(req,res)=>{
  const resource=await Resource.findById(req.params.id);if(!resource)throw fail(404,'Resource not found.');
  if(!writer(req,resource.kind)||req.user.role!=='admin'&&String(resource.createdBy)!==req.user.id)throw fail(403,'Only the author or an allowed administrator can edit this resource.');
  req.body.classLevel=await require('../services/institutionDirectory').validateClass(req.body.classLevel);req.body.section=require('../services/institutionDirectory').sectionName(req.body.section||'');
  Object.assign(resource,content(req.body,resource.kind));
  if(req.file)resource.attachment=attachment(req.file);else if(req.body.removeAttachment==='true')resource.attachment=undefined;
  if(resource.kind==='note'&&!resource.content&&!resource.attachment?.size)throw fail(400,'Keep note content or an attachment.');
  await resource.save();res.json({success:true});
}));
router.get('/:id/file',wrap(async(req,res)=>{
  const visible=await Resource.findOne({_id:req.params.id,$or:[{kind:'note',...audience(req,'note')},{kind:'lesson',...audience(req,'lesson')}]}).select('+attachment.data');
  if(!visible?.attachment?.data)throw fail(404,'Private attachment not found.');
  res.set('X-Content-Type-Options','nosniff');res.attachment(visible.attachment.name);res.type(visible.attachment.mime);res.send(visible.attachment.data);
}));
module.exports=router;
