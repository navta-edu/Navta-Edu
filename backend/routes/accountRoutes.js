const router=require('express').Router();
const {protect}=require('../middleware/auth');
const access=require('../services/institutionAccess');
const User=require('../models/User');
const Student=require('../models/Student');
const wrap=fn=>async(req,res)=>{try{await fn(req,res);}catch(e){res.status(e.statusCode||500).json({message:e.statusCode?e.message:'Your account changes could not be saved. Please try again.'});}};
router.get('/account-services',(req,res)=>res.json({emailDelivery:require('../services/accountMail').configured()}));
router.post('/request-reset',wrap(async(req,res)=>res.status(202).json({message:await require('../services/accountChallenges').request(req.body?.email,'reset',req.ip)})));
router.post('/confirm-account-action',wrap(async(req,res)=>res.json(await require('../services/accountChallenges').consume(req.body||{}))));
router.post('/request-verification',protect,wrap(async(req,res)=>res.status(202).json({message:await require('../services/accountChallenges').request(req.user.email,'verify',req.ip)})));
router.patch('/profile',protect,wrap(async(req,res)=>{
  if(!req.body||Object.keys(req.body).some(key=>!['name','stream'].includes(key)))throw Object.assign(new Error('Only your display name and study stream can be edited here.'),{statusCode:400});
  const name=typeof req.body.name==='string'?req.body.name.trim():'';
  if(!name||name.length>160)throw Object.assign(new Error('Enter a name between 1 and 160 characters.'),{statusCode:400});
  if(req.body.stream!==undefined&&!['Science','Commerce','Arts','General'].includes(req.body.stream))throw Object.assign(new Error('Choose a valid study stream.'),{statusCode:400});
  await access.system(()=>User.db.transaction(async session=>{
    const user=await User.findById(req.user.id).session(session);user.name=name;await user.save({session});
    if(user.role==='student'&&req.body.stream!==undefined)await Student.updateOne({user:user._id},{$set:{stream:req.body.stream}},{session,runValidators:true});
  }));
  res.json({success:true});
}));
module.exports=router;
