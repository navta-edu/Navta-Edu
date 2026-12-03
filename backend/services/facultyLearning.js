const Student=require('../models/Student');
const Streak=require('../models/Streak');
async function ensureLearningProfile(user) {
  const profile=await Student.findOneAndUpdate({user:user._id},{$setOnInsert:{user:user._id,stream:'General',isFacultyLearner:true}},{new:true,upsert:true,setDefaultsOnInsert:true});
  const streak=await Streak.findOneAndUpdate({user:user._id},{$setOnInsert:{user:user._id}},{new:true,upsert:true,setDefaultsOnInsert:true});
  return {profile,streak};
}
module.exports={ensureLearningProfile};
