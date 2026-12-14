const test = require('node:test');
const assert = require('node:assert/strict');
const { duplicateHash, duplicateFingerprint, imageIdentity, protectedGroup } = require('../services/questionDuplicateKey');
const Question = require('../models/NavtaQuestion');
const base = extra => ({ subject: 'Physics', classLevel: 'Class 11', exam: 'Boards', chapter: 'Units and Measurements',
  questionType: 'mcq', answerMode: 'single', question: 'What is the SI base unit of length?',
  options: ['metre', 'second', 'kelvin', 'ampere'], correctAnswer: 0, ...extra });

test('exact fingerprints ignore decorative question numbering and whitespace, not scientific content', () => {
  assert.equal(duplicateHash(base()), duplicateHash(base({ question: 'Q.12)  What is the SI base unit of length?  ' })));
  assert.equal(duplicateHash(base()), duplicateHash(base({ question: '4. What  is the SI base unit of length?' })));
  for (const [a, b] of [['A 100 N force', 'A 1000 N force'], ['Co', 'CO'], ['$x^{-2}$', '$x^{2}$'], ['+2 V', '-2 V'], ['1.2 m', '2 m']]) {
    assert.notEqual(duplicateHash(base({ question: a })), duplicateHash(base({ question: b })));
  }
});
test('answer indices, numerical tolerances, option ordering and marking schemes remain distinct', () => {
  assert.notEqual(duplicateHash(base()), duplicateHash(base({ correctAnswer: 1 })));
  assert.notEqual(duplicateHash(base()), duplicateHash(base({ options: ['second', 'metre', 'kelvin', 'ampere'], correctAnswer: 1 })));
  assert.notEqual(duplicateHash(base()), duplicateHash(base({ maxMarks: 2 })));
  assert.notEqual(duplicateHash(base()), duplicateHash(base({ explanation: 'A different marking explanation.' })));
  const numeric = base({ answerMode: 'numeric', options: [], numericAnswer: { value: 1, tolerance: 0.1 } });
  assert.notEqual(duplicateHash(numeric), duplicateHash({ ...numeric, numericAnswer: { value: 1, tolerance: 0.01 } }));
});
test('subject, preparation, class and chapter changes cannot be automatically removed as copies', () => {
  for (const changes of [{ subject: 'Maths' }, { exam: 'NEET' }, { classLevel: 'Class 12' }, { chapter: 'Thermodynamics' }]) {
    assert.notEqual(duplicateHash(base()), duplicateHash(base(changes)));
  }
});
test('diagram content hashes can match reuploads, while missing or different diagrams remain distinct', () => {
  const imageContentHash = 'a'.repeat(64);
  const first = base({ questionImage: { url: 'https://example.test/one.png' }, imageContentHash, hasVisual: true });
  assert.equal(duplicateHash(first), duplicateHash({ ...first, questionImage: { url: 'https://example.test/reupload.png' } }));
  assert.notEqual(duplicateHash(first), duplicateHash({ ...first, imageContentHash: 'b'.repeat(64) }));
  assert.notEqual(duplicateHash(first), duplicateHash(base()));
  assert.equal(duplicateHash(base({ hasVisual: true })), '');
  assert.notDeepEqual(imageIdentity({ ...first, questionImages: [{ url: 'https://example.test/two.png' }] }), imageIdentity(first));
});
test('case-study and multipart groups require manual review rather than partial automatic deletion', () => {
  for (const changes of [{ caseStudy: { id: 'case-1', passage: 'A source passage.', order: 0, size: 2 } }, { caseParts: [{ question: 'Explain this.', marks: 2 }] }]) {
    assert.equal(protectedGroup(base(changes)), true);
    assert.equal(duplicateFingerprint(base(changes)), '');
  }
});
test('matching table labels and texts participate in the exact key', () => {
  const table = { left: [{ label: 'A', text: 'Distance' }], right: [{ label: '1', text: 'metre' }] };
  assert.notEqual(duplicateHash(base({ matchColumns: table })), duplicateHash(base({ matchColumns: { ...table, right: [{ label: '1', text: 'second' }] } })));
});
test('canonical uniqueness is scoped to institution and only indexed when a hash exists', () => {
  const index = Question.schema.indexes().find(([fields]) => fields.institution === 1 && fields.deduplicationHash === 1);
  assert.equal(index[1].unique, true);
  assert.deepEqual(index[1].partialFilterExpression, { deduplicationHash: { $type: 'string' } });
  assert.equal(Question.schema.path('duplicateOf').options.ref, 'NavtaQuestion');
});
