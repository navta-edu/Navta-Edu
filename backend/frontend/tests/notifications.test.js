import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';

let server, auth, Navbar, Detail, Notice, Composer;
before(async () => {
  server = await createServer({
    root: path.resolve(import.meta.dirname, '..'), configFile: false, appType: 'custom', logLevel: 'silent',
    server: { middlewareMode: true },
    plugins: [{
      name: 'notification-test-fixtures', enforce: 'pre',
      transform(code, id) {
        const file = id.replaceAll('\\', '/');
        if (file.endsWith('/context/AuthContext.jsx')) return 'export const auth = {}; export const useAuth = () => auth;';
        if (file.endsWith('/components/ThemeToggle.jsx')) return 'export default function ThemeToggle(){return null}';
        if (file.endsWith('/components/NotificationBell.jsx')) return code + '\nexport { Detail, Notice, Composer };';
      },
    }, react()],
  });
  ({ auth } = await server.ssrLoadModule('/src/context/AuthContext.jsx'));
  ({ default: Navbar } = await server.ssrLoadModule('/src/components/Navbar.jsx'));
  ({ Detail, Notice, Composer } = await server.ssrLoadModule('/src/components/NotificationBell.jsx'));
});
after(async () => { await server?.close(); });
const render = (view, props) => renderToStaticMarkup(h(MemoryRouter, {}, h(view, props)));
const item = { title: 'Question Studio', kind: 'release', body: 'Update for <img src=x onerror=alert(1)>', createdAt: '2026-12-19T15:53:00Z' };

test('the shared navbar mounts one bell for each signed-in role and none in previews, sign-out or forced password setup', () => {
  function bells(user, portalTest = null) {
    Object.assign(auth, { user, portalTest });
    return (render(Navbar).match(/aria-label="Notifications"/g) || []).length;
  }
  for (const role of ['admin', 'teacher', 'external_teacher', 'parent', 'student']) {
    assert.equal(bells({ id: 'a', role, name: 'Test' }), 1, role);
  }
  assert.equal(bells({ id: 'b', name: 'System', role: 'admin', isMainAdmin: true }), 1);
  assert.equal(bells({ name: 'Test', role: 'student' }, { role: 'student' }), 0);
  assert.equal(bells({ name: 'Test', role: 'admin', mustChangePassword: true }), 0);
  assert.equal(bells(null), 0);
});

test('notification links stay inside NAVTA, preserve chat destinations and render supplied text as plain text', () => {
  for (const path of ['//other.example', '/\\other.example', 'https://other.example', 'javascript:alert(1)', '/\n/other.example']) {
    const output = render(Detail, { item: { ...item, path } });
    assert.doesNotMatch(output, /<a |<img /);
    assert.match(output, /&lt;img/);
  }
  assert.match(render(Detail, { item: { ...item, kind: 'chat', path: '/institution?tool=chat' } }), /href="\/institution\?tool=chat"/);
});

test('read copies lose the mark action, sent history shows audience progress without recipient actions', () => {
  assert.match(render(Notice, { item }), /Mark as read/);
  assert.doesNotMatch(render(Notice, { item: { ...item, readAt: item.createdAt } }), /Mark as read/);
  const sent = render(Notice, { sent: true, item: { ...item, audienceLabel: 'Subadmins', readCount: 2, recipientCount: 3 } });
  assert.doesNotMatch(sent, /Mark as read/);
  assert.match(sent, /Subadmins · 2 of 3 read/);
});

test('a filled announcement requires explicit audience selection and at least one person when targeting individuals', () => {
  const compose = (audience, selected = []) => render(Composer, { draft: { ...item, audience, selected } });
  assert.match(compose(''), /<button type="submit"[^>]* disabled/);
  assert.match(compose('selected'), /<button type="submit"[^>]* disabled/);
  const targeted = compose('selected', [{ _id: 'student', name: 'Student' }]);
  assert.doesNotMatch(targeted, /<button type="submit"[^>]* disabled/);
  assert.match(targeted, /Send to 1 person/);
  assert.match(compose('subadmins'), /Send to Sub-admins/);
});
