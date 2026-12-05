function checks(q){
 const issues=[],images=!!(q.questionImage||q.questionImages?.length||q.questionImageUrl||q.imageUrl||q.imageData),text=String(q.question||'').replace(/\[\[NAVTA_VISUAL\]\]/g,'').trim();
 if(!text&&!images)issues.push({code:'question-missing',blocking:true,label:'Question text and image are both missing'});
 if(q.questionType==='mcq'){
  if(q.answerMode==='numeric'){if(!Number.isFinite(q.numericAnswer?.value))issues.push({code:'numeric-answer',blocking:true,label:'Numeric answer is missing'});}
  else {if(!Array.isArray(q.options)||q.options.length!==4||q.options.some(o=>!String(o).trim()))issues.push({code:'options',blocking:true,label:'Four complete options are required'});if(q.answerMode==='multiple'){if(!q.correctAnswers?.length||q.correctAnswers.some(i=>!Number.isInteger(i)||i<0||i>3))issues.push({code:'answer',blocking:true,label:'Valid correct-answer choices are missing'});}else if(!Number.isInteger(q.correctAnswer)||q.correctAnswer<0||q.correctAnswer>3)issues.push({code:'answer',blocking:true,label:'Correct answer is missing'});}
  if(!String(q.explanation||'').trim())issues.push({code:'explanation',blocking:false,label:'Explanation needs review'});
 }else {if(!q.modelAnswer?.trim())issues.push({code:'model-answer',blocking:true,label:'Written model answer is missing'});if(!q.keyPoints?.length)issues.push({code:'rubric',blocking:true,label:'Written marking points are missing'});}
 if(q.sourceDocument?.bookImport&&!Number.isInteger(q.sourceDocument.solutionUnit))issues.push({code:'solution-match',blocking:false,label:'No source solution unit was matched; verify the answer manually'});
 if(/\\\\(?:frac|sqrt|int|sum|theta|alpha|beta)/.test(q.question||''))issues.push({code:'math-escaping',blocking:false,label:'Possible extra escaping in mathematical notation'});
 return issues;
}
module.exports={checks};
