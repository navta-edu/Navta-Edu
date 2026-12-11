import test from 'node:test';
import assert from 'node:assert/strict';
import { conversationTitle, insertChatText, mergeChatMessages } from '../src/utils/teamChat.js';

test('emoji and symbol insertion replaces the selected range and restores its caret', () => {
  assert.deepEqual(insertChatText('Fix this now', '🐛', 4, 8), { accepted: true, value: 'Fix 🐛 now', caret: 6 });
  assert.deepEqual(insertChatText('x = y', '≤', 2, 3), { accepted: true, value: 'x ≤ y', caret: 3 });
});

test('an oversized emoji insertion leaves the draft intact instead of splitting the symbol', () => {
  assert.deepEqual(insertChatText('1234', '👍', 4, 4, 5), { accepted: false, value: '1234', caret: 4 });
  assert.equal(insertChatText('1234', '👍', 2, 4, 5).value, '12👍');
});

test('latest-page polling preserves older loaded messages and merges retried sends once', () => {
  const old = { _id: 'a', body: 'older', createdAt: '2026-12-11T10:00:00Z' };
  const middle = { _id: 'b', body: 'middle', createdAt: '2026-12-11T10:01:00Z' };
  const fresh = { _id: 'c', body: 'new 🐛', createdAt: '2026-12-11T10:02:00Z' };
  const merged = mergeChatMessages([old, middle], [middle, fresh, fresh]);
  assert.deepEqual(merged.map(message => message._id), ['a', 'b', 'c']);
  assert.deepEqual(mergeChatMessages(merged, [fresh]), merged);
});

test('direct chat names the other member and group chat keeps its explicit title', () => {
  assert.equal(conversationTitle({ kind: 'direct', participants: [{ _id: 'me', name: 'You' }, { _id: 'peer', name: 'Reviewer' }] }, 'me'), 'Reviewer');
  assert.equal(conversationTitle({ kind: 'group', title: 'Question review', participants: [] }, 'me'), 'Question review');
});
