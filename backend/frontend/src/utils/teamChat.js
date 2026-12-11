export const CHAT_MESSAGE_LIMIT = 3000;

export function chatId(value) {
  return String(value?._id || value?.id || value || '');
}

export function conversationTitle(conversation, userId) {
  if (conversation?.kind === 'group') return conversation.title || 'Team group';
  return conversation?.participants?.find(person => chatId(person) !== userId)?.name || 'Direct message';
}

// The server returns each page oldest-first. Polling a latest page must not
// discard earlier pages the reader has already opened.
export function mergeChatMessages(current, incoming) {
  const messages = new Map(current.map(message => [chatId(message), message]));
  for (const message of incoming) messages.set(chatId(message), message);
  return [...messages.values()].sort((left, right) => {
    const time = new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime();
    return time || chatId(left).localeCompare(chatId(right));
  });
}

export function insertChatText(body, inserted, selectionStart, selectionEnd, limit = CHAT_MESSAGE_LIMIT) {
  const start = Math.min(body.length, Math.max(0, selectionStart ?? body.length));
  const end = Math.min(body.length, Math.max(start, selectionEnd ?? start));
  const value = body.slice(0, start) + inserted + body.slice(end);
  if (value.length > limit) return { accepted: false, value: body, caret: start };
  return { accepted: true, value, caret: start + inserted.length };
}
