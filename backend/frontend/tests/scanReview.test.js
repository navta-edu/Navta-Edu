import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewKey, sameReview, createReviewWriter } from '../src/utils/reviewStorage.js';
import { validMatchColumns, matchingStem } from '../src/utils/matchingColumns.js';
import { changeScanFormat, newScanQuestion, scanError, setScanImages } from '../src/utils/scanReview.js';
import { savedPaperCopies } from '../src/utils/pyqReview.js';

const columns = {
  leftTitle: 'Column A', rightTitle: 'Column B',
  left: [{ label: 'A', text: 'H' }, { label: 'B', text: 'He' }],
  right: [{ label: '1', text: '2' }, { label: '2', text: '1' }]
};

test('manual additions copy the previous subject without copying the answer or images', () => {
  const previous = { subject: 'Physics', questionImage: { url: '/demo.png' }, correctAnswer: 0 };
  const row = newScanQuestion({ subject: 'Maths', exam: 'JEE' }, previous, 'matching');
  assert.equal(row.subject, 'Physics');
  assert.equal(row.exam, 'JEE');
  assert.equal(row.questionImage, undefined);
  assert.equal(row.correctAnswer, null);
  assert.match(scanError(row), /columns/);
  const edited = { ...row, matchColumns: columns, options: ['A2 B1','A1 B2','A1 B1','A2 B2'] };
  assert.match(scanError(edited), /correct answer/);
  assert.equal(scanError({ ...edited, correctAnswer: 0, maxMarks: 2.5 }), '');
  assert.equal(changeScanFormat(edited, 'mcq').isMatchColumnQuestion, false);
  assert.equal(changeScanFormat(edited, 'short').matchColumns, undefined);
});

test('legacy matching text is displayed once and similar prose is preserved', () => {
  const prompt = 'Match these.\n\nColumn A\nA. H\nB. He\n\nColumn B\n1. 2\n2. 1';
  assert.equal(matchingStem(prompt, columns), 'Match these.');
  assert.equal(matchingStem(prompt + ' unit', columns), prompt + ' unit');
  assert.equal(validMatchColumns({ ...columns, left: [columns.left[0], columns.left[0]] }), false);
});

test('replacing or removing a scan attachment cannot resurrect an old AI crop', () => {
  const one = { url: 'image-a' }, two = { url: 'image-b' };
  const row = { questionImage: one, questionImages: [one, two], originalAIQuestionImage: one, imageUrl: 'image-a' };
  const changed = setScanImages(row, [two]);
  assert.equal(changed.questionImage, two);
  assert.equal(changed.originalAIQuestionImage, null);
  assert.equal(changed.imageUrl, '');
  const cleared = setScanImages(changed, []);
  assert.equal(cleared.hasVisual, false);
  assert.equal(cleared.questionImage, null);
  assert.deepEqual(cleared.questionImages, []);
});

test('drafts are isolated by account, institution and paper, including unsaved File references', () => {
  const key = reviewKey('a', 'i', 'pyq:1');
  assert.notEqual(key, reviewKey('b', 'i', 'pyq:1'));
  assert.notEqual(key, reviewKey('a', 'j', 'pyq:1'));
  assert.notEqual(key, reviewKey('a', 'i', 'pyq:2'));
  assert.equal(reviewKey('', 'i', 'pyq:1'), '');
  const file = new File(['question'], 'scan.txt');
  assert.ok(sameReview({ file, index: 1 }, { file, index: 1 }));
  assert.ok(!sameReview({ file, index: 1 }, { file, index: 2 }));
});

test('older PYQ cleanup identifies only exact saved copies and keeps table, marks and image variants', () => {
  const q = { _id: 'a', question: 'Match these.', questionType: 'mcq', responseFormat: 'matching',
    matchColumns: columns, options: ['A2 B1','A1 B2','A1 B1','A2 B2'], correctAnswer: 0, maxMarks: 4 };
  const rows = [q, { ...q, _id: 'b', sourcePage: 4 }, { ...q, _id: 'c', maxMarks: 2 },
    { ...q, _id: 'd', matchColumns: { ...columns, leftTitle: 'Different' } },
    { ...q, _id: 'e', questionImages: [{ url: '/other' }] }, { ...q, _id: 'f', correctAnswer: 1 }];
  assert.deepEqual(savedPaperCopies(rows), [{ id: 'b', number: 2, original: 1 }]);
});

test('autosave serialises edits and discard supersedes pending writes', async () => {
  const writes = [];
  const done = Promise.withResolvers();
  const write = createReviewWriter('paper', 'r1', state => {
    if (!state.saving) done.resolve(state);
  }, async (key, rev, value) => {
    writes.push([key, rev, value]);
    return value ? { revision: 'r2', savedAt: 1234 } : null;
  });
  write('first');
  write('newer');
  write(null);
  assert.equal((await done.promise).savedAt, null);
  assert.deepEqual(writes, [['paper', 'r1', 'first'], ['paper', 'r2', null]]);
});

test('failed writes show a warning and do not report a saved draft', async () => {
  const done = Promise.withResolvers();
  const write = createReviewWriter('paper', null, state => {
    if (!state.saving) done.resolve(state);
  }, async () => { throw new Error('Quota exceeded'); });
  write('question');
  const status = await done.promise;
  assert.match(status.error, /not saved/);
  assert.ok(!status.savedAt);
});
