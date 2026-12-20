import { useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import api from '../utils/api';
import { useChatCounts, useChatRead } from '../utils/chatNotifications';

const endpoint = '/institutions/chat';
const emptyMessages = [];
const failure = error => error.response?.data?.message || 'Chat request failed. Please retry.';
function titleOf(conversation, user) {
  if (conversation.kind !== 'direct') return conversation.title;
  return conversation.participants?.find(person => person?._id && person._id !== (user.id || user._id))?.name || 'Faculty–student conversation';
}

// Share cancellation and polling between pages. A previous cursor's messages
// must never appear or be marked read under a new request.
function useChatPage(path, params, pollMs = 0) {
  const [result, setResult] = useState(null);
  const [revision, refresh] = useReducer(n => n + 1, 0);
  const key = JSON.stringify(params);
  useEffect(() => {
    const controller = new AbortController();
    let pending = false;
    let unavailable = false;
    async function load() {
      if (pending || unavailable || controller.signal.aborted) return;
      pending = true;
      try {
        const { data } = await api.get(path, { params: JSON.parse(key), signal: controller.signal });
        if (!controller.signal.aborted) setResult({ key, data });
      } catch (err) {
        if (controller.signal.aborted) return;
        unavailable = [403, 404].includes(err.response?.status);
        setResult(current => ({ key, error: failure(err), data: !unavailable && current?.key === key ? current.data : null }));
      } finally {
        pending = false;
      }
    }
    const visibleRefresh = () => { if (!document.hidden) load(); };
    load();
    const timer = pollMs && setInterval(visibleRefresh, pollMs);
    if (pollMs) document.addEventListener('visibilitychange', visibleRefresh);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener('visibilitychange', visibleRefresh);
    };
  }, [path, key, revision, pollMs]);
  return result?.key === key ? { ...result, refresh } : { loading: true, refresh };
}

function InstituteThread({ id, user, faculty, refreshList }) {
  const [before, setBefore] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState(null);
  const [reason, setReason] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const clientId = useRef(null);
  const pane = useRef(null);
  const scroller = useRef(null);
  const nearBottom = useRef(true);
  const path = endpoint + '/' + id;
  const page = useChatPage(path + '/messages', before ? { before } : {}, before ? 0 : 6000);
  const active = page.data?.conversation?._id === id ? page.data.conversation : null;
  const messages = active ? page.data.messages : emptyMessages;
  useChatRead(active && !page.error ? id : '', messages);

  useLayoutEffect(() => {
    if (!page.loading && window.matchMedia?.('(max-width: 850px)').matches) pane.current?.scrollIntoView?.({ block: 'start' });
  }, [page.loading]);
  useLayoutEffect(() => {
    if (scroller.current && nearBottom.current) scroller.current.scrollTop = scroller.current.scrollHeight;
  }, [messages]);

  async function run(action) {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try { await action(); }
    catch (err) { setError(failure(err)); }
    finally { setBusy(false); }
  }

  function send(event) {
    event.preventDefault();
    if (!body.trim() || !active || active.closed) return;
    run(async () => {
      clientId.current ||= crypto.randomUUID();
      await api.post(path + '/messages', { body, clientId: clientId.current });
      setBody('');
      clientId.current = null;
      nearBottom.current = true;
      if (before) setBefore('');
      else page.refresh();
      refreshList();
    });
  }

  function submitReport(event) {
    event.preventDefault();
    run(async () => {
      await api.post(path + '/reports', { messageId: report, reason });
      setReport(null);
      setReason('');
      setNotice('Report sent to the institute administrator for review.');
    });
  }

  function toggleClosed() {
    run(async () => {
      await api.patch(path + '/close', { closed: !active.closed });
      page.refresh();
      refreshList();
    });
  }

  return <div ref={pane} className="inst-card inst-stack scroll-mt-24">
    {page.loading && <p role="status">Loading messages…</p>}
    {(page.error || (!page.loading && !active)) && <div role="alert" className="inst-error">
      {page.error || 'Conversation unavailable.'} <button type="button" onClick={page.refresh}>Retry messages</button>
    </div>}
    {error && <p role="alert" className="inst-error">{error}</p>}
    {notice && <p role="status" className="inst-notice">{notice}</p>}
    {active && <>
      <header className="inst-actions">
        <h3 className="[overflow-wrap:anywhere]">{titleOf(active, user)}</h3>
        {faculty && active.kind === 'class' && active.createdBy === (user.id || user._id) &&
          <button type="button" className="inst-secondary" disabled={busy} onClick={toggleClosed}>{active.closed ? 'Reopen discussion' : 'Close discussion'}</button>}
      </header>
      <div className="inst-actions">
        {page.data.hasMore && <button type="button" className="inst-secondary" disabled={busy} onClick={() => { nearBottom.current = true; setBefore(messages[0]._id); }}>Older messages</button>}
        {before && <button type="button" className="inst-secondary" disabled={busy} onClick={() => { nearBottom.current = true; setBefore(''); }}>Back to latest</button>}
      </div>
      <div className="inst-chat-messages" ref={scroller} role="log" aria-label="Conversation messages" onScroll={({ currentTarget: node }) => {
        nearBottom.current = node.scrollHeight - node.scrollTop - node.clientHeight < 80;
      }}>
        {messages.map(message => <article key={message._id} className={'inst-chat-message ' + (message.sender?._id === (user.id || user._id) ? 'is-own' : '')}>
          <small><strong>{message.sender?.name || 'Member'}</strong> · {message.sender?.role === 'student' ? 'Student' : 'Faculty'} · {new Date(message.createdAt).toLocaleString()}</small>
          <p className="whitespace-pre-wrap">{message.body}</p>
          {!message.redacted && <button type="button" className="inst-secondary" disabled={busy} onClick={() => { setReport(message._id); setReason(''); }}>Report message</button>}
        </article>)}
        {!messages.length && <p>No messages in this conversation yet.</p>}
      </div>
      {report && <form onSubmit={submitReport} className="inst-stack inst-card">
        <label>Reason for reporting<textarea rows={3} required maxLength={2000} value={reason} onChange={e => setReason(e.target.value)} /></label>
        <div className="inst-actions"><button disabled={busy}>Send report</button><button type="button" className="inst-secondary" disabled={busy} onClick={() => setReport(null)}>Cancel report</button></div>
      </form>}
      {active.closed ? <p>This discussion is closed.</p> : <form className="inst-stack" onSubmit={send}>
        <label>Message<textarea rows={3} maxLength={3000} value={body} disabled={busy} onChange={e => { setBody(e.target.value); clientId.current = null; }} required /></label>
        <button disabled={busy || !body.trim()}>{busy ? 'Sending…' : 'Send message'}</button>
      </form>}
    </>}
  </div>;
}

export default function InstitutionChat() {
  const { user } = useAuth();
  return <InstituteConversations key={user.id || user._id} user={user} />;
}

function InstituteConversations({ user }) {
  const faculty = ['teacher', 'external_teacher'].includes(user.role);
  const [params, setParams] = useSearchParams();
  const requested = params.get('conversation');
  const activeId = /^[a-f\d]{24}$/i.test(requested) ? requested.toLowerCase() : '';
  const counts = useChatCounts();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [peoplePage, setPeoplePage] = useState(1);
  const [threadPage, setThreadPage] = useState(1);
  const list = useChatPage(endpoint, { page: threadPage }, 15000);
  const recipients = useChatPage(endpoint + '/people', { page: peoplePage, search: query });
  const conversations = list.data?.conversations || [];
  const people = recipients.data?.people || [];
  const startRequest = useRef(null);

  useEffect(() => () => startRequest.current?.abort(), [activeId]);

  function choose(id) {
    const next = new URLSearchParams(params);
    next.set('tool', 'chat');
    next.set('conversation', id);
    setError('');
    setParams(next, { replace: true });
  }

  async function start(payload) {
    if (busy) return;
    const controller = new AbortController();
    startRequest.current = controller;
    setBusy(true);
    setError('');
    try {
      const { data } = await api.post(endpoint, payload, { signal: controller.signal });
      if (controller.signal.aborted) return;
      choose(data.conversation._id);
      list.refresh();
    } catch (err) {
      if (!controller.signal.aborted) setError(failure(err));
    } finally {
      if (startRequest.current === controller) {
        startRequest.current = null;
        setBusy(false);
      }
    }
  }

  function findPeople(event) {
    event.preventDefault();
    if (query === search.trim() && peoplePage === 1) recipients.refresh();
    setQuery(search.trim());
    setPeoplePage(1);
  }

  return <section className="inst-stack">
    <h2>Institute Chat</h2>
    <p>Contact your institute’s {faculty ? 'students' : 'faculty'} or join your class discussions. Direct conversations are participant-only. Administrators can review reported messages.</p>
    {error && <p role="alert" className="inst-error">{error}</p>}
    <div className="inst-chat-layout">
      <aside className="inst-stack min-w-0">
        <div className="inst-card inst-stack">
          <h3>Conversations</h3>
          {list.error && <p role="alert" className="inst-error">{list.error} <button type="button" onClick={list.refresh}>Retry conversations</button></p>}
          {list.loading && <p role="status">Loading conversations…</p>}
          <div className="flex max-h-56 flex-col gap-2 overflow-y-auto p-1 lg:max-h-[520px]">
            {conversations.map(conversation => <button key={conversation._id} type="button" aria-pressed={activeId === conversation._id}
              className={'inst-thread shrink-0 gap-2 ' + (activeId === conversation._id ? 'is-active' : 'inst-secondary')}
              onClick={() => choose(conversation._id)}>
              <span className="[overflow-wrap:anywhere]">{titleOf(conversation, user)}{conversation.closed ? ' · Closed' : ''}</span>
              {counts[conversation._id] > 0 && <b className="ml-auto shrink-0 rounded-full bg-blue-600 px-2 py-0.5 text-xs text-white">{counts[conversation._id]} <span className="sr-only">unread</span></b>}
            </button>)}
          </div>
          {!conversations.length && !list.loading && !list.error && <p>No conversations yet.</p>}
          {(list.data?.pages > 1 || threadPage > 1) && <div className="inst-actions">
            <button type="button" disabled={list.loading || threadPage <= 1} onClick={() => setThreadPage(threadPage - 1)}>Previous</button>
            <span>{threadPage}/{list.data?.pages || '…'}</span>
            <button type="button" disabled={!list.data || threadPage >= list.data.pages} onClick={() => setThreadPage(threadPage + 1)}>Next</button>
          </div>}
        </div>
        <details className="inst-card">
          <summary>Contact {faculty ? 'a student' : 'faculty'}</summary>
          <form className="inst-stack mt-3" onSubmit={findPeople}>
            <label>Search by name<input value={search} onChange={e => setSearch(e.target.value)} maxLength={120} /></label>
            <button disabled={recipients.loading}>Search members</button>
          </form>
          <div className="inst-stack mt-3">
            {recipients.error && <p role="alert" className="inst-error">{recipients.error}</p>}
            {people.map(person => <button type="button" className="inst-secondary" key={person._id} disabled={busy}
              onClick={() => start({ kind: 'direct', recipientId: person._id })}>
              {person.name} · {person.role === 'student' ? [person.classLevel, person.section].join(' ') : 'Faculty'}
            </button>)}
            {!people.length && !recipients.loading && !recipients.error && <p>No available recipients. Chat must be enabled for both accounts.</p>}
            <div className="inst-actions">
              <button type="button" disabled={recipients.loading || peoplePage <= 1} onClick={() => setPeoplePage(peoplePage - 1)}>Previous</button>
              <button type="button" disabled={!recipients.data?.hasMore} onClick={() => setPeoplePage(peoplePage + 1)}>More people</button>
            </div>
          </div>
        </details>
        {faculty && <details className="inst-card">
          <summary>Start a class discussion</summary>
          <form className="inst-stack mt-3" onSubmit={e => { e.preventDefault(); start({ kind: 'class', ...Object.fromEntries(new FormData(e.currentTarget)) }); }}>
            <label>Discussion title<input name="title" maxLength={140} required /></label>
            <label>Class<input name="classLevel" maxLength={40} placeholder="Class 11" required /></label>
            <label>Section (blank = all)<input name="section" maxLength={30} /></label>
            <button disabled={busy}>Create class chat</button>
          </form>
        </details>}
      </aside>
      {activeId ? <InstituteThread key={activeId} id={activeId} user={user} faculty={faculty} refreshList={list.refresh} />
        : <div className="inst-card inst-stack">
          {requested !== null && <p role="alert" className="inst-error">This chat link is invalid.</p>}
          <p>Select a conversation, contact {faculty ? 'a student' : 'faculty'}, or open a class discussion.</p>
        </div>}
    </div>
  </section>;
}

export function ChatModeration(){
  const [reports,setReports]=useState([]),[page,setPage]=useState(1),[pages,setPages]=useState(0),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  async function load(){try{const r=await api.get('/institutions/chat/reports',{params:{page}});setReports(r.data.reports);setPages(r.data.pages);}catch(err){setError(failure(err));}}
  useEffect(()=>{load();},[page]);
  async function resolve(report,hideMessage){setBusy(true);try{await api.patch('/institutions/chat/reports/'+report._id,{hideMessage});await load();}catch(err){setError(failure(err));}finally{setBusy(false);}}
  return <section className="inst-stack"><h2>Reported Chat Messages</h2><p>Review reported content from this institute. Ordinary direct conversations are not listed here.</p>{error&&<p role="alert">{error}</p>}{reports.map(report=><article key={report._id} className="inst-card inst-stack"><h3>{report.conversation?.title}</h3><p><strong>Message: </strong>{report.message?.body||'Message unavailable'}</p><p><strong>Report: </strong>{report.reason}</p><small>Reported by {report.reporter?.name} · {new Date(report.createdAt).toLocaleString()}</small><div className="inst-actions"><button disabled={busy} onClick={()=>resolve(report,false)}>Resolve report</button><button disabled={busy} className="inst-secondary" onClick={()=>resolve(report,true)}>Hide message & resolve</button></div></article>)}{!reports.length&&<p className="inst-card">No open reports.</p>}{pages>1&&<div className="inst-actions"><button disabled={page<=1} onClick={()=>setPage(page-1)}>Previous</button><span>{page}/{pages}</span><button disabled={page>=pages} onClick={()=>setPage(page+1)}>Next</button></div>}</section>;
}
