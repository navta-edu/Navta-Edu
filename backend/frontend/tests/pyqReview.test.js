import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reviewQuestion, changeReviewType, pyqReviewError, serializeReview } from '../src/utils/pyqReview.js';

test('PYQ review preserves the original marks and shows a matching table once', () => {
  const table = { leftTitle: 'Plants', rightTitle: 'Parts',
    left: [{ label: 'A', text: 'Carrot' }, { label: 'B', text: 'Spinach' }],
    right: [{ label: '1', text: 'Root' }, { label: '2', text: 'Leaf' }] };
  const row = reviewQuestion({ question: 'Match.\n\nPlants\nA. Carrot\nB. Spinach\n\nParts\n1. Root\n2. Leaf',
    matchColumns: table, responseFormat: 'mcq', options: ['w', 'x', 'y', 'z'], correctAnswer: 0, maxMarks: 2.5 });
  assert.equal(row.responseFormat, 'matching');
  assert.equal(row.question, 'Match.');
  assert.equal(row.maxMarks, 2.5);
  assert.equal(pyqReviewError(row), '');
  assert.match(pyqReviewError({ ...row, matchColumns: {} }), /matching/);
  assert.equal(changeReviewType(row, 'short').matchColumns, undefined);
  const newRow = reviewQuestion({}, { chapter: 'Cells', classLevel: 'Class 9' });
  assert.equal(newRow.chapter, 'Cells');
  assert.equal(changeReviewType(newRow, 'matching').matchColumns.left.length, 4);
});

test('PYQ images remain replaced or removed on save and retries do not re-upload', async () => {
  const file = new File(['image'], 'replacement.png', { type: 'image/png' });
  const image = { url: 'https://example.invalid/old.jpg' };
  const row = reviewQuestion({ _id: 'retained', questionImage: image, questionImages: [image], maxMarks: '7.5' });
  assert.equal(row.questionImages.length, 1);
  row.questionImages = [{ file, id: 'new', altText: 'corrected image' }];
  const cache = new WeakMap();
  let attempts = 0;
  const upload = async () => { attempts++; return { url: 'https://example.invalid/new.png' }; };
  const [saved] = await serializeReview([structuredClone(row)], upload, new WeakMap());
  assert.equal(saved._id, 'retained');
  assert.equal(saved.maxMarks, 7.5);
  assert.equal(saved.questionImage, undefined);
  assert.deepEqual(saved.questionImages, [{ url: 'https://example.invalid/new.png', altText: 'corrected image' }]);
  await serializeReview([row], upload, cache);
  await serializeReview([row], upload, cache);
  assert.equal(attempts, 2);
  const [removed] = await serializeReview([{ ...row, questionImages: [] }], upload, cache);
  assert.deepEqual(removed.questionImages, []);
  assert.equal(removed.questionImage, undefined);
});
