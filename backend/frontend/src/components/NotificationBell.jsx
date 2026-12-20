import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  ArrowLeft, ArrowUpRight, Bell, BellRing, Check, CheckCheck, ChevronLeft, ChevronRight,
  ClipboardList, Mail, Megaphone, MessageCircle, MessagesSquare, RefreshCw, Search, Send, Sparkles, X,
} from 'lucide-react';
import api from '../utils/api';
import { chatHome, chatTarget, useChatFeed } from '../utils/chatNotifications';
import { dashboardPath } from '../utils/dashboardPath';
import './NotificationBell.css';

const categories = {
  release: ['Release', Sparkles], announcement: ['Announcement', Megaphone],
  message: ['Message', Mail], chat: ['Chat', MessageCircle], test: ['New test', ClipboardList],
};
const audiences = {
  selected: 'Specific people', admins: 'All admins, including Main Admin', subadmins: 'Sub-admins',
  student: 'Students', teacher: 'Teachers', external_teacher: 'External teachers',
  parent: 'Parents and guardians', all: 'Everyone on NAVTA',
};
const roles = { student: 'Student', teacher: 'Teacher', external_teacher: 'External teacher', parent: 'Guardian' };
const titles = { inbox: 'Notifications', compose: 'New announcement', sent: 'Sent', detail: 'Notification', receipts: 'Read receipts' };
const stamp = value => new Date(value).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
const errorText = (err, fallback) => err.response?.data?.message || fallback;
const recipientLabel = count => count + (count === 1 ? ' person' : ' people');
const defaultDraft = { audience: '', selected: [], title: '', body: '' };

function localPath(value) {
  if (typeof value !== 'string' || !/^\/(?!\/)/.test(value) || /\\|\p{Cc}/u.test(value)) return '';
  return value;
}

// Only the currently visible page polls. Switching pages aborts the previous
// request, so a late response cannot replace a newer read status or search.
function usePage(url, poll = false, updateCount, refresh = 0) {
  const [result, setResult] = useState({});
  const [revision, setRevision] = useState(0);
  const request = useMemo(() => ({ url }), [url]);
  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    let loading = false;
    async function load() {
      if (loading || document.hidden) return;
      loading = true;
      try {
        const { data } = await api.get(url, { signal: controller.signal, timeout: 15000 });
        if (controller.signal.aborted) return;
        if (typeof data.unreadCount === 'number') updateCount?.(data.unreadCount);
        setResult({ request, data });
      } catch (error) {
        if (!controller.signal.aborted) setResult({ request, error: errorText(error, 'Could not load notifications. Please retry.') });
      } finally { loading = false; }
    }
    void load();
    const timer = poll ? setInterval(load, typeof poll === 'number' ? poll : 30000) : null;
    document.addEventListener('visibilitychange', load);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener('visibilitychange', load);
    };
  }, [url, poll, revision, request, updateCount, refresh]);
  return {
    ...(result.request === request ? result : {}),
    reload() { setRevision(value => value + 1); },
  };
}

function PageStatus({ page }) {
  if (page.error) return <p className="nb-error" role="alert">{page.error} <button className="nb-text" onClick={page.reload} type="button">Retry</button></p>;
  if (!page.data) return <p className="nb-status" role="status">Loading…</p>;
  return null;
}

function Pager({ data, change }) {
  if (!data || (data.page === 1 && !data.hasMore)) return null;
  return <div className="nb-pager">
    <button type="button" disabled={data.page <= 1} onClick={() => change(data.page - 1)}><ChevronLeft size={16} />Previous</button>
    <span>Page {data.page}</span>
    <button type="button" disabled={!data.hasMore} onClick={() => change(data.page + 1)}>Next<ChevronRight size={16} /></button>
  </div>;
}

function Heading({ item }) {
  const [label, Icon] = categories[item.kind] || ['Notification', Bell];
  return <span className="nb-meta">
    <span className="nb-category"><Icon aria-hidden="true" size={15} />{label}</span>
    <time dateTime={item.createdAt}>{stamp(item.createdAt)}</time>
  </span>;
}

function Notice({ item, sent, onOpen, mark, busy }) {
  const unread = !sent && !item.readAt;
  return <li className={'nb-item' + (unread ? ' nb-unread' : '')}>
    <button type="button" className="nb-row" onClick={onOpen} disabled={busy && unread}>
      <Heading item={item} />
      <strong>{unread && <span className="sr-only">Unread. </span>}{item.title}</strong>
      {item.summary && item.summary !== item.title && <span className="nb-summary">{item.summary}</span>}
      {sent && <span className="nb-receipt-count">{item.audienceLabel} · {item.readCount} of {item.recipientCount} read <ChevronRight size={15} /></span>}
    </button>
    {unread && <button type="button" className="nb-text" disabled={busy} onClick={mark}><Check size={15} />Mark as read</button>}
  </li>;
}

function Detail({ item, close }) {
  const path = localPath(item.path);
  return <article className="nb-detail">
    <Heading item={item} />
    <h3>{item.title}</h3>
    {item.summary && item.summary !== item.title && !item.body?.replace(/\s+/g, ' ').startsWith(item.summary.replace(/…$/, '')) && <p className="nb-intro">{item.summary}</p>}
    {item.body && <p>{item.body}</p>}
    {path && <Link to={path} className="nb-primary" onClick={close}>
      {['chat', 'message'].includes(item.kind) ? 'Open chat' : item.kind === 'test' ? 'View tests' : 'Open in NAVTA'}<ArrowUpRight size={16} />
    </Link>}
  </article>;
}

function Person({ person }) {
  const role = person.role === 'admin' ? (person.adminTier === 'main' ? 'Main Admin' : 'Sub-admin') : roles[person.role];
  return <span className="nb-person"><strong>{person.name || 'Former account'}</strong><small>{[role, person.email].filter(Boolean).join(' · ')}</small></span>;
}

function Receipts({ item }) {
  const [page, setPage] = useState(1);
  const result = usePage('/notifications/' + item._id + '/receipts?page=' + page, true);
  const { data } = result;
  return <>
    <Detail item={item} />
    <div className="nb-tools">
      <strong>{item.audienceLabel}</strong>
      <button className="nb-text" type="button" onClick={result.reload}><RefreshCw size={15} />Refresh</button>
    </div>
    <PageStatus page={result} />
    {data && <>
      <p className="nb-count" role="status">{data.readCount} of {data.recipientCount} read · {data.recipientCount - data.readCount} unread</p>
      <ul className="nb-people">{data.people.map(person => <li key={person._id}>
        <Person person={person} />
        {person.readAt ? <span className="nb-read"><CheckCheck size={15} />Read <time dateTime={person.readAt}>{stamp(person.readAt)}</time></span> : <span>Unread</span>}
      </li>)}</ul>
      <Pager data={data} change={setPage} />
    </>}
  </>;
}

function PeoplePicker({ selected, onChange }) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState({ search: '', page: 1 });
  useEffect(() => {
    const timer = setTimeout(() => setFilter({ search: search.trim(), page: 1 }), 250);
    return () => clearTimeout(timer);
  }, [search]);
  const result = usePage('/notifications/people?' + new URLSearchParams(filter));
  const remove = id => onChange(selected.filter(person => person._id !== id));
  return <div className="nb-picker">
    <label className="nb-search"><Search size={17} aria-hidden="true" />
      <input type="search" aria-label="Find people" autoComplete="off" value={search} maxLength={100}
        placeholder="Search by name or email" onChange={event => setSearch(event.target.value)}
        onKeyDown={event => { if (event.key === 'Enter') event.preventDefault(); }} />
    </label>
    <p role="status">{selected.length} of 100 selected</p>
    {selected.length > 0 && <div className="nb-chips">{selected.map(person =>
      <button type="button" key={person._id} aria-label={'Remove ' + person.name} onClick={() => remove(person._id)}>{person.name}<X size={13} /></button>)}</div>}
    <PageStatus page={result} />
    {result.data && <ul className="nb-people">{result.data.people.map(person => {
      const checked = selected.some(current => current._id === person._id);
      return <li key={person._id}><label>
        <input type="checkbox" checked={checked} disabled={!checked && selected.length >= 100}
          onChange={() => checked ? remove(person._id) : onChange([...selected, person])} />
        <Person person={person} />
      </label></li>;
    })}{!result.data.people.length && <li>No matching people.</li>}</ul>}
    <Pager data={result.data} change={page => setFilter({ ...filter, page })} />
  </div>;
}

function Composer({ draft, setDraft, sending, setSending, onSent }) {
  const [error, setError] = useState('');
  const { audience, selected, title, body } = draft;
  const target = audience === 'selected' ? recipientLabel(selected.length) : audiences[audience];
  function update(changes) {
    setError('');
    setDraft({ ...draft, ...changes, clientId: undefined });
  }
  async function submit(event) {
    event.preventDefault();
    if (sending || !audience || (audience === 'selected' && !selected.length) || !title.trim() || !body.trim()) return;
    const clientId = draft.clientId || crypto.randomUUID();
    setDraft({ ...draft, clientId });
    setSending(true);
    setError('');
    try {
      const { data } = await api.post('/notifications/announce', {
        title: title.trim(), body: body.trim(), audience, clientId,
        ...(audience === 'selected' ? { userIds: selected.map(person => person._id) } : {}),
      }, { timeout: 30000 });
      onSent(data.recipientCount);
    } catch (failure) {
      setError(errorText(failure, 'Delivery could not be confirmed. Retry this announcement.'));
    } finally { setSending(false); }
  }
  return <form className="nb-compose" onSubmit={submit}>
    <fieldset disabled={sending}>
      <label>Recipients
        <select required value={audience} onChange={event => update({ audience: event.target.value })}>
          <option value="">Choose an audience</option>
          {Object.entries(audiences).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </label>
      <p className="nb-hint">Recipients are chosen across NAVTA. The institution selector does not limit this announcement.</p>
      {audience === 'selected' && <PeoplePicker selected={selected} onChange={people => update({ selected: people })} />}
      <label>Title<input required value={title} maxLength={120} onChange={event => update({ title: event.target.value })} placeholder="What should people know?" /></label>
      <label>Message<textarea required rows={5} value={body} maxLength={3000} onChange={event => update({ body: event.target.value })} placeholder="Include the details and any next steps." /></label>
      {error && <p role="alert" className="nb-error">{error}</p>}
      <button type="submit" className="nb-primary" disabled={!audience || !title.trim() || !body.trim() || (audience === 'selected' && !selected.length)}>
        <Send size={16} />{sending ? 'Sending…' : audience ? 'Send to ' + target : 'Send announcement'}
      </button>
    </fieldset>
  </form>;
}

function Reminder({ count, item, open, dismiss }) {
  return <aside className="nb-reminder" aria-label="Unread notifications">
    <div className="nb-tools">
      <strong role="status"><BellRing size={17} />{count} unread notification{count === 1 ? '' : 's'}</strong>
      <button type="button" className="nb-icon" aria-label="Dismiss notification reminder" onClick={dismiss}><X size={18} /></button>
    </div>
    <p>{item.title}</p>
    <button className="nb-text" type="button" onClick={open}>View inbox <ChevronRight size={16} /></button>
  </aside>;
}

function ChatShortcut({ home, count, latest, onOpen, showAlert }) {
  const target = chatTarget(home, latest);
  const [dismissed, setDismissed] = useState('');
  const timestamp = latest?.createdAt;
  const alert = showAlert && count > 0 && timestamp && timestamp > dismissed;
  useEffect(() => {
    if (!alert) return;
    const timer = setTimeout(() => setDismissed(timestamp), 8000);
    return () => clearTimeout(timer);
  }, [alert, timestamp]);
  function visit() {
    if (timestamp) setDismissed(timestamp);
    onOpen();
  }
  return <>
    <Link className="nb-bell nb-chats" to={target} onClick={visit} title="Chats"
      aria-label={'Chats' + (count ? ', ' + count + ' unread ' + (count === 1 ? 'message' : 'messages') : '')}>
      <MessagesSquare size={20} aria-hidden="true" />
      {count > 0 && <span aria-hidden="true">{count > 99 ? '99+' : count}</span>}
    </Link>
    {alert && <aside className="nb-reminder" aria-label="Chat notification">
      <div className="nb-tools">
        <strong role="status"><MessageCircle size={17} aria-hidden="true" />{latest.title}</strong>
        <button type="button" className="nb-icon" aria-label="Dismiss chat notification" onClick={() => setDismissed(timestamp)}><X size={18} /></button>
      </div>
      <Link className="nb-text" to={target} onClick={visit}>Open chat <ChevronRight size={16} /></Link>
    </aside>}
  </>;
}

export default function NotificationBell({ user, onOpen }) {
  const main = user.role === 'admin' && user.isMainAdmin;
  const location = useLocation();
  const dialog = useRef(null);
  const heading = useRef(null);
  const bell = useRef(null);
  const [screen, setScreen] = useState('');
  const [seenReminder, setSeenReminder] = useState(false);
  const [item, setItem] = useState(null);
  const [page, setPage] = useState(1);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [pending, setPending] = useState('');
  const [error, setError] = useState('');
  const [draft, setDraft] = useState(defaultDraft);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState('');
  const inbox = screen === 'inbox';
  const sent = screen === 'sent';
  const [count, setCount] = useState(0);
  const home = chatHome(user);
  const { revision, setCounts, active } = useChatFeed();
  const summary = usePage(!screen && !pending ? '/notifications/summary' : '', home ? 10000 : true, setCount, revision);
  useEffect(() => {
    if (summary.data?.unreadChats) setCounts?.(summary.data.unreadChats);
  }, [summary.data, setCounts]);
  const list = usePage((inbox || sent) && !pending
    ? '/notifications' + (sent ? '/sent' : '') + '?page=' + page + (inbox && unreadOnly ? '&unread=true' : '') : '', true, setCount);
  const reminder = !seenReminder && user.role === 'admin' && !main && count > 0 && summary.data?.latestUnread;
  const latestChat = summary.data?.latestUnreadChat;
  const chatOnHome = home && latestChat && (location.pathname === dashboardPath(user) || location.pathname === '/')
    && (!active || !latestChat.path?.endsWith('=' + active));
  const showReminder = reminder && !(chatOnHome && reminder._id === latestChat._id);

  useEffect(() => {
    dialog.current?.close();
  }, [location.key]);
  useEffect(() => {
    if (screen) {
      if (!dialog.current.open) dialog.current.showModal();
      heading.current?.focus({ preventScroll: true });
      dialog.current.scrollTop = 0;
    }
  }, [screen, page, unreadOnly]);
  useEffect(() => {
    if (!reminder) return;
    const dismiss = event => { if (event.key === 'Escape') setSeenReminder(true); };
    document.addEventListener('keydown', dismiss);
    return () => document.removeEventListener('keydown', dismiss);
  }, [reminder]);

  function show(next, reset = true) {
    setError('');
    setNotice('');
    if (reset) setPage(1);
    setScreen(next);
  }
  function open() {
    onOpen();
    setSeenReminder(true);
    setUnreadOnly(false);
    show('inbox');
  }
  function close() {
    if (sending) return;
    dialog.current?.close();
    setScreen('');
    bell.current?.focus();
  }
  async function mark(id) {
    if (pending) return;
    setPending(id);
    setError('');
    try {
      const { data } = await api.patch('/notifications/' + (id === 'all' ? 'read-all' : id + '/read'), {}, { timeout: 15000 });
      setCount(data.unreadCount);
      setItem(current => current?._id === id ? { ...current, readAt: data.readAt } : current);
      if (id === 'all' || (unreadOnly && list.data?.items.length === 1)) setPage(1);
    } catch (failure) {
      setError(errorText(failure, 'Could not mark as read. Please try again.'));
    } finally { setPending(''); }
  }
  function inspect(entry) {
    setItem(entry);
    show(sent ? 'receipts' : 'detail', false);
    if (!sent && !entry.readAt) void mark(entry._id);
  }

  return <>
    {home && <ChatShortcut home={home} count={summary.data?.chatUnreadCount || 0} latest={latestChat}
      showAlert={!screen && !showReminder && chatOnHome}
      onOpen={() => { setSeenReminder(true); onOpen(); }} />}
    <button ref={bell} className="nb-bell" type="button" aria-haspopup="dialog" aria-expanded={Boolean(screen)}
      aria-label={'Notifications' + (count ? ', ' + count + ' unread' : '')} title="Notifications" onClick={open}>
      <Bell size={20} aria-hidden="true" />
      {count > 0 && <span aria-hidden="true">{count > 99 ? '99+' : count}</span>}
    </button>
    {showReminder && <Reminder item={reminder} count={count} open={open} dismiss={() => setSeenReminder(true)} />}
    <dialog className="nb-panel" ref={dialog} aria-labelledby="nb-title" onClose={() => setScreen('')}
      onCancel={event => { event.preventDefault(); close(); }}
      onClick={event => { if (event.currentTarget === event.target) close(); }}>
      {screen && <div className="nb-content">
        <header>
          <div className="nb-tools">
            {['detail', 'receipts', 'compose'].includes(screen) && <button type="button" disabled={sending} className="nb-icon" aria-label="Back"
              onClick={() => show(screen === 'receipts' ? 'sent' : 'inbox', false)}><ArrowLeft size={20} /></button>}
            <h2 id="nb-title" ref={heading} tabIndex={-1}>{titles[screen]}</h2>
            <button type="button" disabled={sending} aria-label="Close notifications" className="nb-icon" onClick={close}><X size={20} /></button>
          </div>
          {(inbox || sent) && <div className="nb-tools nb-tabs">
            <button type="button" aria-pressed={inbox && !unreadOnly} onClick={() => { setUnreadOnly(false); show('inbox'); }}>All</button>
            <button type="button" aria-pressed={inbox && unreadOnly} onClick={() => { setUnreadOnly(true); show('inbox'); }}>Unread</button>
            {main && <>
              <button type="button" aria-pressed={sent} onClick={() => show('sent')}>Sent</button>
              <button type="button" className="nb-text" onClick={() => show('compose')}><Megaphone size={16} />New announcement</button>
            </>}
          </div>}
        </header>
        {error && <p role="alert" className="nb-error">{error}</p>}
        {notice && <p role="status" className="nb-status">{notice}</p>}
        {inbox && count > 0 && <div className="nb-tools nb-actions">
          <span>{count} unread</span>
          <button className="nb-text" type="button" disabled={Boolean(pending)} onClick={() => mark('all')}><CheckCheck size={16} />Mark all as read</button>
        </div>}
        {(inbox || sent) && <>
          <PageStatus page={list} />
          {list.data && <>
            <ul>{list.data.items.map(entry => <Notice key={entry._id} item={entry} sent={sent} onOpen={() => inspect(entry)}
              mark={() => mark(entry._id)} busy={Boolean(pending)} />)}</ul>
            {!list.data.items.length && <p className="nb-status">{sent ? 'No announcements or releases yet.' : unreadOnly ? 'No unread notifications.' : 'No notifications yet.'}</p>}
            <Pager data={list.data} change={setPage} />
          </>}
        </>}
        {screen === 'detail' && <>
          <Detail item={item} close={close} />
          {item.readAt ? <p className="nb-read"><CheckCheck size={16} />Read {stamp(item.readAt)}</p>
            : <button type="button" className="nb-text" onClick={() => mark(item._id)} disabled={Boolean(pending)}>{pending ? 'Marking as read…' : 'Mark as read'}</button>}
        </>}
        {main && screen === 'receipts' && <Receipts item={item} />}
        {main && screen === 'compose' && <Composer draft={draft} setDraft={setDraft} sending={sending} setSending={setSending} onSent={total => {
          setDraft(defaultDraft);
          show('sent');
          setNotice('Announcement sent to ' + recipientLabel(total) + '.');
        }} />}
      </div>}
    </dialog>
  </>;
}
