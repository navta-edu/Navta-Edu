const router=require('express').Router(),multer=require('multer');
const Question=require('../models/NavtaQuestion'),PYQ=require('../models/PYQ'),Subject=require('../models/Subject');
const {hasFeature}=require('../services/institutionFeatures');
const access=require('../services/institutionAccess');
const { COMBINED_SENIOR_CLASS, SENIOR_CLASSES } = require('../services/preparationScope');
const wrap=fn=>async(req,res)=>{try{await fn(req,res);}catch(e){res.status(e.statusCode||(['CastError','ValidationError'].includes(e.name)?400:500)).json({message:e.statusCode?e.message:'Check the supplied authoring details and retry.'});}};
const fail=(statusCode,message)=>Object.assign(new Error(message),{statusCode});
const permit=(feature,permission)=>(req,res,next)=>access.hasPermission(req.user,permission)||['teacher','external_teacher'].includes(req.user.role)&&hasFeature(req,feature)?next():res.status(403).json({message:'This authoring tool is not enabled for your account.'});
const questionPermit=permit('question-create','questions.manage');
router.get('/questions',questionPermit,wrap(async(req,res)=>{
  const page=Math.max(1,parseInt(req.query.page,10)||1),filter={institution:req.institution._id};
  if(req.query.search)filter.question=new RegExp(require('../services/institutionDirectory').escapeSearch(String(req.query.search).slice(0,120)),'i');
  const [questions,total]=await Promise.all([Question.find(filter).sort({createdAt:-1,_id:-1}).skip((page-1)*25).limit(25).lean(),Question.countDocuments(filter)]);
  res.json({questions,total,page,pages:Math.ceil(total/25)});
}));
router.post('/questions',questionPermit,require('../services/navtaQuestionAttachments').readQuestionAttachments,require('../controllers/navtaTestController').createQuestion);
router.patch('/questions/:id',questionPermit,wrap(async(req,res)=>{
  if(!await Question.exists({_id:req.params.id,institution:req.institution._id}))throw fail(404,'Editable institution question not found.');
  require('../services/navtaQuestionAttachments').readQuestionAttachments(req,res,()=>require('../controllers/navtaQuestionBankController').updateQuestion(req,res));
}));
const canReadPYQ=req=>access.hasPermission(req.user,'content.manage')||req.user.role!=='admin'&&(hasFeature(req,'pyqs')||['teacher','external_teacher'].includes(req.user.role)&&hasFeature(req,'pyq-upload'));
function pyqFilter(req){
  const entranceClasses = SENIOR_CLASSES.includes(req.user.classLevel) ? [{classLevel:{$in:[...SENIOR_CLASSES,COMBINED_SENIOR_CLASS]},$or:[
    {examAuthority:{$in:['NEET','JEE Main','JEE Advanced']}},
    {examAuthority:{$in:['',null]},examName:/\b(neet|jee)\b/i}
  ]}] : [];
  return {institution:req.institution._id,...(req.user.role==='student'?{$and:[{$or:[{classLevel:''},{classLevel:null},{classLevel:req.user.classLevel},...entranceClasses]},{$or:[{section:''},{section:null},{section:req.user.section||''}]}]}:{})};
}
router.get('/pyqs',wrap(async(req,res)=>{
  if(!canReadPYQ(req))throw fail(403,'Institute PYQs are not enabled for your account.');
  const page=Math.max(1,parseInt(req.query.page,10)||1),filter={...pyqFilter(req),archivedAt:null};
  const [papers,total]=await Promise.all([
    PYQ.find(filter).select('title subject examName examAuthority paperKind paperScope year classLevel section pdfUrl privateFile.name privateFile.size uploadedBy')
      .populate({path:'subject',select:'name',skipInvalidIds:true})
      .sort({createdAt:-1,_id:-1}).skip((page-1)*25).limit(25).lean(),
    PYQ.countDocuments(filter)
  ]);
  res.json({papers,page,pages:Math.ceil(total/25),total});
}));
const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:10*1024*1024,files:1,fields:10}}).single('file');
router.post('/pyqs',permit('pyq-upload','content.manage'),(req,res,next)=>upload(req,res,e=>e?res.status(400).json({message:'Choose one PDF up to 10 MB.'}):next()),wrap(async(req,res)=>{
  if(!req.file||req.file.buffer.toString('ascii',0,5)!=='%PDF-')throw fail(400,'Choose a valid PDF up to 10 MB.');
  const title=typeof req.body.title==='string'?req.body.title.trim():'',examName=String(req.body.examName||'').trim(),year=Number(req.body.year);
  if(!title||title.length>180||!examName||examName.length>100||!Number.isInteger(year)||year<1950||year>new Date().getFullYear()+1)throw fail(400,'Enter a title, exam name and valid paper year.');
  const fields=await require('../services/pyqMetadata').buildPYQFields(req.body,null,{allowMissingPdf:true});
  if(fields.classLevel!==COMBINED_SENIOR_CLASS)fields.classLevel=await require('../services/institutionDirectory').validateClass(fields.classLevel);
  const section=require('../services/institutionDirectory').sectionName(req.body.section||'');
  const name=req.file.originalname.replace(/[\\/\u0000-\u001f\u007f]/g,'_').slice(0,160);
  const paper=await PYQ.create({...fields,section,uploadedBy:req.user.id,privateFile:{name,size:req.file.size,data:req.file.buffer}});
  await require('../services/adminActivity').recordAdminActivity(req.user,'Uploaded','Institution PYQ',paper._id);
  res.status(201).json({id:paper.id});
}));
router.get('/pyqs/:id/file',wrap(async(req,res)=>{
  if(!canReadPYQ(req))throw fail(403,'Institute PYQs are not enabled for your account.');
  const paper=await PYQ.findOne({_id:req.params.id,...pyqFilter(req),archivedAt:null}).select('+privateFile.data');
  if(!paper?.privateFile?.data)throw fail(404,'Paper attachment not found.');
  res.set({'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}).type('application/pdf').attachment(paper.privateFile.name||'institute-paper.pdf').send(paper.privateFile.data);
}));
module.exports=router;
