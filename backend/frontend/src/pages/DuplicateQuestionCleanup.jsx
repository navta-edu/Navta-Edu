import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import api from '../utils/api';
import { selectedInstitution } from '../utils/institutionAccess';
import { staffCan } from '../utils/memberFeatures';

const field = 'w-full rounded-lg border border-slate-300 bg-transparent p-2 dark:border-slate-600';
const button = 'rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold disabled:opacity-50 dark:border-slate-600';
async function request(path, body, signal) {
  try {
    const response = body ? await api.post('/question-duplicates/' + path, body, { signal }) : await api.get('/question-duplicates/' + path, { signal });
    return response.data;
  } catch (error) { throw new Error(error.response?.data?.message || 'Duplicate questions could not be checked.', { cause: error }); }
}
function CleanupContent({ scope }) {
  const [filters, setFilters] = useState({ subject: '', classLevel: '', exam: '', chapter: '' });
  const [preview, setPreview] = useState(null);
  const [history, setHistory] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const operation = useRef(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    const controller = new AbortController();
    request('batches', null, controller.signal).then(data => { if (!controller.signal.aborted) setHistory(data.batches || []); })
      .catch(failure => { if (!controller.signal.aborted) setError(failure.message); });
    return () => { alive.current = false; controller.abort(); operation.current?.abort(); };
  }, []);
  async function act(action, body) {
    if (operation.current) return;
    const controller = new AbortController(); operation.current = controller;
    setBusy(true); setError(''); setMessage('');
    try {
      const data = await request(action, body, controller.signal);
      if (!alive.current || controller.signal.aborted) return;
      setMessage(data.message || 'Duplicate check complete.');
      if (action === 'preview') setPreview(data);
      else { setPreview(null); const next = await request('batches', null, controller.signal); if (!controller.signal.aborted) setHistory(next.batches || []); }
    } catch (failure) { if (alive.current && !controller.signal.aborted) setError(failure.message); }
    finally { operation.current = null; if (alive.current) setBusy(false); }
  }
  return <main className="mx-auto max-w-5xl space-y-5 p-4 text-slate-900 dark:text-slate-100">
    <header><h1 className="text-2xl font-extrabold">Duplicate Questions</h1>
      <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">New exact copies are skipped automatically when questions are saved or imported. Check older questions here and keep one complete copy.</p>
      <p className="mt-2 text-sm font-semibold">{scope ? 'Checking the selected institution only.' : 'Checking the shared NAVTA library only. Select an institution above to check its questions.'}</p>
    </header>
    <section className="space-y-4 rounded-xl border border-slate-300 p-4 dark:border-slate-600">
      <h2 className="text-lg font-bold">Check existing questions</h2>
      <p className="text-sm">Questions with different answers, numbers, signs, diagrams, marks or chapter assignments are kept. Case-study groups and unresolved diagrams need manual review.</p>
      <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1 text-sm">Subject<select className={field} value={filters.subject} onChange={event => { setFilters({ ...filters, subject: event.target.value }); setPreview(null); }}><option value="">All subjects</option>{['Science', 'Social Science', 'Maths', 'Physics', 'Chemistry', 'Biology'].map(value => <option key={value}>{value}</option>)}</select></label>
        <label className="grid gap-1 text-sm">Class<select className={field} value={filters.classLevel} onChange={event => { setFilters({ ...filters, classLevel: event.target.value }); setPreview(null); }}><option value="">All classes</option>{[6, 7, 8, 9, 10, 11, 12].map(value => <option key={value}>{'Class ' + value}</option>)}</select></label>
        <label className="grid gap-1 text-sm">Preparation<select className={field} value={filters.exam} onChange={event => { setFilters({ ...filters, exam: event.target.value }); setPreview(null); }}><option value="">All preparation</option>{['Boards', 'NEET', 'JEE'].map(value => <option key={value}>{value}</option>)}</select></label>
        <label className="grid gap-1 text-sm">Chapter (optional)<input className={field} maxLength={180} value={filters.chapter} onChange={event => { setFilters({ ...filters, chapter: event.target.value }); setPreview(null); }} placeholder="Exact chapter name" /></label>
      </fieldset>
      <button type="button" className={button} disabled={busy} onClick={() => act('preview', filters)}>{busy ? 'Working…' : 'Check for exact copies'}</button>
    </section>
    {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-800 dark:bg-red-950 dark:text-red-200">{error}</p>}
    {message && <p role="status" className="rounded-lg bg-sky-50 p-3 text-sky-900 dark:bg-sky-950 dark:text-sky-100">{message}</p>}
    {preview && <section className="space-y-3 rounded-xl border border-slate-300 p-4 dark:border-slate-600">
      <h2 className="text-lg font-bold">{preview.duplicateCount} exact copies found</h2>
      <p className="text-sm">Checked {preview.scanned} questions. {preview.protectedGroups || 0} case-group questions were kept for manual review.</p>
      {preview.incomplete && <p role="note" className="text-sm text-amber-800 dark:text-amber-200">This check reached its limit. Narrow the subject, class or chapter filters to check the remaining questions.</p>}
      {preview.groups.map(group => <article key={group.canonicalId} className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800"><p className="whitespace-pre-wrap break-words text-sm">{group.question}</p><p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{group.subject} · {group.classLevel} · {group.chapter} · Keep one, remove {group.copies} {group.copies === 1 ? 'copy' : 'copies'}</p></article>)}
      {preview.duplicateCount > 0 && <><p className="text-sm">Removal archives exact copies from the active bank. Saved papers, attempts and original PYQ papers keep their references. You can Undo this cleanup for 30 days.</p><button type="button" className={button + ' bg-indigo-700 text-white'} disabled={busy} onClick={() => act('archive', { previewId: preview.id })}>Remove {preview.duplicateCount} exact copies</button></>}
    </section>}
    <section className="space-y-3"><h2 className="text-lg font-bold">Recent cleanups</h2>
      {!history.length && <p className="text-sm">No cleanup has been applied in this scope.</p>}
      {history.map(batch => <article key={batch.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-300 p-3 dark:border-slate-600"><div><p className="font-semibold">{batch.duplicateCount} copies · {batch.status === 'undone' ? 'Restored' : 'Removed from active bank'}</p><p className="text-xs">{new Date(batch.archivedAt || batch.createdAt).toLocaleString('en-IN')} · Undo available until {new Date(batch.expiresAt).toLocaleDateString('en-IN')}</p></div>{batch.status === 'archived' && <button type="button" className={button} disabled={busy || !batch.canUndo} onClick={() => act('undo', { batchId: batch.id })}>Undo cleanup</button>}</article>)}
    </section>
  </main>;
}
export default function DuplicateQuestionCleanup() {
  const { user } = useAuth();
  const scope = selectedInstitution();
  if (user?.role !== 'admin' || !staffCan(user, 'questions.manage')) return <p className="p-4" role="alert">Question Bank permission is required.</p>;
  return <CleanupContent key={String(user._id || user.id || '') + ':' + scope} scope={scope} />;
}
