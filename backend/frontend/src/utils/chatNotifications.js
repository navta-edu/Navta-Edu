import { createContext, createElement, useContext, useEffect, useReducer, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import api from './api';
import { chatId } from './teamChat';

const objectId = /^[0-9a-f]{24}$/i;
const empty = {};
const ChatFeed = createContext(empty);

// This lives under the signed-in dashboard, keyed to the account. The header
// and both chat pages share one summary poll, including after a thread is read.
export function ChatProvider({ children }) {
  const [counts, setCounts] = useState(empty);
  const [active, setActive] = useState('');
  const [revision, refresh] = useReducer(n => n + 1, 0);
  return createElement(ChatFeed.Provider, { value: { counts, setCounts, active, setActive, revision, refresh } }, children);
}

export const useChatFeed = () => useContext(ChatFeed);
export const useChatCounts = () => useChatFeed().counts || empty;

export function chatHome(user) {
  if (!user || user.mustChangePassword || user.portalTestOwner || user.isActive === false) return '';
  if (user.role === 'admin') return '/admin/team-chat';
  if (user.institution && ['student', 'teacher', 'external_teacher'].includes(user.role)
    && user.features?.includes('chat')) return '/institution?tool=chat';
  return '';
}

export function chatTarget(home, notification) {
  if (!home || !notification?.path) return home;
  const prefix = home + (home.includes('?') ? '&' : '?') + 'conversation=';
  const path = notification.path;
  return typeof path === 'string' && path.startsWith(prefix) && objectId.test(path.slice(prefix.length)) ? path : home;
}

export function incomingIds(conversationId, messages, userId) {
  if (!objectId.test(conversationId)) return [];
  return [...new Set((messages || []).filter(m => chatId(m.conversation) === conversationId
    && chatId(m.sender) !== userId && objectId.test(m._id)).map(m => m._id))];
}

export function useChatRead(conversationId, messages) {
  const { user, portalTest } = useAuth();
  const { counts, refresh, setActive } = useChatFeed();
  const id = !portalTest && chatHome(user) && objectId.test(conversationId) ? conversationId : '';
  // Use IDs rather than the array identity. An unchanged polling response
  // must not cause another write. A late notification can trigger a retry.
  const ids = incomingIds(id, messages, chatId(user)).join(',');
  const unread = counts?.[id] || 0;

  useEffect(() => {
    setActive?.(id);
    return () => setActive?.('');
  }, [id, setActive]);

  useEffect(() => {
    if (!id || !ids || !unread) return;
    const controller = new AbortController();
    const pending = ids.split(',');
    let busy = false;
    let retry;
    async function read() {
      if (document.hidden || controller.signal.aborted || busy || !pending.length) return;
      busy = true;
      let changed = false;
      try {
        while (pending.length && !document.hidden && !controller.signal.aborted) {
          const messageIds = pending.slice(0, 100);
          const { data } = await api.patch('/notifications/chat/' + id + '/read', { messageIds },
            { signal: controller.signal, timeout: 15000 });
          pending.splice(0, messageIds.length);
          changed ||= data.markedCount > 0;
        }
      } catch (error) {
        if (!controller.signal.aborted && (!error.response || error.response.status >= 500)) {
          retry = setTimeout(read, 15000);
        }
      } finally {
        busy = false;
        if (changed && !controller.signal.aborted) refresh();
      }
    }
    void read();
    document.addEventListener('visibilitychange', read);
    return () => {
      controller.abort();
      clearTimeout(retry);
      document.removeEventListener('visibilitychange', read);
    };
  }, [id, ids, unread, refresh]);
}
