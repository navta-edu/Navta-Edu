const test = require('node:test');
const assert = require('node:assert/strict');
const catalog = require('../config/ncertSchoolSyllabus.json');
const chapters = require('../config/navtaChapters');
const subjects = require('../services/schoolSubjects');
const { validateDetectedQuestion } = require('../services/navtaAIImportService');
const revision = require('../services/chapterRevisionImport');

test('school subject and class aliases resolve consistently across syllabus and authoring', () => {
  for (const value of ['SST', 'S.S.T.', 'social science', 'Social Studies']) {
    assert.equal(subjects.normalizeSubject(value), 'Social Science');
    assert.equal(chapters.getChaptersForSubject(value, 'IX').length, 35);
  }
  for (const [value, expected] of [['Mathematics','Maths'], ['BIO','Biology'], ['General Science','Science']]) {
    assert.equal(subjects.normalizeSubject(value), expected);
  }
  for (const [value, expected] of [[6,'Class 6'], ['Class VIII','Class 8'], ['Grade 10','Class 10'], ['XII','Class 12']]) {
    assert.equal(subjects.normalizeClass(value), expected);
    assert.equal(chapters.normalizeClassName(value), expected);
  }
  for (const value of ['Class 5','Class 13','Class 111','Class 9.5',null,{}]) assert.equal(subjects.normalizeClass(value), '');
});

test('all five NCERT school classes match verified official book chapter counts', () => {
  const counts = {
    'Class 6': { Maths:10, Science:12, 'Social Science':14 },
    'Class 7': { Maths:15, Science:12, 'Social Science':20 },
    'Class 8': { Maths:14, Science:13, 'Social Science':15 },
    'Class 9': { Maths:14, Science:13, 'Social Science':15 },
    'Class 10': { Maths:14, Science:13, 'Social Science':22 },
  };
  assert.deepEqual(Object.keys(catalog.classes), Object.keys(counts));
  let books = 0, total = 0;
  for (const [classLevel, bySubject] of Object.entries(counts)) {
    for (const [subject, expected] of Object.entries(bySubject)) {
      const section = catalog.classes[classLevel][subject];
      const names = section.books.flatMap(book => book.chapters);
      assert.equal(names.length, expected, `${subject} ${classLevel}`);
      assert.equal(new Set(names).size, expected, `${subject} ${classLevel} has no duplicate chapter names`);
      // Extra tracker chapters may follow the book contents, but none of the
      // original positional IDs can move.
      assert.deepEqual(chapters.getChaptersForSubject(subject, classLevel).slice(0, expected), names);
      for (const book of section.books) {
        books++;
        assert.match(book.source, /^https:\/\/ncert\.nic\.in\/textbook\/pdf\/[a-z0-9]+\.pdf$/);
        assert.ok(book.firstEdition && book.edition && book.contentsPages.length);
      }
      total += names.length;
    }
  }
  assert.equal(books, 24);
  assert.equal(total, 216);
});

test('2026 textbook coverage remains available alongside the tracker', () => {
  const grade8 = chapters.getSyllabusMetadata('SST', '8');
  assert.equal(grade8.books[1].firstEdition, 'June 2026');
  assert.ok(grade8.books[1].chapters.includes('The Role of the Judiciary in Our Society'));
  const grade9 = catalog.classes['Class 9'];
  assert.deepEqual(grade9.Maths.books.map(book => [book.title, book.firstEdition]), [['Ganita Manjari','April 2026'], ['Ganita Manjari','August 2026']]);
  assert.equal(grade9.Science.books[0].title, 'Exploration');
  assert.equal(grade9['Social Science'].books[1].firstEdition, 'September 2026');
  assert.ok(chapters.getChaptersForSubject('Science','9').includes('Earth as a System: Energy, Matter, and Life'));
  assert.ok(chapters.getChaptersForSubject('Science','9').includes('The Fundamental Unit of Life (Cell)'));
  assert.ok(!chapters.getChaptersForSubject('Maths','10').includes('Constructions'));
  assert.ok(!chapters.getChaptersForSubject('Science','10').includes('Sources of Energy'));
  grade8.books[1].chapters.length = 0;
  assert.equal(chapters.getSyllabusMetadata('SST','8').books[1].chapters.length, 8, 'metadata is not a mutable catalog reference');
});

test('tracker adds 44 titles without duplicates and accepts scoped aliases in scanned questions', () => {
  const entries = require('../config/syllabusTracker.json');
  let added = 0;
  for (const [level, subjects] of Object.entries(catalog.classes)) {
    for (const [subject, section] of Object.entries(subjects)) {
      const all = chapters.getChaptersForSubject(subject, level);
      const original = section.books.flatMap(book => book.chapters);
      added += all.length - original.length;
      assert.deepEqual(all, [...new Set([...original, ...Object.keys(entries[level]?.[subject] || {})])]);
    }
  }
  assert.equal(added, 44);
  assert.ok(chapters.Maths['Class 8'].includes('Algebraic Expressions'));
  assert.equal(chapters.getStructuredChapters('Maths','9').find(x => x.name === 'Quadrilaterals')._id, 'maths-class-9-11');
  assert.equal(chapters.canonicalChapterName('Maths',8,'The Baudhāyana–Pythagoras Theorem'), 'The Baudhayana-Pythagoras Theorem');
  assert.equal(chapters.canonicalChapterName('Maths',9,'Triangles'), 'Triangles (Congruence)');
  assert.equal(chapters.canonicalChapterName('Maths',10,'Triangles'), 'Triangles');
  assert.equal(chapters.canonicalChapterName('SST',10,'The Making of a Global World (Subtopics 1–1.3)'), 'The Making of a Global World');
  assert.equal(chapters.getTrackerEntry('SST',10,'Consumer Rights').assessment,'Project/Internal');
  assert.equal(chapters.getTrackerEntry('SST',9,'The French Revolution').unit,'History');
  for (const [subject, chapter, expected] of [['Science','The Fundamental Unit of Life','The Fundamental Unit of Life (Cell)'],['SST','The French Revolution'],['Maths','Polynomials']]) {
    const record = validateDetectedQuestion({ question:'Describe one important idea in this chapter.', subject, classLevel:'IX', exam:'Boards', chapter, questionType:'short', difficulty:'Easy', options:[] });
    assert.equal(record.valid, true, record.reasons.join('; '));
    assert.equal(record.question.chapter,expected || chapter);
  }
});

test('all 51 senior biology and chemistry chapters include class-specific unit and topic details', () => {
  let count = 0;
  for (const subject of ['Biology','Chemistry']) for (const level of ['Class 11','Class 12']) {
    chapters[subject][level].forEach((title,index) => {
      const info = chapters.getTrackerEntry(subject,level,title);
      assert.equal(info.number,index+1);
      assert.ok(info.topics && info.unit);
      count++;
    });
  }
  assert.equal(count,51);
  assert.match(chapters.getTrackerEntry('Biology',11,'Biomolecules').topics,/lipids/);
  assert.match(chapters.getTrackerEntry('Chemistry',12,'Biomolecules').topics,/hormones/);
});

test('senior syllabus identifiers and entrance subject restrictions remain valid', () => {
  assert.equal(chapters.getChaptersForSubject('Physics','11').length, 14);
  assert.equal(chapters.getChaptersForSubject('Chemistry','12').length, 10);
  assert.equal(chapters.getChaptersForSubject('Biology','11').length, 19);
  assert.equal(chapters.getStructuredChapters('Physics','12').find(row => row.name === 'Atoms')._id, 'physics-class-12-11');
  assert.deepEqual(chapters.getClassesForSubject('Science'), ['Class 6','Class 7','Class 8','Class 9','Class 10']);
  for (const subject of ['Science','Social Science']) {
    assert.equal(subjects.isPreparationSubject(subject,'Class 8','Boards'), true);
    for (const exam of ['NEET','JEE']) {
      assert.equal(subjects.isPreparationSubject(subject,'Class 8',exam), false);
      assert.equal(subjects.isPreparationSubject(subject,'Class 11',exam), false);
    }
  }
  assert.equal(subjects.isPreparationSubject('Maths','Class 11','NEET'), false);
  assert.equal(subjects.isPreparationSubject('Biology','Class 12','JEE'), false);
  assert.deepEqual(subjects.subjectsForClass('Class 10','Boards'), ['Science','Maths','Social Science']);
  assert.deepEqual(subjects.subjectsForClass('Class 12','NEET'), ['Physics','Chemistry','Biology']);
});

test('question scanning accepts school aliases/current chapters and rejects a different edition or entrance scope', () => {
  const raw = { question:'Explain the role of the judiciary.', subject:'S.S.T.', classLevel:'VIII', exam:'Boards',
    chapter:'The Role of the Judiciary in Our Society', questionType:'short', difficulty:'Easy', options:[] };
  const result = validateDetectedQuestion(raw);
  assert.equal(result.valid, true, result.reasons.join('; '));
  assert.equal(result.question.subject, 'Social Science');
  assert.equal(result.question.classLevel, 'Class 8');
  assert.equal(validateDetectedQuestion({ ...raw, exam:'JEE', questionType:'mcq', options:['First','Second','Third','Fourth'], correctAnswer:0 }).valid, false);
  assert.equal(validateDetectedQuestion({ ...raw, chapter:'The Indian Constitution' }).valid, false);
  const science = validateDetectedQuestion({ ...raw, subject:'Science', classLevel:'Class 6', chapter:"Nature's Treasures" });
  assert.equal(science.valid, true, science.reasons.join('; '));
  assert.equal(science.question.chapter, 'Nature’s Treasures', 'punctuation aliases preserve the current chapter identity');
});

test('junior scans use the selected class and its Science chapters even when the model predicts a senior exam', () => {
  const raw = { question: 'Which statement is correct?', classLevel: 'XI', exam: 'NEET',
    questionType: 'mcq', options: ['First','Second','Third','Fourth'], correctAnswer: 1 };
  for (const classLevel of chapters.getClassesForSubject('Science')) {
    const chapter = chapters.getChaptersForSubject('Science', classLevel)[0];
    for (const subject of ['Biology', 'Chemistry', 'Physics']) {
      assert.equal(subjects.isPreparationSubject(subject, classLevel, 'Boards'), true, 'legacy records remain readable');
      for (const hints of [{ classLevel }, { classLevel, subject, exam: 'Boards' }]) {
        const result = validateDetectedQuestion({ ...raw, subject, chapter }, hints);
        assert.equal(result.valid, true, result.reasons.join(', '));
        assert.equal(result.question.subject, 'Science');
        assert.equal(result.question.classLevel, classLevel);
        assert.equal(result.question.exam, 'Boards');
        assert.equal(result.question.chapter, chapter);
      }
    }
  }
  const junior = { ...raw, subject: 'Biology', classLevel: 'IX', chapter: 'The Fundamental Unit of Life', exam: 'Boards' };
  const auto = validateDetectedQuestion(junior);
  assert.equal(auto.valid, true);
  assert.equal(auto.question.subject, 'Science');
  assert.equal(auto.question.chapter, 'The Fundamental Unit of Life (Cell)');
  assert.equal(validateDetectedQuestion({ ...junior, chapter: 'Atoms' }).valid, false);
  for (const exam of ['NEET', 'JEE']) {
    for (const questionType of ['mcq', 'short']) {
      assert.equal(validateDetectedQuestion({ ...junior, questionType }, { exam, classLevel: 'IX' }).valid, false);
    }
  }
  for (const [subject, chapter, exam] of [['Biology', 'Biomolecules', 'NEET'], ['Physics', 'Units and Measurements', 'JEE']]) {
    const result = validateDetectedQuestion({ ...raw, subject, chapter, exam });
    assert.equal(result.valid, true, result.reasons.join(', '));
    assert.equal(result.question.subject, subject);
    assert.equal(result.question.exam, exam);
  }
});

test('Tocho classifies all three junior subjects and rejects invalid school exam hints', () => {
  const { classifyQuestion } = require('../services/tochoScan');
  for (const subject of ['Science', 'Social Science', 'Maths']) {
    const chapter = chapters.getChaptersForSubject(subject, 'Class 8')[0];
    const item = { subject: subject === 'Science' ? 'Physics' : subject, classLevel: 'Class 12', exam: 'JEE',
      questionType: 'mcq', options: ['First','Second','Third','Fourth'], chapter };
    const school = classifyQuestion(item, { classLevel: 'Class 8' });
    assert.equal(school.subject, subject);
    assert.equal(school.exam, 'Boards');
    assert.equal(school.classLevel, 'Class 8');
    assert.equal(school.chapter, chapter);
    assert.equal(classifyQuestion(item, { classLevel: 'Class 8', exam: 'NEET' }), null);
    assert.equal(classifyQuestion({ ...item, questionType: 'short' }, { classLevel: 'Class 8', exam: 'JEE' }), null);
  }
});

test('Tocho checks school hints before starting a book upload and stores the combined Science subject', async t => {
  const { admin } = require('../routes/tochoRoutes');
  const books = require('../services/tochoBooks');
  const create = t.mock.method(books, 'createJob', async ({ hints }) => ({ hints }));
  const handler = admin.stack.find(layer => layer.route?.path === '/jobs' && layer.route.methods.post).route.stack[0].handle;
  async function upload(hints) {
    const res = { status(code) { this.code = code; return this; }, json(data) { this.data = data; } };
    await handler({ user: { _id: 'admin' }, body: { fileName: 'book.pdf', size: 200, fingerprint: 'a'.repeat(64), hints } }, res, assert.fail);
    return res;
  }
  const chapter = chapters.getChaptersForSubject('Science', 'Class 10')[0];
  const result = await upload({ classLevel: 'Class 10', subject: 'Biology', chapter });
  assert.equal(result.code, 201);
  assert.deepEqual(result.data.job.hints, { subject: 'Science', classLevel: 'Class 10', exam: 'Boards', chapter });
  assert.equal((await upload({ classLevel: 'Class 6', exam: 'JEE' })).code, 400);
  assert.equal((await upload({ subject: 'Social Science', exam: 'NEET' })).code, 400);
  assert.equal(create.mock.callCount(), 1);
});

test('manual and PDF revision identities support school chapters only for Boards', () => {
  for (const subject of ['Maths','Science','Social Science']) {
    const key = { subject, classLevel:'Class 9', exam:'Boards', chapter:chapters.getChaptersForSubject(subject,'Class 9')[0] };
    assert.deepEqual(revision.identity(key), key);
    assert.equal(revision.identity({ ...key, exam:'NEET' }), null);
    assert.equal(revision.identity({ ...key, exam:'JEE' }), null);
  }
});

test('current chapter API reuses existing IDs, excludes legacy choices by default, and keeps legacy records available explicitly', async t => {
  const Subject = require('../models/Subject');
  const Chapter = require('../models/Chapter');
  const router = require('../routes/contentRoutes');
  const handler = router.stack.find(layer => layer.route?.path === '/navta-chapters').route.stack[0].handle;
  const id = '507f1f77bcf86cd799439011';
  const dbSubject = {_id:id, name:'Science'};
  const chain = value => ({ select(){return this;},populate(){return this;},sort(){return this;},lean:async()=>value });
  t.mock.method(Subject,'find',()=>chain([dbSubject]));
  t.mock.method(Subject,'findOne',()=>chain(dbSubject));
  const records = [
    {_id:'507f1f77bcf86cd799439012',title:"Nature's Treasures",classLevel:'Class 6',subject:dbSubject,examination:'Boards'},
    {_id:'507f1f77bcf86cd799439013',title:'Food: Where Does It Come From?',classLevel:'Class 6',subject:dbSubject,examination:'Boards'},
  ];
  t.mock.method(Chapter,'find',()=>chain(records));
  async function read(extra = {}) {
    let payload;
    await handler({query:{subject:'Science',classLevel:'Class 6',exam:'Boards',...extra}}, {status(code){assert.equal(code,200);return this;},json(value){payload=value;return value;}});
    return payload;
  }
  const current = await read();
  assert.equal(current.data.length, 12);
  assert.equal(current.data.find(item => item.title === 'Nature’s Treasures')._id, records[0]._id);
  assert.equal(current.data.some(item => item.title === records[1].title), false);
  assert.equal(current.syllabus.academicYear, '2026-27');
  assert.equal(records[0].title, "Nature's Treasures", 'database records are never renamed during reads');
  const legacy = await read({includeLegacy:'true'});
  assert.equal(legacy.data.find(item => item._id === records[1]._id).isCurrentSyllabus, false);
  assert.equal(legacy.data.length, 13);
  records.length = 0;
  const nine = await read({classLevel:'Class 9'});
  assert.equal(nine.data.length, 25);
  assert.equal(nine.data.find(row => row.title === 'Gravitation').syllabusInfo.unit, 'Physics');
});

test('student curriculum includes school defaults without writing or replacing database subject IDs', async t => {
  const Subject = require('../models/Subject');
  const controller = require('../controllers/curriculumController');
  const stored = {_id:'507f1f77bcf86cd799439011',name:'Mathematics',classes:[],preparationMethods:[]};
  const chain = {populate(){return this;},sort(){return this;},lean:async()=>[stored]};
  t.mock.method(Subject,'find',()=>chain);
  t.mock.method(Subject,'create',()=>{throw new Error('Catalog reads must never create database records');});
  let payload;
  await controller.listSubjects({query:{includeDefaults:'true'}},{json(value){payload=value;}});
  assert.equal(payload.data.find(row=>row.name==='Maths')._id, stored._id);
  assert.deepEqual(payload.data.find(row=>row.name==='Social Science').classes.map(item=>item.name), ['Class 6','Class 7','Class 8','Class 9','Class 10']);
  assert.deepEqual(payload.data.find(row=>row.name==='Science').preparationMethods.map(item=>item.name), ['Boards']);
  await controller.listSubjects({query:{}},{json(value){payload=value;}});
  assert.deepEqual(payload.data,[stored],'admin subject mapping remains backed by actual database records');
});
