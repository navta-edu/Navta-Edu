import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import path from 'node:path';

test('activity reporting resolves only fixed page keys and never includes private URL values', async () => {
  const server = await createServer({ root: path.resolve(import.meta.dirname, '..'), configFile: false, server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    const { presenceActivity } = await server.ssrLoadModule('/src/utils/presenceActivity.js');
    assert.equal(presenceActivity('/notes/private-chapter-id', '#answer=secret'), 'notes');
    assert.equal(presenceActivity('/admin', '#pyq'), 'admin-pyqs');
    assert.equal(presenceActivity('/admin', '#note'), 'admin-notes');
    assert.equal(presenceActivity('/admin/team-chat', '#private-message'), 'team-chat');
    assert.equal(presenceActivity('/admin/active-users'), 'active-users');
    assert.equal(presenceActivity('/profile/user-id'), 'account');
    assert.equal(presenceActivity('/unrecognized/private-value', '#token=secret'), 'other');
  } finally { await server.close(); }
});
