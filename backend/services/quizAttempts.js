const mongoose=require('mongoose'),Attempt=require('../models/QuizAttempt'),Test=require('../models/Test'),Result=require('../models/Result'),Student=require('../models/Student'),Achievement=require('../models/Achievement');
const claimSchema=new mongoose.Schema({user:mongoose.Schema.Types.ObjectId,test:mongoose.Schema.Types.ObjectId,day:String});
claimSchema.index({user:1,test:1,day:1},{unique:true});
const Claim=mongoose.models.QuizRewardClaim||mongoose.model('QuizRewardClaim',claimSchema);
const fail=(statusCode,message)=>Object.assign(new Error(message),{statusCode});
const validId=value=>typeof value==='string'&&mongoose.isObjectIdOrHexString(value);
const publicQuestion=question=>{const {correctOption,correctAnswer,explanation,...safe}=question;return safe;};
const dayKey=date=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(date);
async function start(user,testId){
 if(!validId(testId))throw fail(400,'Choose a valid quiz.');
 const test=await Test.findById(testId).populate('questions').lean();if(!test)throw fail(404,'Quiz not found.');
 if(!test.questions?.length||test.questions.length>200||!Number.isFinite(test.duration)||test.duration<1||test.duration>300)throw fail(400,'This quiz needs valid questions and a duration between 1 and 300 minutes.');
 await Promise.all([Attempt.init(),Claim.init(),Result.init()]);
 const now=new Date();await Attempt.updateMany({user,test:test._id,status:'active',deadline:{$lt:now}},{$set:{status:'expired'}});
 let attempt=await Attempt.findOne({user,test:test._id,status:'active'}).lean();
 if(!attempt){const deadline=new Date(now.getTime()+test.duration*60000);try{attempt=(await Attempt.create({user,test:test._id,title:test.title,duration:test.duration,passingScore:test.passingScore,questions:test.questions.map(q=>({...q,_id:String(q._id)})),startedAt:now,deadline,expiresAt:new Date(deadline.getTime()+86400000)})).toObject();}catch(error){if(error.code!==11000)throw error;attempt=await Attempt.findOne({user,test:test._id,status:'active'}).lean();}}
 if(!attempt)throw fail(409,'The quiz could not be started. Please retry.');
 return {...test,questions:attempt.questions.map(publicQuestion),attemptId:String(attempt._id),deadline:attempt.deadline,serverTime:now};
}
async function submit(user,testId,input){
 const attemptId=input?.attemptId;
 if(!validId(testId)||!validId(attemptId))throw fail(400,'Start this quiz before submitting your answers.');
 await Promise.all([Attempt.init(),Claim.init(),Result.init()]);
 let output;
 await mongoose.connection.transaction(async session=>{
  const attempt=await Attempt.findOne({_id:attemptId,user,test:testId}).session(session).lean();if(!attempt)throw fail(404,'Quiz attempt not found.');
  const previous=await Result.findOne({user,test:testId,attemptId}).session(session).lean();
  if(previous){const profile=await Student.findOne({user}).session(session).lean();output={alreadySubmitted:true,result:previous,reviewQuestions:attempt.questions,coinsEarned:0,xpEarned:0,achievementCoinsEarned:0,newCoins:profile?.coins||0,newXp:profile?.xp||0,newLevel:profile?.level||1};return;}
  if(attempt.status!=='active'||Date.now()>new Date(attempt.deadline).getTime()+30000)throw fail(409,'This quiz attempt has expired. Start the quiz again.');
  const answers=input.answers,ids=attempt.questions.map(q=>String(q._id));
  if(!Array.isArray(answers)||answers.length!==ids.length||new Set(answers.map(a=>a?.questionId)).size!==ids.length||answers.some(a=>!ids.includes(a?.questionId)))throw fail(400,'Submit one answer for every question in this quiz.');
  const rows=attempt.questions.map(q=>{const answer=answers.find(a=>a.questionId===String(q._id)),written=q.questionType!=='mcq';if(written&&typeof answer.textAnswer!=='string'||written&&answer.textAnswer.length>20000||!written&&answer.selectedOption!==null&&(!Number.isInteger(answer.selectedOption)||answer.selectedOption<0||answer.selectedOption>=q.options.length))throw fail(400,'Check each answer and answer choice.');return {question:q._id,selectedOption:written?null:answer.selectedOption,textAnswer:written?answer.textAnswer:'',isCorrect:written?!!answer.textAnswer.trim()&&answer.textAnswer.trim().toLowerCase()===String(q.correctAnswer||'').trim().toLowerCase():answer.selectedOption===q.correctOption};});
  const profile=await Student.findOne({user}).session(session);if(!profile)throw fail(404,'Student learning profile not found.');
  const correct=rows.filter(a=>a.isCorrect).length,percentage=Math.round(100*correct/rows.length),isPassed=percentage>=attempt.passingScore;
  const rewardClaim=await Claim.findOneAndUpdate({user,test:testId,day:dayKey(new Date())},{$setOnInsert:{user,test:testId,day:dayKey(new Date())}},{upsert:true,new:false,session});
  // Existing legacy results also count, so deployment cannot award a second reward for today's quiz.
  const priorToday=await Result.findOne({user,test:testId,createdAt:{$gte:new Date(dayKey(new Date())+'T00:00:00+05:30')}}).session(session).lean();
  const rewardEligible=!rewardClaim&&!priorToday,coinsEarned=rewardEligible&&percentage>80?(attempt.duration<30?1:2):0,xpEarned=rewardEligible?correct*15+(isPassed?50:0):0;
  const [result]=await Result.create([{user,test:testId,attemptId,questionSnapshots:attempt.questions,answers:rows,score:correct,percentage,timeTaken:Math.max(0,Math.min(attempt.duration*60,Math.round((Date.now()-new Date(attempt.startedAt).getTime())/1000))),selectedDuration:attempt.duration,testType:'quiz',coinsAwarded:coinsEarned,coinRewardProcessed:true,coinRewardProcessedAt:new Date(),correctAnswers:correct,totalQuestions:rows.length,isPassed}],{session});
  profile.coins+=coinsEarned;profile.xp+=xpEarned;let achievementCoinsEarned=0;
  if(rewardEligible){const completed=await Result.countDocuments({user}).session(session),achievements=await Achievement.find().session(session).lean();for(const achievement of achievements){if(profile.badges.some(b=>b.name===achievement.name))continue;const current=achievement.requirementType==='xp'?profile.xp:achievement.requirementType==='streak'?profile.currentStreak:achievement.requirementType==='test_count'?completed:-1;if(current>=achievement.requirementValue){profile.badges.push({name:achievement.name,icon:achievement.icon,earnedAt:new Date()});profile.xp+=100;profile.coins+=50;achievementCoinsEarned+=50;}}}
  profile.level=Math.floor(profile.xp/500)+1;await profile.save({session});await Attempt.updateOne({_id:attempt._id,status:'active'},{$set:{status:'submitted'}},{session});
  output={alreadySubmitted:false,result:result.toObject(),percentage,selectedDuration:attempt.duration,coinsEarned,xpEarned,achievementCoinsEarned,newCoins:profile.coins,newXp:profile.xp,newLevel:profile.level,reviewQuestions:attempt.questions,rewardEligible};
 });return output;
}
const wrap=fn=>async(req,res)=>{try{if(require('./institutionFeatures').isFaculty(req.user))await require('./facultyLearning').ensureLearningProfile(req.user);const data=await fn(req.user._id,req.params.testId,req.body||{});res.status(data.alreadySubmitted?200:201).json({success:true,...('alreadySubmitted'in data?{alreadySubmitted:data.alreadySubmitted}:{}),data});}catch(error){if(!error.statusCode)console.error('Quiz attempt failed:',error.name);res.status(error.statusCode||500).json({message:error.statusCode?error.message:'The quiz could not be saved. Please retry.'});}};
module.exports={start,submit,publicQuestion,startHandler:wrap(start),submitHandler:wrap(submit)};
