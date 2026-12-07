const formats = {
  mcq: 'mcq', 'very-short': 'short', short: 'short', long: 'long', essay: 'long',
  'fill-blank': 'short', 'true-false': 'short', 'diagram-based': null,
  'assertion-reason': 'mcq', 'case-study': null, numeric: 'mcq', multiple: 'mcq', matching: 'mcq', 'statement-based':'mcq', 'true-false-objective':'mcq',
};
function validateResponseFormat(value, questionType) {
  if (!Object.hasOwn(formats, value) || (formats[value] && formats[value] !== questionType)) {
    throw new Error('Choose a response format compatible with the question type.');
  }
  return value;
}
module.exports = { formats, validateResponseFormat };
