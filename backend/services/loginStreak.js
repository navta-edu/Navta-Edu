const dayKey=date=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(date);
function next(streak,now=new Date()){
 const start=new Date(dayKey(now)+'T00:00:00+05:30'),last=new Date(streak.lastActiveDate);
 if(last>=start)return null;
 const current=last>=new Date(start.getTime()-86400000)?(streak.currentStreak||0)+1:1;
 return {currentStreak:current,longestStreak:Math.max(current,streak.longestStreak||0),lastActiveDate:now};
}
async function update(user){const Model=require('../models/Streak'),streak=await Model.findOne({user}).lean();if(!streak)return;const change=next(streak);if(change)await Model.updateOne({_id:streak._id,lastActiveDate:streak.lastActiveDate},{$set:change});}
module.exports={next,update,dayKey};
