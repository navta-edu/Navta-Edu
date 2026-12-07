const Attempt=require('../models/NavtaTestAttempt'),Result=require('../models/Result');
const {findAttempt}=require('./navtaAttempts'),{gradeQuestion,parseNumber}=require('./navtaScoring');
const fail=(statusCode,message)=>Object.assign(new Error(message),{statusCode});
function responseValue(question,value){
 if(question.answerMode==='multiple'){if(!Array.isArray(value)||!value.length||value.length>4||new Set(value).size!==value.length||value.some(n=>!Number.isInteger(n)||n<0||n>=(question.options?.length||4)))throw fail(400,'Select valid distinct choices.');return [...value].sort((a,b)=>a-b);}
 const number=parseNumber(value);if(number===null||question.answerMode!=='numeric'&&(!Number.isInteger(number)||number<0||number>=(question.options?.length||4)))throw fail(400,'Enter a valid answer.');return number;
}
const keyFields=q=>({correctAnswer:q.correctAnswer,correctAnswers:q.correctAnswers,numericAnswer:q.numericAnswer,explanation:q.explanation||''});
async function check(user,{attemptId,questionId,selectedAnswer}){
 const attempt=await findAttempt(user,attemptId);if(!attempt)throw fail(404,'Test attempt not found. Start a new test.');
 require('./navtaAttempts').ensureOpen(attempt);
 if(await Result.exists({user,attemptId}))throw fail(409,'This test has already been submitted.');
 const question=attempt.questions.find(q=>q.questionId===questionId);if(!question||question.questionType!=='mcq')throw fail(400,'Choose an objective question from this attempt.');
 const response=responseValue(question,selectedAnswer);
 await Attempt.updateOne({_id:attempt._id,user,'objectiveAnswers.questionId':{$ne:questionId}},{$push:{objectiveAnswers:{questionId,response}}});
 const current=await findAttempt(user,attemptId),locked=current?.objectiveAnswers?.find(a=>a.questionId===questionId);
 if(!locked)throw fail(409,'The answer could not be checked. Please retry.');
 if(JSON.stringify(locked.response)!==JSON.stringify(response))throw fail(409,'This answer is already checked and cannot be changed.');
 const grade=gradeQuestion(question,{selectedAnswer:locked.response},attempt.scoringPolicy);
 return {selectedAnswer:locked.response,evaluation:{...grade,isPartial:grade.awardedMarks>0&&!grade.isCorrect,...keyFields(question)}};
}
async function review(user,attemptId){
 if(typeof attemptId!=='string'||!/^[a-f0-9]{24}$/i.test(attemptId))throw fail(400,'Choose a valid test attempt.');
 const result=await Result.findOne({user,attemptId}).select('+questionSnapshots').lean();if(!result)throw fail(403,'Answer review is available after this attempt is submitted.');
 const attempt=result.questionSnapshots?null:await findAttempt(user,attemptId);
 return {questions:(result.questionSnapshots||attempt?.questions||[]).map(q=>({...q,_id:q.questionId}))};
}
const wrap=fn=>async(req,res)=>{try{res.json(await fn(req.user._id,req.params.attemptId||req.body));}catch(error){if(!error.statusCode)console.error('Answer check failed:',error.name);res.status(error.statusCode||500).json({message:error.statusCode?error.message:'The answer could not be checked. Please retry.'});}};
module.exports={check,review,checkHandler:wrap(check),reviewHandler:wrap(review)};
