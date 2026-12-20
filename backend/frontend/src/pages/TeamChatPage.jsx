import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { MessageCircle, Plus, Send, Settings2, UsersRound } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import api from '../utils/api';
import EmojiSymbolPicker from '../components/EmojiSymbolPicker';
import { CHAT_MESSAGE_LIMIT, chatId, conversationTitle, insertChatText, mergeChatMessages } from '../utils/teamChat';
import { useChatCounts, useChatRead } from '../utils/chatNotifications';
import '../teamChat.css';

const errorMessage = error => error.response?.data?.message || 'Unable to complete the chat request. Please retry.';
const messageTime = value => new Date(value).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
const newClientId = () => globalThis.crypto?.randomUUID?.() || `message_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;

function ConversationDialog({ mode, conversation, userId, onClose, onSaved }) {
  const dialog = useRef(null);
  const [title, setTitle] = useState(conversation?.title || '');
  const [version] = useState(conversation?.__v);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [people, setPeople] = useState([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(() => Object.fromEntries((conversation?.participants || [])
    .filter(person => chatId(person) !== userId).map(person => [chatId(person), person])));
  const mounted = useRef(true);
  const group = mode !== 'direct';
  const editing = mode === 'edit';
  const selectedPeople = Object.values(selected);

  useEffect(() => {
    mounted.current = true;
    dialog.current?.showModal();
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    api.get('/team-chat/people', { params: { search: query, page }, signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        setPeople((data.people || []).filter(person => chatId(person) !== userId));
        setHasMore(Boolean(data.hasMore));
        setError('');
      })
      .catch(failure => { if (!controller.signal.aborted) setError(errorMessage(failure)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [query, page, revision, userId]);

  async function save(recipientId) {
    setBusy(true);
    setError('');
    try {
      let response;
      if (editing) {
        response = await api.patch(`/team-chat/${conversation._id}`, {
          title: title.trim(), participantIds: [userId, ...Object.keys(selected)], version,
        });
      } else {
        response = await api.post('/team-chat', group
          ? { kind: 'group', title: title.trim(), participantIds: Object.keys(selected) }
          : { kind: 'direct', recipientId });
      }
      if (mounted.current) onSaved(response.data.conversation);
    } catch (failure) {
      if (mounted.current) setError(errorMessage(failure));
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  function toggle(person) {
    const id = chatId(person);
    setSelected(current => {
      if (current[id]) {
        const next = { ...current };
        delete next[id];
        return next;
      }
      return Object.keys(current).length >= 29 ? current : { ...current, [id]: person };
    });
  }

  return <dialog ref={dialog} className="team-chat-dialog" aria-labelledby="team-chat-dialog-title"
    onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
    <header className="team-chat-heading-row">
      <h2 id="team-chat-dialog-title">{editing ? 'Group settings' : group ? 'Create team group' : 'New direct message'}</h2>
      <button type="button" className="team-chat-secondary" disabled={busy} onClick={onClose}>Close</button>
    </header>
    {group && <label>Group name<input value={title} maxLength={140} disabled={busy} required
      autoFocus onChange={event => setTitle(event.target.value)} placeholder="For example, Question review team" /></label>}
    <p className="team-chat-muted">{group ? 'You are included. Choose up to 29 other team members.' : 'Choose an active admin or NAVTA team member.'}</p>
    {group && <div className="team-chat-selected" aria-label="Selected group members">
      {selectedPeople.map(person => <span key={chatId(person)}>{person.name}{person.available === false ? ' · Unavailable' : ''}
        <button type="button" className="team-chat-secondary" disabled={busy} aria-label={`Remove ${person.name} from selection`}
          onClick={() => toggle(person)}>×</button></span>)}
      <p>{selectedPeople.length + 1} of 30 members selected</p>
    </div>}
    <form className="team-chat-search" onSubmit={event => { event.preventDefault(); setLoading(true); setError(''); setQuery(search.trim()); setPage(1); setRevision(value => value + 1); }}>
      <label>Find team member<input value={search} maxLength={100} disabled={busy} autoFocus={!group} onChange={event => setSearch(event.target.value)} placeholder="Search by name" /></label>
      <button disabled={busy || loading}>Search</button>
    </form>
    {error && <p role="alert" className="team-chat-error">{error}</p>}
    {loading ? <p role="status">Loading team members…</p> : <ul className="team-chat-people">
      {people.map(person => <li key={chatId(person)}>{group ? <label className="team-chat-checkbox">
        <input type="checkbox" checked={Boolean(selected[chatId(person)])}
          disabled={busy || (!selected[chatId(person)] && selectedPeople.length >= 29)} onChange={() => toggle(person)} />
        <span><strong>{person.name}</strong><small>{person.adminTier === 'main' ? 'System Admin' : 'Team member'}</small></span>
      </label> : <button type="button" className="team-chat-person" disabled={busy} onClick={() => save(chatId(person))}>
        <span><strong>{person.name}</strong><small>{person.adminTier === 'main' ? 'System Admin' : 'Team member'}</small></span><span>Message →</span>
      </button>}</li>)}
      {!people.length && <li>No matching active team members.</li>}
    </ul>}
    <nav className="team-chat-actions" aria-label="Team member pages">
      <button type="button" className="team-chat-secondary" disabled={busy || loading || page <= 1} onClick={() => { setLoading(true); setPage(value => value - 1); }}>Previous people</button>
      <span>Page {page}</span>
      <button type="button" className="team-chat-secondary" disabled={busy || loading || !hasMore} onClick={() => { setLoading(true); setPage(value => value + 1); }}>More people</button>
    </nav>
    {group && <footer className="team-chat-actions">
      <button type="button" disabled={busy || !title.trim() || !selectedPeople.length} onClick={() => save()}>
        {busy ? 'Saving…' : editing ? 'Save group changes' : 'Create group'}
      </button>
      <button type="button" className="team-chat-secondary" disabled={busy} onClick={onClose}>Cancel</button>
    </footer>}
  </dialog>;
}

export default function TeamChatPage() {
  const { user, portalTest } = useAuth();
  const userId = chatId(user);
  const enabled = user?.role === 'admin' && user.isActive !== false && !user.portalTestOwner && !portalTest;
  if (!enabled) return <section className="team-chat"><h1>Team Chat</h1><p>Sign in with an active admin or NAVTA team account to use team chat.</p></section>;
  return <TeamConversations key={userId} userId={userId} />;
}

function TeamConversations({ userId }) {
  const [params, setParams] = useSearchParams();
  const requested = params.get('conversation');
  const linkedId = /^[a-f\d]{24}$/i.test(requested) ? requested.toLowerCase() : '';
  const counts = useChatCounts();
  const [conversations, setConversations] = useState([]);
  const [listPage, setListPage] = useState(1);
  const [listPages, setListPages] = useState(0);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState('');
  const [listRevision, setListRevision] = useState(0);
  const [active, setActive] = useState(null);
  const activeId = chatId(active);
  const [messages, setMessages] = useState([]);
  const [messageLoading, setMessageLoading] = useState(false);
  const [messageError, setMessageError] = useState('');
  const [threadUnavailable, setThreadUnavailable] = useState(false);
  const [messageRevision, setMessageRevision] = useState(0);
  const [hasOlder, setHasOlder] = useState(false);
  const [olderLoading, setOlderLoading] = useState(false);
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');
  const [dialogMode, setDialogMode] = useState(null);
  const [notice, setNotice] = useState('');
  const activeRef = useRef('');
  const mounted = useRef(true);
  const drafts = useRef(new Map());
  const textarea = useRef(null);
  const scroller = useRef(null);
  const pane = useRef(null);
  const nearBottom = useRef(true);
  const scrollAnchor = useRef(null);
  const olderRequest = useRef(0);
  const loadedLatest = useRef(false);
  const composerSelection = useRef({ start: 0, end: 0 });
  useChatRead(activeId === linkedId && !threadUnavailable && !messageLoading && !messageError ? activeId : '', messages);

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  useEffect(() => {
    let cancelled = false;
    let inFlight = false;
    const controller = new AbortController();
    async function refresh() {
      if (inFlight) return;
      inFlight = true;
      try {
        const { data } = await api.get('/team-chat', { params: { page: listPage }, signal: controller.signal });
        if (!cancelled) {
          setConversations(data.conversations || []);
          setListPages(data.pages || 0);
          setListError('');
        }
      } catch (failure) {
        if (!cancelled) setListError(errorMessage(failure));
      } finally {
        inFlight = false;
        if (!cancelled) setListLoading(false);
      }
    }
    const visibleRefresh = () => { if (!document.hidden) refresh(); };
    refresh();
    const timer = setInterval(visibleRefresh, 15000);
    document.addEventListener('visibilitychange', visibleRefresh);
    return () => { cancelled = true; controller.abort(); clearInterval(timer); document.removeEventListener('visibilitychange', visibleRefresh); };
  }, [listPage, listRevision]);

  useEffect(() => {
    if (!activeId) return;
    let cancelled = false;
    let inFlight = false;
    let unavailable = false;
    const controller = new AbortController();
    async function refresh() {
      if (inFlight || unavailable || activeRef.current !== activeId) return;
      inFlight = true;
      try {
        const { data } = await api.get(`/team-chat/${activeId}/messages`, { signal: controller.signal });
        if (cancelled || activeRef.current !== activeId || chatId(data.conversation) !== activeId) return;
        setActive(data.conversation);
        setMessages(current => mergeChatMessages(current, data.messages || []));
        if (!loadedLatest.current) setHasOlder(Boolean(data.hasMore));
        loadedLatest.current = true;
        setThreadUnavailable(false);
        setMessageError('');
      } catch (failure) {
        if (!cancelled && activeRef.current === activeId) {
          setMessageError(errorMessage(failure));
          if ([403, 404].includes(failure.response?.status)) {
            unavailable = true;
            olderRequest.current += 1;
            setThreadUnavailable(true);
            setMessages([]);
            setHasOlder(false);
            setOlderLoading(false);
          }
        }
      } finally {
        inFlight = false;
        if (!cancelled && activeRef.current === activeId) setMessageLoading(false);
      }
    }
    const visibleRefresh = () => { if (!document.hidden) refresh(); };
    refresh();
    const timer = setInterval(visibleRefresh, 5000);
    document.addEventListener('visibilitychange', visibleRefresh);
    return () => { cancelled = true; controller.abort(); clearInterval(timer); document.removeEventListener('visibilitychange', visibleRefresh); };
  }, [activeId, messageRevision]);

  useLayoutEffect(() => {
    const node = scroller.current;
    if (!node) return;
    if (scrollAnchor.current) {
      node.scrollTop = scrollAnchor.current.top + node.scrollHeight - scrollAnchor.current.height;
      scrollAnchor.current = null;
    } else if (nearBottom.current) node.scrollTop = node.scrollHeight;
  }, [messages]);

  const openConversation = useCallback(conversation => {
    const id = chatId(conversation);
    requestAnimationFrame(() => {
      if (id && window.matchMedia?.('(max-width: 900px)').matches) pane.current?.scrollIntoView?.({ block: 'start' });
    });
    if (activeRef.current === id) { setActive(conversation); return; }
    olderRequest.current += 1;
    activeRef.current = id;
    loadedLatest.current = false;
    nearBottom.current = true;
    scrollAnchor.current = null;
    setActive(conversation);
    setMessages([]);
    setMessageLoading(Boolean(id));
    setMessageError('');
    setHasOlder(false);
    setOlderLoading(false);
    setThreadUnavailable(false);
    setBody(drafts.current.get(id)?.body || '');
    setSendError('');
    setNotice('');
  }, []);

  // The messages endpoint checks membership and returns the full conversation,
  // even when the linked thread isn't on the current page.
  useLayoutEffect(() => {
    if (linkedId === activeRef.current) return;
    setDialogMode(null);
    openConversation(linkedId ? conversations.find(item => item._id === linkedId) || { _id: linkedId } : null);
  }, [linkedId, conversations, openConversation]);

  function chooseConversation(conversation) {
    if (chatId(conversation) === linkedId) {
      openConversation(conversation);
      return;
    }
    const next = new URLSearchParams(params);
    next.set('conversation', chatId(conversation));
    setParams(next, { replace: true });
  }

  function updateBody(value) {
    setBody(value);
    drafts.current.set(activeId, { body: value, clientId: null });
    setSendError('');
  }

  function rememberSelection() {
    if (textarea.current) composerSelection.current = { start: textarea.current.selectionStart, end: textarea.current.selectionEnd };
  }

  function insertSymbol(symbol) {
    const field = textarea.current;
    const selection = field ? { start: field.selectionStart, end: field.selectionEnd } : composerSelection.current;
    const inserted = insertChatText(body, symbol, selection.start, selection.end);
    if (!inserted.accepted) { setSendError('The message is full. Remove a few characters before inserting another symbol.'); return; }
    updateBody(inserted.value);
    composerSelection.current = { start: inserted.caret, end: inserted.caret };
    requestAnimationFrame(() => { field?.focus(); field?.setSelectionRange(inserted.caret, inserted.caret); });
  }

  async function send(event) {
    event.preventDefault();
    if (sending || !body.trim() || !activeId || threadUnavailable) return;
    const id = activeId;
    const draft = drafts.current.get(id) || { body, clientId: null };
    const clientId = draft.clientId || newClientId();
    drafts.current.set(id, { body, clientId });
    setSending(true);
    setSendError('');
    try {
      const { data } = await api.post(`/team-chat/${id}/messages`, { body, clientId });
      const pending = drafts.current.get(id);
      if (pending?.clientId === clientId) drafts.current.delete(id);
      if (!mounted.current) return;
      if (activeRef.current === id) {
        setBody('');
        if (data.message) { nearBottom.current = true; setMessages(current => mergeChatMessages(current, [data.message])); }
        setNotice('Message sent.');
      }
      setListRevision(value => value + 1);
    } catch (failure) {
      if (mounted.current && activeRef.current === id) setSendError(errorMessage(failure));
    } finally {
      if (mounted.current) setSending(false);
    }
  }

  async function loadOlder() {
    if (!activeId || olderLoading || !messages.length) return;
    const id = activeId;
    const request = ++olderRequest.current;
    setOlderLoading(true);
    try {
      const { data } = await api.get(`/team-chat/${id}/messages`, { params: { before: chatId(messages[0]) } });
      if (!mounted.current || activeRef.current !== id || olderRequest.current !== request) return;
      if (scroller.current) scrollAnchor.current = { top: scroller.current.scrollTop, height: scroller.current.scrollHeight };
      setMessages(current => mergeChatMessages(current, data.messages || []));
      setHasOlder(Boolean(data.hasMore));
      setMessageError('');
    } catch (failure) {
      if (mounted.current && activeRef.current === id && olderRequest.current === request) setMessageError(errorMessage(failure));
    } finally {
      if (mounted.current && activeRef.current === id && olderRequest.current === request) setOlderLoading(false);
    }
  }

  return <div className="team-chat">
    <header className="admin-page-heading">
      <div><p className="admin-eyebrow">NAVTA TEAM</p><h1><MessageCircle size={24} aria-hidden="true" />Team Chat</h1>
        <p className="admin-page-description">Discuss questions, report an issue and coordinate work. Messages are visible only to conversation members.</p></div>
      <div className="team-chat-actions"><button type="button" onClick={() => setDialogMode('direct')}><Plus size={16} aria-hidden="true" />New message</button>
        <button type="button" className="team-chat-secondary" onClick={() => setDialogMode('group')}><UsersRound size={16} aria-hidden="true" />Create group</button></div>
    </header>
    <div className="team-chat-layout">
      <aside className="team-chat-threads" aria-label="Your conversations">
        <header className="team-chat-heading-row"><h2>Conversations</h2><button type="button" className="team-chat-secondary" disabled={listLoading} onClick={() => { setListLoading(true); setListRevision(value => value + 1); }}>Refresh</button></header>
        {listError && <p role="alert" className="team-chat-error">{listError} <button type="button" disabled={listLoading} onClick={() => { setListLoading(true); setListRevision(value => value + 1); }}>Retry conversations</button></p>}
        {listLoading && !conversations.length ? <p role="status">Loading conversations…</p> : <ul>
          {conversations.map(conversation => <li key={conversation._id}><button type="button" className={`team-chat-thread${activeId === chatId(conversation) ? ' is-active' : ''}`}
            aria-pressed={activeId === chatId(conversation)} onClick={() => chooseConversation(conversation)}>
            <strong>{conversation.kind === 'group' && <UsersRound size={14} aria-hidden="true" />}{conversationTitle(conversation, userId)}
              {counts[conversation._id] > 0 && <b className="ml-auto shrink-0 rounded-full bg-blue-600 px-2 py-0.5 text-xs text-white">{counts[conversation._id]} <span className="sr-only">unread</span></b>}
            </strong>
            <span>{conversation.lastMessagePreview || (conversation.kind === 'group' ? `${conversation.participants?.length || 0} members` : 'Start the conversation')}</span>
            {conversation.lastMessageAt && <small>{messageTime(conversation.lastMessageAt)}</small>}
          </button></li>)}
          {!conversations.length && !listError && <li className="team-chat-empty">No conversations yet. Start a direct message or create a group.</li>}
        </ul>}
        {listPages > 1 && <nav className="team-chat-actions" aria-label="Conversation pages"><button type="button" className="team-chat-secondary" disabled={listLoading || listPage <= 1} onClick={() => { setListLoading(true); setListPage(value => value - 1); }}>Previous chats</button>
          <span>{listPage} / {listPages}</span><button type="button" className="team-chat-secondary" disabled={listLoading || listPage >= listPages} onClick={() => { setListLoading(true); setListPage(value => value + 1); }}>More chats</button></nav>}
      </aside>
      <section className="team-chat-pane scroll-mt-24" ref={pane} aria-label="Current conversation">
        {requested !== null && !linkedId && <p role="alert" className="team-chat-error">This chat link is invalid. Choose a conversation from the list.</p>}
        {active ? <>
          <header className="team-chat-conversation-header"><div><h2>{active.kind ? conversationTitle(active, userId) : 'Conversation'}</h2>
            <p className="team-chat-muted">{active.participants?.map(person => `${person.name}${person.available === false ? ' (unavailable)' : ''}`).join(', ')}</p></div>
            {active.kind === 'group' && chatId(active.createdBy) === userId && <button type="button" className="team-chat-secondary" onClick={() => setDialogMode('edit')}><Settings2 size={16} aria-hidden="true" />Group settings</button>}
          </header>
          {messageError && <p role="alert" className="team-chat-error">{messageError} <button type="button" onClick={() => { setMessageLoading(true); setMessageRevision(value => value + 1); }}>Retry messages</button></p>}
          <div className="team-chat-scroll" ref={scroller} onScroll={event => {
            const node = event.currentTarget;
            nearBottom.current = node.scrollHeight - node.scrollTop - node.clientHeight < 80;
          }}>
            {hasOlder && <button type="button" className="team-chat-secondary team-chat-older" disabled={olderLoading} onClick={loadOlder}>{olderLoading ? 'Loading…' : 'Load older messages'}</button>}
            {messageLoading && !messages.length ? <p role="status">Loading messages…</p> : <ol role="log" aria-label="Conversation messages" aria-live="polite" aria-relevant="additions">
              {messages.map(message => <li key={message._id} className={`team-chat-message${chatId(message.sender) === userId ? ' is-own' : ''}`}>
                <div><strong>{message.sender?.name || 'Team member'}</strong><time dateTime={message.createdAt}>{messageTime(message.createdAt)}</time></div>
                <p>{message.body}</p>
              </li>)}
              {!messages.length && !messageError && <li className="team-chat-empty">No messages yet. Start the discussion.</li>}
            </ol>}
          </div>
          <form className="team-chat-composer" onSubmit={send}>
            <label htmlFor="team-chat-message">Message</label>
            <textarea ref={textarea} id="team-chat-message" rows={3} value={body} required maxLength={CHAT_MESSAGE_LIMIT}
              placeholder="Write to your team…" disabled={sending || threadUnavailable || messageLoading}
              onChange={event => updateBody(event.target.value)} onSelect={rememberSelection} onBlur={rememberSelection} />
            <div className="team-chat-composer-tools"><EmojiSymbolPicker onInsert={insertSymbol} disabled={sending || threadUnavailable || messageLoading} />
              <span className="team-chat-muted">{body.length} / {CHAT_MESSAGE_LIMIT}</span>
              <button type="submit" disabled={sending || !body.trim() || threadUnavailable || messageLoading}><Send size={16} aria-hidden="true" />{sending ? 'Sending…' : 'Send message'}</button></div>
            {sendError && <p role="alert" className="team-chat-error">{sendError} Your draft is kept; retry Send message.</p>}
            {notice && <p role="status" className="team-chat-muted">{notice}</p>}
          </form>
        </> : <div className="team-chat-empty team-chat-welcome"><MessageCircle size={36} aria-hidden="true" /><h2>Your team workspace</h2><p>Select a conversation or start one with your team.</p><button type="button" onClick={() => setDialogMode('direct')}>Start a conversation</button></div>}
      </section>
    </div>
    {dialogMode && <ConversationDialog key={`${dialogMode}-${dialogMode === 'edit' ? activeId : 'new'}`} mode={dialogMode}
      conversation={dialogMode === 'edit' ? active : null} userId={userId} onClose={() => setDialogMode(null)}
      onSaved={conversation => { setDialogMode(null); chooseConversation(conversation); setListPage(1); setListRevision(value => value + 1); }} />}
  </div>;
}
