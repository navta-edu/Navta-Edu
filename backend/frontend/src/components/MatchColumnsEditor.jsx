import { Plus, X } from 'lucide-react';
import { emptyMatchColumns, nextLabel } from '../utils/matchingColumns';
export { emptyMatchColumns, validMatchColumns } from '../utils/matchingColumns';

const field = 'w-full min-w-0 rounded-lg border border-slate-300 bg-white p-2 text-sm text-slate-900 dark:border-slate-600 dark:bg-slate-900 dark:text-white';

export default function MatchColumnsEditor({ value, onChange, disabled }) {
  const columns = value || emptyMatchColumns();
  return <fieldset disabled={disabled} className="my-4 min-w-0 rounded-xl border border-slate-300 p-3 dark:border-slate-700">
    <legend className="px-1 font-bold">Match the Following</legend>
    <p className="mb-3 text-sm">Use 2–10 entries on each side. Keep the printed labels and check the four answer choices, for example A–2, B–1.</p>
    <div className="grid min-w-0 gap-4 lg:grid-cols-2">
      {['left', 'right'].map(side => {
        const title = side === 'left' ? 'Left' : 'Right';
        const rows = Array.isArray(columns[side]) ? columns[side] : [];
        const set = updated => onChange({ ...columns, [side]: updated });
        const update = (index, change) => set(rows.map((row, i) => i === index ? { ...row, ...change } : row));
        return <div key={side} className="min-w-0 space-y-2">
          <label className="block text-sm font-semibold">{title} column title
            <input className={field} value={columns[side + 'Title'] || ''} onChange={e => onChange({ ...columns, [side + 'Title']: e.target.value })} />
          </label>
          {rows.map((row, index) => <div key={index} className="grid grid-cols-[3.5rem_minmax(0,1fr)_2rem] items-start gap-1.5">
            <input aria-label={title + ' label ' + (index + 1)} className={field} value={row?.label ?? ''} onChange={e => update(index, { label: e.target.value })} />
            <textarea aria-label={title + ' entry ' + (index + 1)} className={field} placeholder="Entry" rows={2} value={row?.text ?? ''} onChange={e => update(index, { text: e.target.value })} />
            <button type="button" aria-label={'Remove ' + side + ' entry ' + (index + 1)} disabled={rows.length <= 2} onClick={() => set(rows.filter((_, i) => i !== index))} className="rounded-lg px-1.5 py-2 text-rose-600 disabled:opacity-25"><X size={17}/></button>
          </div>)}
          <button type="button" disabled={rows.length >= 10} className="inline-flex items-center gap-1 text-sm font-semibold text-blue-700 disabled:opacity-40 dark:text-sky-300" onClick={() => set([...rows, { label: nextLabel(side, rows), text: '' }])}>
            <Plus size={16}/> Add {side} entry
          </button>
        </div>;
      })}
    </div>
  </fieldset>;
}
