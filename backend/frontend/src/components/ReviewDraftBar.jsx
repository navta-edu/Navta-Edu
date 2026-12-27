import { ArchiveRestore, CheckCircle2, Save } from 'lucide-react';

export default function ReviewDraftBar({ draft, disabled = false, subtitle }) {
  const { pending, savedAt, error, saving, restore, discard } = draft;
  if (!pending && !savedAt && !error && !saving) return null;
  const date = pending?.savedAt || savedAt;
  const time = date && new Date(date).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  return (
    <div className="my-3 flex flex-wrap items-center gap-3 rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
      {pending ? <ArchiveRestore size={20}/> : saving || error ? <Save size={18}/> : <CheckCircle2 size={18}/>}
      <div className="min-w-0 flex-1 basis-48 break-words" role="status">
        {pending ? <><strong>Continue your draft</strong><p>{subtitle}</p><p>Last saved on this browser · {time}</p></>
          : !error && (saving ? 'Saving on this browser…' : 'Draft saved on this browser · ' + time)}
        {error && <p role="alert" className="text-rose-700 dark:text-rose-300">{error}</p>}
      </div>
      {pending && <div className="flex flex-wrap gap-2">
        <button type="button" disabled={disabled || saving} onClick={restore} className="rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white disabled:opacity-50">Resume draft</button>
        <button type="button" disabled={disabled || saving} onClick={() => {
          if (window.confirm('Discard this saved draft from this browser? This cannot be undone.')) discard();
        }} className="rounded-lg border border-slate-300 px-3 py-2 font-semibold disabled:opacity-50">Discard draft</button>
      </div>}
    </div>
  );
}
