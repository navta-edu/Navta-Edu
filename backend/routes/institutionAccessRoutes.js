const router=require('express').Router();
const Institution=require('../models/Institution');
const User=require('../models/User');
const {mainOnly}=require('../middleware/auth');
const access=require('../services/institutionAccess');
const features=require('../services/institutionFeatures');
const wrap=fn=>async(req,res)=>{try{await fn(req,res);}catch(error){res.status(error.name==='CastError'?400:500).json({message:'Access settings could not be saved. Please check the details and retry.'});}};
router.use(mainOnly);
router.get('/:institutionId',wrap(async(req,res)=>{
  const institution=await Institution.findById(req.params.institutionId).lean();
  if(!institution)return res.status(404).json({message:'Institution not found.'});
  const policy={faculty:institution.featurePolicy?.faculty||features.defaults('faculty'),student:institution.featurePolicy?.student||features.defaults('student')};
  res.json({institution,catalog:features.catalog,policy});
}));
router.patch('/:institutionId',wrap(async(req,res)=>{
  const {faculty,student}=req.body;
  if(!features.validFeatures(faculty,'faculty')||!features.validFeatures(student,'student'))return res.status(400).json({message:'Choose valid features for each role.'});
  const institution=await Institution.findById(req.params.institutionId);
  if(!institution)return res.status(404).json({message:'Institution not found.'});
  const previous=JSON.parse(JSON.stringify(institution.featurePolicy||{}));
  institution.featurePolicy={faculty:[...new Set(faculty)],student:[...new Set(student)]};
  await institution.save();
  await require('../services/adminActivity').recordAdminActivity(req.user,'Updated','Institution feature policy',institution._id,{featureAccess:{before:previous,after:institution.featurePolicy}});
  res.json({success:true});
}));
router.get('/:institutionId/members',wrap(async(req,res)=>{
  const institution=await Institution.findById(req.params.institutionId).lean();
  if(!institution)return res.status(404).json({message:'Institution not found.'});
  const page=Math.max(1,Math.min(10000,parseInt(req.query.page,10)||1));
  const filter={institution:institution._id,role:{$in:['teacher','external_teacher','student']},portalTestOwner:null};
  if(['student','teacher'].includes(req.query.role))filter.role=req.query.role==='teacher'?{$in:['teacher','external_teacher']}:'student';
  if(typeof req.query.search==='string'&&req.query.search.trim())filter.name=new RegExp(req.query.search.trim().slice(0,120).replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'i');
  const [members,total]=await access.system(()=>Promise.all([User.find(filter).select('name email role memberId classLevel section featureAccess institution').sort({name:1,_id:1}).skip((page-1)*50).limit(50).lean(),User.countDocuments(filter)]));
  res.json({members:members.map(member=>({...member,effectiveFeatures:features.effectiveFeatures(member,institution)})),page,pages:Math.ceil(total/50),total});
}));
router.patch('/:institutionId/members/:id',wrap(async(req,res)=>{
  const institution=await Institution.findById(req.params.institutionId).lean();
  if(!institution)return res.status(404).json({message:'Institution not found.'});
  const user=await access.system(()=>User.findOne({_id:req.params.id,institution:institution._id,role:{$in:['student','teacher','external_teacher']}}));
  if(!user)return res.status(404).json({message:'Member not found.'});
  if(req.body.featureAccess!==null&&!features.validFeatures(req.body.featureAccess,features.featureRole(user)))return res.status(400).json({message:'Select valid features, or inherit the role defaults.'});
  const previous=user.featureAccess||null;
  user.featureAccess=req.body.featureAccess===null?undefined:[...new Set(req.body.featureAccess)];
  await access.system(()=>user.save());
  await require('../services/adminActivity').recordAdminActivity(req.user,'Updated','Institution member feature access',user._id,{featureAccess:{before:previous,after:user.featureAccess||null}});
  res.json({success:true,effectiveFeatures:features.effectiveFeatures(user,institution)});
}));
module.exports=router;
