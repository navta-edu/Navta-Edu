import {useAuth} from '../context/AuthContext';
import {hasFeature} from '../utils/memberFeatures';
import { useEffect, useState } from 'react';
import { getAuthenticatedHeaders } from '../utils/portalTest';

const input = 'w-full rounded-lg border border-slate-300 bg-transparent p-2 dark:border-slate-600';
const button = 'rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold disabled:opacity-40 dark:border-slate-600';
export async function revisionApi(path, options = {}) {
  const response = await fetch('/api/chapter-revision' + path, { ...options, headers: getAuthenticatedHeaders(options.body ? {'Content-Type':'application/json'} : {}) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || 'Chapter revision could not be loaded.');
  return data;
}
function ChapterRevisionContent({ subject, classLevel, exam, chapter, editable = false }) {
  const [resource, setResource] = useState(null);
  const [cards, setCards] = useState([]);
  const [flowcharts, setFlowcharts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [source, setSource] = useState('');
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const key = { subject, classLevel, exam, chapter };
  const valid = Object.values(key).every(Boolean);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(''); setMessage(''); setResource(null); setCards([]); setFlowcharts([]); setIndex(0); setFlipped(false);
    if (!valid) { setLoading(false); return () => controller.abort(); }
    revisionApi((editable ? '/admin?' : '/?') + new URLSearchParams(key), {signal:controller.signal}).then(data => {
      if (controller.signal.aborted) return;
      setResource(data.resource); setCards(data.resource?.cards || []); setFlowcharts(data.resource?.flowcharts || []);
    }).catch(failure => { if(!controller.signal.aborted) setError(failure.message); }).finally(() => { if(!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [subject, classLevel, exam, chapter, editable]);
  async function save(published) {
    setBusy(true); setError(''); setMessage('');
    try {
      const data = await revisionApi('/', {method:'PUT', body:JSON.stringify({...key,cards,flowcharts,published,revision:resource?.revision || 0})});
      setResource(data.resource); setCards(data.resource.cards); setFlowcharts(data.resource.flowcharts);
      setMessage(published ? 'Published to this chapter in Study Notes.' : 'Draft saved. Students cannot see this draft.');
    } catch(failure) { setError(failure.message); } finally {setBusy(false);}
  }
  async function generate() {
    if ((cards.length || flowcharts.length) && !window.confirm('Replace the current editor content with a new draft? Saved content remains until you save again.')) return;
    setBusy(true); setError(''); setMessage('');
    try {
      const data = await revisionApi('/generate',{method:'POST',body:JSON.stringify({...key,source})});
      setCards(data.draft.cards); setFlowcharts(data.draft.flowcharts); setIndex(0); setFlipped(false);
      setMessage('AI draft ready. Review the facts, formulas, and sequence before publishing.');
    } catch(failure) {setError(failure.message);} finally {setBusy(false);}
  }
  if (!valid) return editable ? <p>Choose a chapter to create flashcards and flowcharts.</p> : null;
  if (loading) return <p role="status" className="p-4">Loading chapter revision…</p>;
  if (!editable && !cards.length && !flowcharts.length && !error) return null;
  return <section className="mb-5 space-y-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900">
    <div><h2 className="text-xl font-bold">Chapter flashcards and flowcharts</h2><p className="text-sm text-slate-500">{chapter} · {classLevel} · {exam}{editable && (resource?.published ? ' · Published' : ' · Draft')}</p></div>
    {error && <p role="alert" className="text-red-600">{error}</p>}
    {message && <p role="status" className="rounded-lg bg-blue-50 p-3 text-blue-900">{message}</p>}
    {editable && <fieldset disabled={busy} className="space-y-5">
      <details><summary className="cursor-pointer font-semibold">Generate a chapter draft with AI</summary><label className="mt-3 block text-sm">Source notes (optional, up to 30,000 characters)<textarea className={input} rows={5} maxLength={30000} value={source} onChange={event=>setSource(event.target.value)} /></label><button type="button" className={button} onClick={generate}>Generate draft</button><p className="mt-2 text-sm text-slate-500">Review generated material before publishing. You can also create everything manually.</p></details>
      <div className="space-y-3"><h3 className="font-bold">Flashcards ({cards.length}/100)</h3>{cards.map((card,i)=><div key={i} className="space-y-2 rounded-xl border p-3"><label className="block text-sm">Card {i+1} — question<textarea className={input} rows={2} maxLength={2000} value={card.front} onChange={event=>setCards(items=>items.map((item,n)=>n===i?{...item,front:event.target.value}:item))} /></label><label className="block text-sm">Answer<textarea className={input} rows={3} maxLength={6000} value={card.back} onChange={event=>setCards(items=>items.map((item,n)=>n===i?{...item,back:event.target.value}:item))} /></label><button type="button" className={button} onClick={()=>setCards(items=>items.filter((_,n)=>n!==i))}>Remove card {i+1}</button></div>)}<button type="button" className={button} disabled={cards.length>=100} onClick={()=>setCards(items=>[...items,{front:'',back:''}])}>Add flashcard</button></div>
      <div className="space-y-3"><h3 className="font-bold">Flowcharts ({flowcharts.length}/15)</h3>{flowcharts.map((flow,i)=><div key={i} className="space-y-2 rounded-xl border p-3"><label className="block text-sm">Flowchart title<input className={input} maxLength={200} value={flow.title} onChange={event=>setFlowcharts(items=>items.map((item,n)=>n===i?{...item,title:event.target.value}:item))} /></label><label className="block text-sm">Steps in order (one per line, 2–30 steps)<textarea className={input} rows={6} value={flow.steps.join('\n')} onChange={event=>setFlowcharts(items=>items.map((item,n)=>n===i?{...item,steps:event.target.value.split('\n')}:item))} /></label><button type="button" className={button} onClick={()=>setFlowcharts(items=>items.filter((_,n)=>n!==i))}>Remove flowchart {i+1}</button></div>)}<button type="button" className={button} disabled={flowcharts.length>=15} onClick={()=>setFlowcharts(items=>[...items,{title:'',steps:['','']}])}>Add flowchart</button></div>
      <div className="flex flex-wrap gap-3"><button type="button" className={button} onClick={()=>save(false)}>Save draft / unpublish</button><button type="button" className="rounded-lg bg-primary-600 px-4 py-2 font-semibold text-white" onClick={()=>save(true)}>Publish chapter revision</button></div>
    </fieldset>}
    {busy && <p role="status">Working…</p>}
    {cards.length>0 && <div className="space-y-3 border-t pt-4"><h3 className="font-bold">{editable?'Student preview — flashcards':'Flashcards'}</h3><p className="text-sm">Card {Math.min(index,cards.length-1)+1} of {cards.length}</p><button type="button" aria-label={flipped?'Show question':'Reveal answer'} aria-pressed={flipped} onClick={()=>setFlipped(value=>!value)} className="min-h-40 w-full whitespace-pre-wrap rounded-xl border-2 border-primary-300 p-5 text-left"><span className="mb-2 block text-sm font-bold text-primary-600">{flipped?'Answer':'Question'}</span>{cards[Math.min(index,cards.length-1)]?.[flipped?'back':'front']}</button><div className="flex flex-wrap gap-2"><button type="button" className={button} disabled={index<=0} onClick={()=>{setIndex(value=>value-1);setFlipped(false);}}>Previous card</button><button type="button" className={button} onClick={()=>setFlipped(value=>!value)}>{flipped?'Show question':'Reveal answer'}</button><button type="button" className={button} disabled={index>=cards.length-1} onClick={()=>{setIndex(value=>value+1);setFlipped(false);}}>Next card</button></div></div>}
    {flowcharts.length>0 && <div className="space-y-5 border-t pt-4"><h3 className="font-bold">{editable?'Student preview — flowcharts':'Flowcharts'}</h3>{flowcharts.map((flow,i)=><div key={i}><h4 className="mb-3 font-semibold">{flow.title}</h4><ol className="mx-auto max-w-xl">{flow.steps.map((step,n)=><li key={n} className="text-center">{n>0 && <span aria-hidden="true" className="block py-1 text-xl text-primary-600">↓</span>}<div className="whitespace-pre-wrap rounded-xl border border-primary-300 bg-primary-50 p-3 text-slate-900"><span className="sr-only">Step {n+1}. </span>{step}</div></li>)}</ol></div>)}</div>}
  </section>;
}

export default function ChapterRevision(props){const {user}=useAuth();return hasFeature(user,'revision')?<ChapterRevisionContent {...props}/>:null;}
