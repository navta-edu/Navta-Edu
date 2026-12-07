const { gradeQuestion, roundMarks } = require('./navtaScoring');
const publicQuestion = question => {
  const { questionId, questionType, responseFormat, question: text, options, answerMode, questionImage, questionImages, caseStudy, matchColumns, marks } = question;
  return { questionId, questionType, responseFormat, question: text, options, answerMode, questionImage, questionImages, caseStudy, caseParts:require('./questionStructure').publicCaseParts(question.caseParts), matchColumns, marks };
};
function cleanAnswers(input, questions) {
  if (!Array.isArray(input) || input.length > questions.length) throw Object.assign(new Error('Invalid answers.'), { statusCode: 400 });
  const ids = new Set(questions.map(q => q.questionId)), seen = new Set();
  return input.map(answer => {
    if (!answer || !ids.has(answer.questionId) || seen.has(answer.questionId)) throw Object.assign(new Error('Invalid or repeated question in answers.'), { statusCode: 400 });
    seen.add(answer.questionId);
    let selectedAnswer = answer.selectedAnswer;
    if (selectedAnswer !== undefined && selectedAnswer !== null && !(typeof selectedAnswer === 'number' && Number.isFinite(selectedAnswer)) && !(typeof selectedAnswer === 'string' && selectedAnswer.length < 100) && !(Array.isArray(selectedAnswer) && selectedAnswer.length <= 20 && selectedAnswer.every(Number.isInteger))) throw Object.assign(new Error('Invalid objective answer.'), { statusCode: 400 });
    return { questionId: answer.questionId, selectedAnswer, textAnswer: typeof answer.textAnswer === 'string' ? answer.textAnswer.slice(0, 20000) : '' };
  });
}
function scoreAttempt(questions, answers) {
  const byId = new Map(answers.map(a => [a.questionId, a]));
  let score = 0, pending = false;
  const grades = questions.map(question => {
    const answer = byId.get(question.questionId) || {};
    const written = question.questionType !== 'mcq';
    if (written && answer.textAnswer?.trim()) pending = true;
    const marks = written ? 0 : gradeQuestion(question, answer, { correctMarks: question.marks, incorrectPenalty: 0, partialCredit: false }).awardedMarks;
    score += marks;
    return { questionId: question.questionId, marks, maximum: question.marks, reviewed: !written || !answer.textAnswer?.trim(), feedback: '' };
  });
  return { score: roundMarks(score), grades, status: pending ? 'awaiting_review' : 'graded' };
}
function studentAudience(user) { return { classLevel: user.classLevel, $or: [{ section: '' }, { section: user.section || '' }] }; }
function mayTake(user, assessment) { return user.role === 'student' && String(user.institution) === String(assessment.institution) && user.classLevel === assessment.classLevel && (!assessment.section || assessment.section === user.section); }
module.exports = { publicQuestion, cleanAnswers, scoreAttempt, studentAudience, mayTake };
