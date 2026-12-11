const test = require('node:test');
const assert = require('node:assert/strict');
const PYQ = require('../models/PYQ');
const { normalizeClass } = require('../services/pyqMetadata');
const { getPYQs } = require('../controllers/contentController');
const { isPortalTestRouteAllowed } = require('../services/portalTest');

test('PYQ class normalization accepts school-menu ordinals and legacy Roman class fields', () => {
  for (const value of ['11th', 'Class 11th', '11', 'Class 11', 'XI']) assert.equal(normalizeClass(value), 'Class 11');
  for (const value of ['12th', 'Class 12th', '12', 'Class 12', 'XII']) assert.equal(normalizeClass(value), 'Class 12');
  assert.equal(normalizeClass('Class 11 + Class 12'), 'Class 11 + Class 12');
});

test('school PYQ reads retain correctly tagged Class12 papers without leaking Class11 or unclassified titles', async t => {
  const rows = [{ _id: '12', classLevel: 'Class 12' }, { _id: 'roman', classLevel: 'XII' },
    { _id: 'chapter', chapter: { classLevel: 'Class 12' } }, { _id: '11', classLevel: 'Class 11' },
    { _id: 'missing', title: 'Class XII paper', classLevel: '' }];
  t.mock.method(PYQ, 'find', () => {
    const chain = { populate() { return chain; }, sort() { return Promise.resolve(rows); } };
    return chain;
  });
  const response = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
  await getPYQs({ params: {}, query: { exam: 'Boards', classLevel: 'Class 12th' } }, response);
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body.data.map(paper => paper._id), ['12', 'roman', 'chapter']);
});

test('student and educator preview can read the exact public Notes and PYQ paths used by the pages', () => {
  const id = '000000000000000000000001';
  const paths = ['/api/content/navta-subjects', '/api/content/subjects', '/api/content/navta-chapters?subject=Physics',
    '/api/content/navta-chapter-tree', '/api/content/pyqs?exam=JEE', '/api/content/subjects/' + id + '/pyqs?exam=Boards',
    '/api/content/subjects/' + id + '/chapters', '/api/content/subjects/' + id + '/tests',
    '/api/content/chapters/' + id + '/notes', '/api/content/chapters/physics-class-12/notes?exam=NEET'];
  for (const role of ['student', 'teacher']) for (const path of paths) {
    assert.equal(isPortalTestRouteAllowed(role, 'GET', path), true, role + ' ' + path);
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) assert.equal(isPortalTestRouteAllowed(role, method, path), false, method + ' ' + path);
  }
});

test('preview content reads do not grant administration, upload, private institute or account access', () => {
  for (const role of ['student', 'teacher', 'admin', 'unknown']) for (const path of [
    '/api/admin/pyqs', '/api/admin/pyqs/import', '/api/content/subjects/invalid/pyqs',
    '/api/content/pyqs/upload', '/api/institutions/registry', '/api/institutions/private/pyqs',
    '/api/auth/portal-test', '/api/content/chapters/id/notes/delete',
  ]) assert.equal(isPortalTestRouteAllowed(role, 'GET', path), false, role + ' ' + path);
  assert.equal(isPortalTestRouteAllowed('admin', 'GET', '/api/content/pyqs'), false);
});
