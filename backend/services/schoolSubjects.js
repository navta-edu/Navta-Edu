// Canonical academic subjects shared by authoring, imports and syllabus lookups.
// Existing junior Physics/Chemistry/Biology Boards records remain readable.
const SUBJECTS = Object.freeze(['Physics', 'Chemistry', 'Maths', 'Biology', 'Science', 'Social Science']);
const SCHOOL_SUBJECTS = Object.freeze(['Science', 'Maths', 'Social Science']);
const SENIOR_SUBJECTS = Object.freeze(['Physics', 'Chemistry', 'Maths', 'Biology']);
const CLASS_LEVELS = Object.freeze(require('../config/classLevels.json'));
const { SENIOR_CLASSES } = require('./preparationScope');
const aliases = Object.freeze({
  physics: 'Physics', chemistry: 'Chemistry', maths: 'Maths', math: 'Maths', mathematics: 'Maths',
  biology: 'Biology', bio: 'Biology', science: 'Science', generalscience: 'Science',
  socialscience: 'Social Science', socialsciences: 'Social Science', socialstudies: 'Social Science', sst: 'Social Science',
});
function normalizeSubject(value = '') {
  return typeof value === 'string' ? aliases[value.trim().toLowerCase().replace(/[\s._-]+/g, '')] || '' : '';
}
function normalizeClass(value = '') {
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  const raw = String(value).trim().toLowerCase().replace(/\s+/g, '');
  const roman = { vi: 6, vii: 7, viii: 8, ix: 9, x: 10, xi: 11, xii: 12 };
  const clean = raw.replace(/^(?:class|grade)/, '');
  const number = roman[clean] || (/^(?:[6-9]|1[0-2])$/.test(clean) ? Number(clean) : 0);
  return number ? 'Class ' + number : '';
}
function isSchoolClass(value) {
  const level = normalizeClass(value);
  return Boolean(level && !SENIOR_CLASSES.includes(level));
}
// New scans use the combined school Science syllabus. Keep legacy subject
// names intact when reading questions that were saved under individual branches.
function normalizeScanSubject(subject, classLevel) {
  const name = normalizeSubject(subject);
  return isSchoolClass(classLevel) && ['Physics', 'Chemistry', 'Biology'].includes(name) ? 'Science' : name;
}
function isPreparationSubject(subject, classLevel, exam) {
  const name = normalizeSubject(subject);
  const schoolClass = normalizeClass(classLevel);
  if (!name || !schoolClass || !['Boards', 'NEET', 'JEE'].includes(exam)) return false;
  if (!SENIOR_CLASSES.includes(schoolClass)) return exam === 'Boards';
  if (!SENIOR_SUBJECTS.includes(name)) return false;
  return exam === 'Boards' || exam === 'NEET' && name !== 'Maths' || exam === 'JEE' && name !== 'Biology';
}
function subjectsForClass(classLevel = '', exam = 'Boards') {
  const schoolClass = normalizeClass(classLevel);
  if (!schoolClass) return [...SUBJECTS];
  const names = SENIOR_CLASSES.includes(schoolClass) ? SENIOR_SUBJECTS : SCHOOL_SUBJECTS;
  return names.filter(subject => isPreparationSubject(subject, schoolClass, exam));
}
module.exports = { SUBJECTS, SCHOOL_SUBJECTS, SENIOR_SUBJECTS, CLASS_LEVELS, normalizeSubject, normalizeClass, isPreparationSubject, subjectsForClass, isSchoolClass, normalizeScanSubject };
