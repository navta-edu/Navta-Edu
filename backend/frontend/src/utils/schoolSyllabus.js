import syllabus from '../../../config/ncertSchoolSyllabus.json';
import tracker from '../../../config/syllabusTracker.json';

// The browser and all upload tools use the same reviewed NCERT edition.
export const SCHOOL_CHAPTERS = Object.fromEntries(
  ['Science', 'Social Science', 'Maths'].map(subject => [subject,
    Object.fromEntries(Object.entries(syllabus.classes).map(([classLevel, subjects]) => [
      classLevel, [...new Set([
        ...subjects[subject].books.flatMap(book => book.chapters),
        ...Object.keys(tracker[classLevel]?.[subject] || {}),
      ])],
    ])),
  ]),
);

export const SCHOOL_SUBJECT_EXAMS = {
  Science: ['Boards'],
  'Social Science': ['Boards'],
};

export const SCHOOL_SYLLABUS_EDITION = {
  academicYear: syllabus.academicYear,
  verifiedOn: syllabus.verifiedOn,
  catalogVersion: syllabus.catalogVersion,
};

export function subjectsForPreparation(classLevel, exam = 'Boards') {
  const classProvided = classLevel !== undefined && classLevel !== null && String(classLevel).trim() !== '';
  classLevel = normalizeSchoolClass(classLevel);
  if (classProvided && !classLevel) return [];
  if (classLevel === 'Class 11 + Class 12') classLevel = 'Class 11';
  if (!classLevel) return exam === 'NEET' ? ['Physics', 'Chemistry', 'Biology'] : exam === 'JEE'
    ? ['Physics', 'Chemistry', 'Maths'] : ['Physics', 'Chemistry', 'Maths', 'Biology', 'Science', 'Social Science'];
  if (!['Class 11', 'Class 12'].includes(classLevel)) return syllabus.classes[classLevel] && exam === 'Boards' ? ['Science', 'Maths', 'Social Science'] : [];
  return exam === 'NEET' ? ['Physics', 'Chemistry', 'Biology'] : exam === 'JEE'
    ? ['Physics', 'Chemistry', 'Maths'] : ['Physics', 'Chemistry', 'Maths', 'Biology'];
}

export function classesForPreparation(subject, exam = '') {
  const canonical = normalizeSchoolSubject(subject);
  const school = Object.keys(SCHOOL_CHAPTERS[canonical] || {});
  const senior = ['Physics', 'Chemistry', 'Maths', 'Biology'].includes(canonical) ? ['Class 11', 'Class 12'] : [];
  if (exam === 'NEET') return canonical !== 'Maths' ? senior : [];
  if (exam === 'JEE') return canonical !== 'Biology' ? senior : [];
  return [...school, ...senior];
}

export function examsForPreparation(subject, classLevel = '') {
  const classProvided = classLevel !== undefined && classLevel !== null && String(classLevel).trim() !== '';
  classLevel = normalizeSchoolClass(classLevel);
  if (classProvided && !classLevel) return [];
  if (classLevel === 'Class 11 + Class 12') classLevel = 'Class 11';
  const name = normalizeSchoolSubject(subject);
  if (!name) return [];
  if (['Science', 'Social Science'].includes(name)) return !classLevel || syllabus.classes[classLevel] ? ['Boards'] : [];
  if (classLevel && !['Class 11', 'Class 12'].includes(classLevel)) return name === 'Maths' && syllabus.classes[classLevel] ? ['Boards'] : [];
  return name === 'Maths' ? ['JEE', 'Boards'] : name === 'Biology' ? ['NEET', 'Boards'] : ['NEET', 'JEE', 'Boards'];
}

export function normalizeSchoolSubject(value) {
  const name = String(value || '').trim();
  const key = name.toLowerCase().replace(/[\s._-]+/g, '');
  return ({ physics:'Physics', chemistry:'Chemistry', math:'Maths', maths:'Maths', mathematics:'Maths', bio:'Biology', biology:'Biology', science:'Science', generalscience:'Science', sst:'Social Science', socialscience:'Social Science', socialstudies:'Social Science' })[key] || name;
}

export function normalizeSchoolClass(value = '') {
  if (value === 'Class 11 + Class 12') return value;
  const compact = String(value || '').trim().toLowerCase().replace(/\s+/g, '').replace(/^(class|grade)/, '');
  const roman = {vi:6,vii:7,viii:8,ix:9,x:10,xi:11,xii:12};
  const number = roman[compact] || (/^(?:[6-9]|1[0-2])$/.test(compact) ? Number(compact) : 0);
  return number ? `Class ${number}` : '';
}

// Authors can choose the grade first or change it after picking a subject.
// Student pickers keep their stricter, subject-specific catalogue above.
const juniorClasses = Object.keys(SCHOOL_CHAPTERS.Science);
const seniorClasses = ['Class 11', 'Class 12'];
export function authoringClasses(_subject, exam) {
  return ['NEET', 'JEE'].includes(exam) ? seniorClasses : [...juniorClasses, ...seniorClasses];
}

export function authoringSubjects(classLevel) {
  return subjectsForPreparation(classLevel, 'Boards');
}

export function authoringExams(subject, classLevel) {
  if (juniorClasses.includes(classLevel)) return ['Boards'];
  return subject ? examsForPreparation(subject, classLevel) : ['Boards', 'NEET', 'JEE'];
}

export function normalizeAuthoringScope(scope = {}) {
  const classLevel = normalizeSchoolClass(scope.classLevel);
  const junior = juniorClasses.includes(classLevel);
  let subject = normalizeSchoolSubject(scope.subject);
  if (junior && ['Physics', 'Chemistry', 'Biology'].includes(subject)) subject = 'Science';
  if (!authoringSubjects(classLevel).includes(subject)) subject = '';
  const exams = authoringExams(subject, classLevel);
  const exam = junior ? 'Boards' : exams.includes(scope.exam) ? scope.exam : '';
  const chapter = subject && classLevel && (!junior || SCHOOL_CHAPTERS[subject]?.[classLevel]?.includes(scope.chapter))
    ? scope.chapter || '' : '';
  return { ...scope, subject, classLevel, exam, chapter };
}

export function changeAuthoringScope(previous, field, value) {
  const next = { ...previous, [field]: value };
  if (['subject', 'classLevel'].includes(field) && previous[field] !== value) next.chapter = '';
  return normalizeAuthoringScope(next);
}
