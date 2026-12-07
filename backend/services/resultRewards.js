const mongoose=require('mongoose'),Result=require('../models/Result'),Student=require('../models/Student');
async function grant(user,result){
 if(!result)return false;let granted=false;
 await mongoose.connection.transaction(async session=>{
  const claimed=await Result.findOneAndUpdate({_id:result._id,user,coinRewardProcessed:{$ne:true}},{$set:{coinRewardProcessed:true,coinRewardProcessedAt:new Date()}},{new:true,session});
  if(!claimed)return;
  const coins=Number(claimed.coinsAwarded||0);if(!Number.isFinite(coins)||coins<0)throw Error('Invalid stored reward.');
  const updated=await Student.updateOne({user},{$inc:{coins}},{session});if(!updated.matchedCount)throw Error('Learning profile unavailable.');granted=true;
 });return granted;
}
module.exports={grant};
