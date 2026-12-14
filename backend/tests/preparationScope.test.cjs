const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');
const scope = require('../services/preparationScope');
const chapterConfig = require('../config/navtaChapters');

function loadWithDependencies(relativePath, dependencies) {
  const filename = path.join(__dirname, '..', relativePath);
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), {
    module, exports: module.exports, console,
    require: (name) => dependencies[name] || {},
  }, { filename });
  return module.exports;
}

function response() {
  return { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
}

const matches = (item, query) => Object.entries(query).every(([key, expected]) => {
  if (key.includes('.')) return true;
  if (expected === null) return item[key] == null;
  if (expected && typeof expected === 'object' && '$in' in expected) return expected.$in.includes(item[key] ?? null);
  return item[key] === expected;
});

function studentController(fixtures) {
  const attempts = [];
  const queries = [];
  const controller = loadWithDependencies('controllers/navtaTestController.js', {
    '../services/preparationScope': scope,
    '../services/schoolSubjects': require('../services/schoolSubjects'),
    '../models/NavtaQuestion': {
      find(query) {
        queries.push(query);
        const result = { select() { return this; }, lean: async () => fixtures.filter((item) => matches(item, query)) };
        return result;
      },
    },
    '../services/navtaAttempts': {
      createAttempt: async (user, mode, setup, questions) => {
        attempts.push({ user, mode, setup, questions });
        return { attemptId: 'attempt', scoringPolicy: {} };
      },
    },
    '../services/navtaStandardQuestions': {
      selectStandardQuestions: async (filter, count) => {
        queries.push(filter);
        const matching = fixtures.filter((item) => matches(item, filter));
        return { questions: matching.slice(0, count), available: matching.length };
      },
      publicQuestion: (question) => question,
    },
  });
  return { controller, attempts, queries };
}

function questions(exam, count, classes = scope.SENIOR_CLASSES) {
  return classes.flatMap((classLevel, classIndex) => Array.from({ length: count }, (_, i) => ({
    _id: (classIndex * count + i + 1).toString(16).padStart(24, '0'),
    subject: 'Physics', exam, classLevel,
    chapter: i % 2 ? 'Optics' : 'Motion',
    difficulty: ['Easy', 'Medium', 'Hard'][i % 3],
    questionType: 'mcq', answerMode: 'single', isActive: true,
    question: 'What is the result?', options: { A: '1', B: '2', C: '3', D: '4' }, correctAnswer: 'A',
  })));
}

for (const exam of ['NEET', 'JEE']) {
  test(`${exam} standard test uses both classes even for a saved single class`, async () => {
    const fixtures = questions(exam, 5).map((question) => ({ ...question, chapter: 'Motion', difficulty: 'Easy' }));
    const { controller, attempts } = studentController(fixtures);
    const res = response();
    await controller.generateTest({ user: { _id: 'student' }, body: {
      subject: 'Physics', exam, classLevel: 'Class 11', chapter: 'Motion', difficulty: 'Easy', questionType: 'mcq', duration: exam === 'JEE' ? 20 : 10,
    } }, res);
    assert.equal(res.statusCode, 200, res.body?.message);
    assert.equal(res.body.test.totalQuestions, 10);
    assert.equal(res.body.test.classLevel, scope.COMBINED_SENIOR_CLASS);
    assert.deepEqual([...new Set(attempts[0].questions.map((question) => question.classLevel))].sort(), ['Class 11', 'Class 12']);
  });
}

for (const classLevel of ['Class 6', 'Class 10', ...scope.SENIOR_CLASSES]) {
  test(`Boards ${classLevel} questions remain separate`, async () => {
    const fixtures = questions('Boards', 10, ['Class 6', 'Class 10', ...scope.SENIOR_CLASSES]).map((question) => ({ ...question, chapter: 'Motion', difficulty: 'Easy' }));
    const { controller, attempts } = studentController(fixtures);
    const res = response();
    await controller.generateTest({ user: { _id: 'student' }, body: {
      subject: 'Physics', exam: 'Boards', classLevel, chapter: 'Motion', difficulty: 'Easy', questionType: 'mcq', duration: 10,
    } }, res);
    assert.equal(res.statusCode, 200, res.body?.message);
    assert.equal(res.body.test.classLevel, classLevel);
    assert.ok(attempts[0].questions.every((question) => question.classLevel === classLevel));
  });
}

test('Boards cannot request a combined class test', async () => {
  const { controller, attempts } = studentController([]);
  const res = response();
  await controller.generateTest({ body: { subject: 'Physics', exam: 'Boards', classLevel: scope.COMBINED_SENIOR_CLASS, chapter: 'Motion', difficulty: 'Easy' } }, res);
  assert.equal(res.statusCode, 400);
  assert.equal(attempts.length, 0);
});

for (const action of ['generateBossBattle', 'generateRevengeBattle']) {
  test(`${action} combines chapters from both classes`, async () => {
    const { controller, attempts } = studentController(questions('NEET', 12));
    const res = response();
    await controller[action]({ user: { _id: 'student' }, body: {
      subject: 'Physics', exam: 'NEET', classLevel: scope.COMBINED_SENIOR_CLASS, chapters: ['Motion', 'Optics'], totalQuestions: 15,
    } }, res);
    assert.equal(res.statusCode, 200, JSON.stringify(res.body));
    assert.equal(attempts[0].setup.classLevel, scope.COMBINED_SENIOR_CLASS);
    assert.equal(attempts[0].questions.length, 15);
    assert.deepEqual([...new Set(attempts[0].questions.map((question) => fixturesClass(question._id)))].sort(), ['Class 11', 'Class 12']);
  });
}

function fixturesClass(id) { return parseInt(id, 16) <= 12 ? 'Class 11' : 'Class 12'; }

test('combined syllabus includes both classes while explicit upload class stays separate', async () => {
  const handlers = {};
  const router = { use() {}, get: (route, ...functions) => { handlers[route] = functions.at(-1); } };
  const queries = [];
  loadWithDependencies('routes/contentRoutes.js', {
    express: { Router: () => router },
    '../services/preparationScope': scope,
    '../config/navtaChapters': chapterConfig,
    '../services/subjectCatalog': { name: (value) => value, ids: async () => ['physics'] },
    '../models/Subject': {
      findOne: () => ({ lean: async () => ({ _id: 'physics', name: 'Physics' }) }),
      findById: () => ({ lean: async () => ({ _id: 'physics', name: 'Physics' }) }),
    },
    '../models/Chapter': { find: (query) => { queries.push(query); return { populate() { return this; }, sort() { return this; }, lean: async () => [] }; } },
  });
  const combined = response();
  await handlers['/navta-chapters']({ query: { subject: 'Physics', classLevel: scope.COMBINED_SENIOR_CLASS, exam: 'NEET' } }, combined);
  assert.equal(combined.statusCode, 200);
  assert.deepEqual([...new Set(combined.body.data.map((chapter) => chapter.classLevel))].sort(), ['Class 11', 'Class 12']);
  assert.equal(JSON.stringify(queries[0].classLevel), JSON.stringify({ $in: scope.SENIOR_CLASSES }));
  const separate = response();
  await handlers['/navta-chapters']({ query: { subject: 'Physics', classLevel: 'Class 11', exam: 'NEET' } }, separate);
  assert.ok(separate.body.data.every((chapter) => chapter.classLevel === 'Class 11'));
  assert.equal(queries[1].classLevel, 'Class 11');
});

test('student chapter selector combines the static syllabus without changing boards', async () => {
  const helper = await import(pathToFileURL(path.join(__dirname, '../frontend/src/utils/preparationScope.js')));
  assert.equal(helper.studentPreparationClass('NEET', 'Class 11'), scope.COMBINED_SENIOR_CLASS);
  assert.equal(helper.studentPreparationClass('Boards', 'Class 12'), 'Class 12');
  assert.equal(helper.studentPreparationClass('JEE'), scope.COMBINED_SENIOR_CLASS);
  assert.equal(helper.studentPreparationClass('Boards'), '');
  assert.equal(helper.studentPreparationClass('Boards', 'Class 10'), 'Class 10');
  assert.equal(helper.studentPreparationClass('Olympiad', 'Foundation'), 'Foundation');
  const syllabus = { Physics: { 'Class 11': ['Motion'], 'Class 12': ['Optics'] } };
  assert.deepEqual(helper.preparationChapterNames(syllabus, 'Physics', scope.COMBINED_SENIOR_CLASS), ['Motion', 'Optics']);
  assert.deepEqual(helper.preparationChapterNames(syllabus, 'Physics', 'Class 11'), ['Motion']);
});
