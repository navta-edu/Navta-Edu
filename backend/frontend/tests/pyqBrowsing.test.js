import test from 'node:test';
import assert from 'node:assert/strict';
import { schoolPaperClass, paperMatchesSchoolClass, paperMatchesSubject, paperYears, pyqLoadError, startPYQLoad } from '../src/utils/pyqBrowsing.js';

test('school menu ordinal classes use the same canonical class as saved papers', () => {
  for (const value of ['11th', 'Class 11th', '11', 'Class 11', 'XI']) assert.equal(schoolPaperClass(value), 'Class 11');
  for (const value of ['12th', 'Class 12th', '12', 'Class 12', 'XII']) assert.equal(schoolPaperClass(value), 'Class 12');
  assert.equal(paperMatchesSchoolClass({ classLevel: 'Class 12' }, '12th'), true);
  assert.equal(paperMatchesSchoolClass({ classLevel: 'Class 11' }, '12th'), false);
  assert.equal(paperMatchesSchoolClass({ classLevel: 'XII' }, 'Class 12'), true);
  assert.equal(paperMatchesSchoolClass({ chapter: { classLevel: 'Class 11' } }, '11th'), true);
});

test('unknown and combined classes are not guessed from a title or mixed into Boards', () => {
  for (const value of ['', 'Class 111', 'Class 11 + Class 12']) assert.equal(schoolPaperClass(value), '');
  assert.equal(paperMatchesSchoolClass({ title: 'Physics Class XII', classLevel: '' }, '12th'), false);
  assert.equal(paperMatchesSchoolClass({ classLevel: 'Class 11 + Class 12' }, '11th'), false);
});

test('subject-wise filtering includes legacy IDs from the selected canonical subject only', () => {
  const subjects = [{ _id: 'maths', subjectIds: ['maths', 'old-mathematics'] }, { _id: 'physics' }];
  assert.equal(paperMatchesSubject({ subject: { _id: 'old-mathematics' } }, 'maths', subjects), true);
  assert.equal(paperMatchesSubject({ subject: 'maths' }, 'maths', subjects), true);
  assert.equal(paperMatchesSubject({ subject: { _id: 'physics' } }, 'maths', subjects), false);
  assert.equal(paperMatchesSubject({ paperScope: 'full', subject: null }, 'maths', subjects), false);
  assert.equal(paperMatchesSubject({ subject: 'new' }, 'new', subjects), true);
});

test('uploaded years remain selectable beyond the configured list without duplicates', () => {
  assert.deepEqual(paperYears(['2025', '2026'], [{ year: 2027 }, { year: 2025 }, { year: 'bad' }]), ['2025', '2026', '2027']);
});

test('failed requests produce an error and settle rather than masquerading as no papers', async () => {
  const result = [];
  const request = startPYQLoad(() => Promise.reject({ response: { status: 403 } }), {
    onData: data => result.push(data), onError: error => result.push(pyqLoadError(error)), onFinish: () => result.push('settled'),
  });
  await request.completion;
  assert.deepEqual(result, ['Your account cannot access these papers. Contact your administrator.', 'settled']);
  assert.match(pyqLoadError({ response: { status: 401 } }), /Sign in again/);
  assert.match(pyqLoadError({ code: 'ECONNABORTED' }), /too long/);
  assert.match(pyqLoadError({ code: 'ETIMEDOUT' }), /too long/);
  assert.match(pyqLoadError({ code: 'ERR_NETWORK' }), /connection/);
  assert.match(pyqLoadError({ response: { status: 500, data: { message: 'internal error' } } }), /^The server could not load/);
  assert.match(pyqLoadError(new Error('network')), /Please try again/);
});

test('a slow earlier exam response cannot replace the newly selected exam or its loading state', async () => {
  let resolveOld;
  const result = [];
  const handlers = { onData: data => result.push(data), onError: () => result.push('error'), onFinish: () => result.push('settled') };
  const old = startPYQLoad(() => new Promise(resolve => { resolveOld = resolve; }), handlers);
  await Promise.resolve();
  old.cancel();
  const current = startPYQLoad(() => Promise.resolve({ data: ['NEET paper'] }), handlers);
  await current.completion;
  resolveOld({ data: ['JEE paper'] });
  await old.completion;
  assert.deepEqual(result, [['NEET paper'], 'settled']);
});

test('late failures after leaving a section are ignored; malformed active data is an error', async () => {
  let rejectOld;
  const result = [];
  const handlers = { onData: data => result.push(data), onError: () => result.push('error'), onFinish: () => result.push('settled') };
  const old = startPYQLoad(() => new Promise((resolve, reject) => { rejectOld = reject; }), handlers);
  await Promise.resolve();
  old.cancel();
  rejectOld(new Error('late'));
  await old.completion;
  assert.deepEqual(result, []);
  await startPYQLoad(() => Promise.resolve({ data: null }), handlers).completion;
  assert.deepEqual(result, ['error', 'settled']);
});
