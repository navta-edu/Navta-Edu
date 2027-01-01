import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';

let server, syllabus, api;
before(async () => {
  server = await createServer({ root:path.resolve(import.meta.dirname,'..'), configFile:false, plugins:[react()], server:{middlewareMode:true}, appType:'custom', logLevel:'silent' });
  syllabus = await server.ssrLoadModule('/src/utils/schoolSyllabus.js');
  api = await server.ssrLoadModule('/src/utils/api.js');
});
after(async () => { await server?.close(); });

test('student school pickers show NCERT subjects with Boards and valid class ranges', () => {
  for (let grade = 6; grade <= 10; grade++) {
    const classLevel = `Class ${grade}`;
    assert.deepEqual(syllabus.subjectsForPreparation(classLevel,'Boards'), ['Science','Maths','Social Science']);
    for (const subject of ['Science','Maths','Social Science']) assert.deepEqual(syllabus.examsForPreparation(subject,classLevel), ['Boards']);
    for (const exam of ['NEET','JEE']) assert.deepEqual(syllabus.subjectsForPreparation(classLevel,exam), []);
  }
  assert.deepEqual(syllabus.classesForPreparation('S.S.T.','Boards'), ['Class 6','Class 7','Class 8','Class 9','Class 10']);
  assert.deepEqual(syllabus.classesForPreparation('Science','NEET'), []);
  assert.deepEqual(syllabus.examsForPreparation('Social Science','Class 12'), []);
  for (const subject of ['Physics','Chemistry','Biology']) assert.deepEqual(syllabus.classesForPreparation(subject,'Boards'), ['Class 11','Class 12']);
  assert.equal(syllabus.classesForPreparation('Maths','Boards').length, 7);
});

test('question authors can start with any school grade or a separate science subject', () => {
  const { authoringClasses, authoringExams, authoringSubjects, changeAuthoringScope: select } = syllabus;
  const grades = ['Class 6','Class 7','Class 8','Class 9','Class 10'];
  assert.deepEqual(authoringClasses('', ''), [...grades, 'Class 11', 'Class 12']);
  for (const level of grades) {
    const scope = select({}, 'classLevel', level);
    assert.deepEqual(authoringExams('', level), ['Boards']);
    assert.equal(scope.exam, 'Boards');
    assert.deepEqual(authoringSubjects(level), ['Science', 'Maths', 'Social Science']);
    for (const subject of authoringSubjects(level)) {
      const choice = select(scope, 'subject', subject);
      const chapter = syllabus.SCHOOL_CHAPTERS[subject][level][0];
      assert.ok(chapter);
      assert.deepEqual(select(choice, 'chapter', chapter), { classLevel: level, subject, exam: 'Boards', chapter });
    }
    for (const subject of ['Biology', 'Physics', 'Chemistry']) {
      const previous = { subject, chapter: 'Senior topic', exam: 'Boards', classLevel: 'Class 12', question: 'Keep this text' };
      assert.ok(authoringClasses(subject, 'Boards').includes(level));
      assert.deepEqual(select(previous, 'classLevel', level), {
        classLevel: level, subject: 'Science', exam: 'Boards', chapter: '', question: previous.question
      });
    }
  }
});

test('prepared PDFs and scan reviews keep valid school chapters and reset stale ones', () => {
  const { normalizeAuthoringScope, changeAuthoringScope: select, authoringClasses } = syllabus;
  const saved = normalizeAuthoringScope({ subject:'Biology', classLevel:'IX', chapter:'Tissues', exam:'NEET' });
  assert.deepEqual(saved, { subject:'Science', classLevel:'Class 9', chapter:'Tissues', exam:'Boards' });
  assert.equal(select(saved, 'classLevel', 'Class 7').chapter, '');
  assert.equal(select(saved, 'subject', 'Maths').chapter, '');
  const senior = select(saved, 'classLevel', 'Class 11');
  assert.equal(senior.subject, '');
  assert.equal(senior.chapter, '');
  assert.equal(select(senior, 'subject', 'Biology').classLevel, 'Class 11');
  assert.equal(normalizeAuthoringScope({ ...saved, chapter:'Stale' }).chapter, '');
  assert.deepEqual(authoringClasses('Biology', 'NEET'), ['Class 11', 'Class 12']);
  assert.deepEqual(authoringClasses('Maths', 'JEE'), ['Class 11', 'Class 12']);
});

test('senior entrance pickers keep both classes and exclude unsupported subjects', () => {
  for (const classLevel of ['Class 11','Class 12','Class 11 + Class 12']) {
    assert.deepEqual(syllabus.subjectsForPreparation(classLevel,'NEET'), ['Physics','Chemistry','Biology']);
    assert.deepEqual(syllabus.subjectsForPreparation(classLevel,'JEE'), ['Physics','Chemistry','Maths']);
    assert.deepEqual(syllabus.examsForPreparation('Maths',classLevel), ['JEE','Boards']);
  }
  assert.deepEqual(syllabus.classesForPreparation('Maths','JEE'), ['Class 11','Class 12']);
  assert.deepEqual(syllabus.classesForPreparation('Maths','NEET'), []);
  assert.deepEqual(syllabus.classesForPreparation('Biology','JEE'), []);
  assert.equal(syllabus.normalizeSchoolSubject('Social Studies'), 'Social Science');
  assert.deepEqual(syllabus.subjectsForPreparation('IX','Boards'), ['Science','Maths','Social Science']);
  assert.deepEqual(syllabus.subjectsForPreparation('Class 13','Boards'), []);
});

test('all browser uploaders and student pickers include 216 textbook and 44 extra tracker titles', () => {
  assert.equal(Object.values(syllabus.SCHOOL_CHAPTERS).reduce((n, byClass) => n + Object.values(byClass).reduce((sum,names) => sum + names.length,0),0),260);
  assert.ok(syllabus.SCHOOL_CHAPTERS.Maths['Class 8'].includes('Algebraic Expressions'));
  assert.equal(syllabus.SCHOOL_CHAPTERS.Maths['Class 9'].filter(name=>name === 'Quadrilaterals').length,1);
  assert.ok(syllabus.SCHOOL_CHAPTERS.Science['Class 9'].includes('Matter in Our Surroundings'));
  assert.ok(syllabus.SCHOOL_CHAPTERS['Social Science']['Class 9'].includes('Electoral Politics'));
  assert.equal(syllabus.SCHOOL_CHAPTERS.Maths['Class 7'].length,15);
  assert.ok(syllabus.SCHOOL_CHAPTERS.Science['Class 9'].includes('Earth as a System: Energy, Matter, and Life'));
  assert.deepEqual(syllabus.SCHOOL_SUBJECT_EXAMS, {Science:['Boards'],'Social Science':['Boards']});
});

test('chapter API resolves school IDs and sends legacy selection only when explicitly requested', async t => {
  const requests = [];
  t.mock.method(api.default,'get',async (url, options = {}) => {
    requests.push({url,options});
    return {data:url.endsWith('navta-subjects') ? {subjects:[{_id:'navta-subject-5',name:'Science'}]} : {chapters:[]}};
  });
  await api.contentAPI.getNavtaSubjects();
  await api.contentAPI.getNavtaChapters('navta-subject-5','Class 6','Boards');
  assert.equal(requests.at(-1).options.params.subject,'Science');
  assert.equal(requests.at(-1).options.params.includeLegacy,undefined);
  await api.contentAPI.getNavtaChapters('S.S.T.','Class 8','Boards',{includeLegacy:true});
  assert.equal(requests.at(-1).options.params.subject,'Social Science');
  assert.equal(requests.at(-1).options.params.includeLegacy,'true');
});
