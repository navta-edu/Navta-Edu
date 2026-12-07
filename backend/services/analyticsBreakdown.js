function answerIsPresent(answer){const choice=answer.selectedAnswer;if(Array.isArray(choice)?choice.length:typeof choice==='number'||typeof choice==='string'&&choice.trim())return true;return Number.isInteger(answer.selectedOption)&&answer.selectedOption>=0||typeof answer.textAnswer==='string'&&!!answer.textAnswer.trim();}
function skippedCount(row){return Array.isArray(row.answers)?Math.max(0,(Number(row.totalQuestions)||0)-row.answers.filter(answerIsPresent).length):0;}
function aggregate(rows){
 const tests=rows.length,totalQuestions=rows.reduce((n,r)=>n+(Number(r.totalQuestions)||0),0),correctAnswers=rows.reduce((n,r)=>n+(Number(r.correctAnswers)||0),0),skipped=rows.reduce((n,r)=>n+skippedCount(r),0),wrongAnswers=Math.max(0,totalQuestions-correctAnswers-skipped);
 return {tests,totalQuestions,correctAnswers,wrongAnswers,skipped,attempted:totalQuestions-skipped,averageScore:tests?Math.round(rows.reduce((n,r)=>n+(Number(r.percentage)||0),0)/tests):0,accuracy:totalQuestions?Math.round(100*correctAnswers/totalQuestions):0};
}
function breakdown(results){
 const subjects=[...new Set(results.map(r=>r.subject).filter(Boolean))],exams=[...new Set(results.map(r=>r.exam).filter(Boolean))];
 return {subjectPerformance:subjects.map(subject=>({subject,...aggregate(results.filter(r=>r.subject===subject))})),difficultyAnalysis:Object.fromEntries(['Easy','Medium','Hard'].map(level=>[level,aggregate(results.filter(r=>r.difficulty===level))])),examPerformance:exams.map(exam=>({exam,...aggregate(results.filter(r=>r.exam===exam))}))};
}
module.exports={aggregate,breakdown,answerIsPresent};
