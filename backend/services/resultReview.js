const mongoose=require('mongoose'),Result=require('../models/Result'),Test=require('../models/Test');
const access=require('./institutionAccess'),features=require('./institutionFeatures');
const fail=(statusCode,message)=>Object.assign(new Error(message),{statusCode});
function displayQuestion(q){return {...q,_id:String(q.questionId||q._id),text:q.text||q.question||'',correctOption:q.questionType==='mcq'&&(q.answerMode||'single')==='single'?(q.correctOption??q.correctAnswer):undefined,correctAnswer:q.questionType!=='mcq'?(q.modelAnswer||q.correctAnswer||''):q.correctAnswer};}
async function read(req){
 if(!mongoose.isValidObjectId(req.params.resultId))throw fail(400,'Choose a valid scorecard.');
 const result=await Result.findById(req.params.resultId).select('+questionSnapshots').lean();if(!result)throw fail(404,'Result scorecard not found.');
 const staff=access.hasPermission(req.user,'reports.view')||features.isFaculty(req.user)&&features.hasFeature(req,'student-performance');
 if(String(result.user)!==String(req.user.id)&&(!staff||req.portalTest))throw fail(403,'Not authorized to view this scorecard.');
 let questions=result.questionSnapshots;
 let test=result.test?await Test.findById(result.test).populate('questions').populate('subject','name').lean():null;
 if(!questions?.length){if(test)questions=test.questions;else{const attempt=await require('../models/NavtaTestAttempt').findOne({_id:mongoose.isValidObjectId(result.attemptId)?result.attemptId:null,user:result.user}).lean();if(attempt)questions=attempt.questions;else{const ids=result.answers.map(a=>a.question).filter(Boolean);const rows=await require('../models/NavtaQuestion').find({_id:{$in:ids}}).lean(),map=new Map(rows.map(q=>[String(q._id),q]));questions=ids.map(id=>map.get(String(id))).filter(Boolean);}}}
 const {questionSnapshots,...output}=result;
 output.test={...(test||{}),title:test?.title||[result.subject||'NAVTA',result.testType||'Practice','Test'].join(' '),type:test?.type||result.testType,duration:test?.duration||result.selectedDuration,questions:(questions||[]).map(displayQuestion)};
 return output;
}
module.exports={read,handler:async(req,res)=>{try{res.json({success:true,data:await read(req)});}catch(error){if(!error.statusCode)console.error('Result review failed:',error.name);res.status(error.statusCode||500).json({message:error.statusCode?error.message:'The scorecard could not be loaded. Please retry.'});}}};
