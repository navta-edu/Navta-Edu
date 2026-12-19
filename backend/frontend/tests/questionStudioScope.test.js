import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';

const storage = () => {
  const data = new Map();
  return { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, String(value)), removeItem: key => data.delete(key), clear: () => data.clear() };
};
const local = storage(), session = storage();
const originals = Object.fromEntries(['window', 'localStorage', 'sessionStorage'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
let server;
let builders;

before(async () => {
  for (const [key, value] of Object.entries({ localStorage: local, sessionStorage: session, window: { localStorage: local, sessionStorage: session } })) {
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  server = await createServer({ root: path.resolve(import.meta.dirname, '..'), configFile: false,
    plugins: [{ name: 'test-private-question-studio-headers', enforce: 'pre', transform(code, id) {
      if (/\/src\/pages\/(AdminNavtaTest|PDFQuestionCropper)\.jsx$/.test(id.replaceAll('\\', '/'))) return code + '\nexport { buildAdminHeaders };';
    } }, react()], server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  builders = await Promise.all(['AdminNavtaTest', 'PDFQuestionCropper'].map(async name => ({ name,
    build: (await server.ssrLoadModule('/src/pages/' + name + '.jsx')).buildAdminHeaders })));
});
after(async () => {
  await server?.close();
  for (const [key, descriptor] of Object.entries(originals)) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key];
  }
});

test('actual question studio and cropper requests follow selected institution A, B and shared library at request time', () => {
  for (const { name, build } of builders) {
    local.clear(); session.clear(); local.setItem('token', 'current-token');
    for (const institution of ['institution-a', 'institution-b', '']) {
      if (institution) session.setItem('navta-institution', institution); else session.removeItem('navta-institution');
      const headers = build();
      assert.equal(headers.Authorization, 'Bearer current-token', name);
      assert.equal(headers['X-Navta-Institution'], institution || undefined, name + ': scope must not be cached or silently omitted');
    }
  }
});

test('legacy token keys remain valid while JSON headers survive and multipart boundaries stay browser-owned', () => {
  for (const { name, build } of builders) {
    for (const tokenKey of ['token', 'authToken', 'accessToken']) {
      local.clear(); session.clear(); local.setItem(tokenKey, 'saved-token'); session.setItem('navta-institution', 'institution-a');
      const extra = { 'Content-Type': 'application/json', 'X-Request-ID': 'scope-regression' };
      const headers = build(extra);
      assert.equal(headers.Authorization, 'Bearer saved-token', name + ': ' + tokenKey);
      assert.equal(headers['X-Navta-Institution'], 'institution-a');
      assert.equal(headers['Content-Type'], 'application/json');
      assert.equal(headers['X-Request-ID'], 'scope-regression');
      assert.deepEqual(extra, { 'Content-Type': 'application/json', 'X-Request-ID': 'scope-regression' });
      const multipartHeaders = build();
      assert.equal(multipartHeaders['Content-Type'], undefined, name + ': FormData must provide its own boundary');
      assert.equal(multipartHeaders['X-Navta-Institution'], 'institution-a');
    }
  }
});

test('portal preview headers take precedence over administrator institution selection', () => {
  for (const { name, build } of builders) {
    local.clear(); session.clear(); local.setItem('token', 'preview-token'); session.setItem('navta-institution', 'institution-a');
    for (const role of ['student', 'teacher']) {
      session.setItem('navta-portal-test-role', role);
      const headers = build();
      assert.equal(headers['X-Navta-Portal-Test'], role, name);
      assert.equal(headers['X-Navta-Institution'], undefined, name + ': preview must not inherit admin scope');
      assert.equal(headers.Authorization, 'Bearer preview-token');
    }
  }
});
