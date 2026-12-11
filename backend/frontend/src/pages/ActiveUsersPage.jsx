import { useEffect, useState } from 'react';
import { Activity, RefreshCw, Search } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import api from '../utils/api';

const roles = { admin: 'Admin / Team', student: 'Student', teacher: 'Faculty', external_teacher: 'Educator', parent: 'Guardian' };
const statuses = { active: 'Active', idle: 'Idle / Background', offline: 'Offline' };
const field = 'block w-full rounded-xl border border-slate-300 bg-transparent px-3 py-2.5 dark:border-slate-600';

export default function ActiveUsersPage() {
  const { user } = useAuth();
  const [data, setData] = useState(null), [error, setError] = useState(''), [loading, setLoading] = useState(true);
  const [status, setStatus] = useState('all'), [role, setRole] = useState('all'), [query, setQuery] = useState(''), [search, setSearch] = useState(''), [page, setPage] = useState(1), [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!user?.isMainAdmin) return;
    let disposed = false, inFlight = false;
    const controller = new AbortController();
    const load = async () => {
      if (inFlight || disposed) return;
      inFlight = true;
      try {
        const response = await api.get('/presence/active', { params: { status, role, search, page }, signal: controller.signal });
        if (!disposed) { setData(response.data); setError(''); }
      } catch (failure) {
        if (!disposed) setError(failure.response?.data?.message || 'Unable to refresh activity. Please retry.');
      } finally { inFlight = false; if (!disposed) setLoading(false); }
    };
    setLoading(true); setData(null); void load();
    const refresh = () => { if (!document.hidden) void load(); };
    const timer = setInterval(refresh, 20000);
    document.addEventListener('visibilitychange', refresh);
    return () => { disposed = true; controller.abort(); clearInterval(timer); document.removeEventListener('visibilitychange', refresh); };
  }, [user?.isMainAdmin, status, role, search, page, revision]);
  if (!user?.isMainAdmin) return <p role="alert">Only the System Admin can view site activity.</p>;
  return <section className="space-y-5">
    <header className="admin-page-heading"><div><p className="admin-eyebrow">PEOPLE & SYSTEM</p><h1><Activity size={24} aria-hidden="true" />Active Users</h1><p className="admin-page-description">See who is connected and which part of NAVTA they have open.</p></div><button type="button" className="rounded-xl border px-4 py-2" onClick={() => setRevision(value => value + 1)} disabled={loading}><RefreshCw size={16} className="mr-2 inline" aria-hidden="true" />{loading ? 'Refreshing…' : 'Refresh'}</button></header>
    <p className="text-sm text-slate-600 dark:text-slate-300">Active means recent interaction in a visible tab. Idle includes background tabs. A page being open does not measure study progress. Recent users are retained for 24 hours.</p>
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-5" aria-label="Site activity summary">{[['Active', 'active'], ['Idle', 'idle'], ['Offline', 'offline'], ['On study pages', 'studying'], ['In work tools', 'working']].map(([label, key]) => <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900" key={key}><strong className="block text-2xl">{data ? data.summary[key] : '—'}</strong><span className="text-sm">{label}</span></div>)}</div>
    <form className="grid gap-3 rounded-2xl border p-4 sm:grid-cols-2 xl:grid-cols-4" onSubmit={event => { event.preventDefault(); setPage(1); setSearch(query.trim()); }}>
      <label className="text-sm font-semibold">Status<select className={field} value={status} onChange={event => { setPage(1); setStatus(event.target.value); }}><option value="all">All statuses</option>{Object.entries(statuses).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
      <label className="text-sm font-semibold">Role<select className={field} value={role} onChange={event => { setPage(1); setRole(event.target.value); }}><option value="all">All roles</option>{Object.entries(roles).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
      <label className="text-sm font-semibold">Search name<input className={field} value={query} maxLength={100} onChange={event => setQuery(event.target.value)} /></label><button className="self-end rounded-xl border px-4 py-2.5" type="submit"><Search className="mr-2 inline" size={16} aria-hidden="true" />Search users</button>
    </form>
    {error && <p role="alert" className="rounded-xl border border-red-300 p-3 text-red-700 dark:text-red-300">{error} {data && 'Showing the last successful update.'}</p>}
    {loading && !data && <p role="status">Loading recent activity…</p>}
    {data?.limited && <p role="status" className="rounded-xl border border-amber-300 p-3 text-sm">Showing activity from the 10,000 most recently seen tabs. Counts and older users may be incomplete.</p>}
    {data && <><p className="text-sm text-slate-500">Updated {new Date(data.checkedAt).toLocaleTimeString()} · {data.total} matching users</p><div className="grid gap-3 lg:grid-cols-2">{data.people.map(person => <article key={person._id} className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900"><div className="flex flex-wrap items-start justify-between gap-2"><div><h2 className="font-bold">{person.name}</h2><p className="text-sm text-slate-500">{roles[person.role] || person.role}{person.classLevel ? ` · ${person.classLevel}` : ''}</p></div><span className={'rounded-full px-3 py-1 text-xs font-semibold ' + (person.status === 'active' ? 'bg-emerald-100 text-emerald-900' : person.status === 'idle' ? 'bg-amber-100 text-amber-900' : 'bg-slate-100 text-slate-700')}>{statuses[person.status]}</span></div><p className="mt-3 font-medium">{person.status === 'offline' ? 'Last screen: ' : 'Screen: '}{person.activity}</p><p className="mt-1 text-sm text-slate-500">Last seen {new Date(person.lastSeenAt).toLocaleString()}</p></article>)}</div>{!data.people.length && <p className="rounded-2xl border p-5">No recent users match these filters. Activity appears as signed-in users open NAVTA pages.</p>}{data.pages > 1 && <nav aria-label="Activity pages" className="flex items-center gap-3"><button type="button" disabled={page <= 1} onClick={() => setPage(value => value - 1)} className="rounded-lg border px-3 py-2 disabled:opacity-50">Previous</button><span>Page {page} of {data.pages}</span><button type="button" disabled={page >= data.pages} onClick={() => setPage(value => value + 1)} className="rounded-lg border px-3 py-2 disabled:opacity-50">Next</button></nav>}</>}
  </section>;
}
