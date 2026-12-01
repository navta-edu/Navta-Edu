import { useEffect, useState } from 'react';
import ChapterRevision, { revisionApi } from '../components/ChapterRevision';

export default function ChapterRevisionManager() {
  const [config,setConfig]=useState(null);
  const [error,setError]=useState('');
  const [key,setKey]=useState({subject:'',classLevel:'',exam:'Boards',chapter:''});
  useEffect(()=>{revisionApi('/config').then(setConfig).catch(failure=>setError(failure.message));},[]);
  const subjects=Object.keys(config?.chapters || {});
  const classes=Object.keys(config?.chapters?.[key.subject] || {});
  const chapters=config?.chapters?.[key.subject]?.[key.classLevel] || [];
  return <main className="mx-auto max-w-5xl space-y-6 p-4 text-slate-900 dark:text-white sm:p-8"><div><h1 className="text-3xl font-bold">Chapter revision</h1><p className="mt-2 text-slate-500">Create flashcards and step-by-step flowcharts for each chapter. Publish reviewed content to Study Notes.</p></div>{error&&<p role="alert" className="text-red-600">{error}</p>}<div className="grid gap-4 rounded-2xl border bg-white p-5 dark:border-slate-700 dark:bg-slate-900 sm:grid-cols-2">{[['subject','Subject',subjects],['classLevel','Class',classes],['exam','Preparation',config?.exams||[]],['chapter','Chapter',chapters]].map(([field,label,values])=><label key={field} className="space-y-1 text-sm font-semibold"><span>{label}</span><select className="w-full rounded-lg border bg-transparent p-2 dark:border-slate-600 dark:bg-slate-900" disabled={!values.length} value={key[field]} onChange={event=>{if(Object.values(key).every(Boolean)&&!window.confirm('Switch chapter? Save your edits first to keep them.'))return;setKey(current=>({...current,[field]:event.target.value,...(field==='subject'?{classLevel:'',chapter:''}:field==='classLevel'?{chapter:''}:{})}));}}><option value="">Choose {label.toLowerCase()}</option>{values.map(value=><option key={value}>{value}</option>)}</select></label>)}</div><ChapterRevision key={JSON.stringify(key)} {...key} editable /></main>;
}
