import {useEffect,useState} from 'react';
import {Link} from 'react-router-dom';
import {useAuth} from '../context/AuthContext';
import api from '../utils/api';
export default function UpcomingActivities(){
  const {user}=useAuth(),[items,setItems]=useState(null),[error,setError]=useState('');
  useEffect(()=>{let active=true;if(!user?.institution){setItems([]);return;}api.get('/institutions/upcoming').then(r=>{if(active)setItems(r.data.activities);}).catch(()=>{if(active)setError('Upcoming activities could not be loaded. Open My Institution to check your schedule.');});return()=>{active=false;};},[user?.id,user?.institution]);
  return <section className="h-full rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"><h2 className="font-bold">Upcoming</h2><p className="mb-3 text-sm text-slate-500">Your institution schedule</p>{error?<p role="alert">{error}</p>:items===null?<p role="status">Loading schedule…</p>:!items.length?<p>No upcoming activities assigned to you.</p>:<ul className="space-y-3">{items.map(item=><li key={item.id}><Link className="block rounded border p-3 hover:bg-primary-500/10" to={'/institution?tool='+item.tool}><strong className="block">{item.title}</strong><span className="text-sm">{item.type} · {new Date(item.startsAt).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'})}</span></Link></li>)}</ul>}</section>;
}
