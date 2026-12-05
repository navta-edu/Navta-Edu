import {useEffect,useState} from 'react';
import {Link} from 'react-router-dom';
import {LayoutDashboard,RefreshCw,ArrowRight,ShieldCheck,UsersRound} from 'lucide-react';
import {useAuth} from '../context/AuthContext';
import api from '../utils/api';
import {ADMIN_TOOLS} from '../utils/adminNavigation';
import {subAdminTasks} from '../utils/subAdminNavigation';

export default function SubAdminOverview(){
  const {user,loadCurrentUser}=useAuth();
  const [loading,setLoading]=useState(true),[error,setError]=useState(''),[stats,setStats]=useState(null),[revision,setRevision]=useState(0);
  const tasks=subAdminTasks(user,ADMIN_TOOLS),modules=user.permissions?.length||0;
  useEffect(()=>{
    let cancelled=false;const controller=new AbortController();if(!user.assignedInstitutions?.length)sessionStorage.removeItem('navta-institution');setLoading(true);setError('');setStats(null);
    (async()=>{const fresh=await loadCurrentUser();if(fresh?.permissions?.includes('reports.view')){const result=await api.get('/admin/dashboard-stats',{signal:controller.signal,timeout:15000});if(!cancelled)setStats(result.data.stats);}})().catch(err=>{if(!cancelled)setError(err.response?.data?.message||'Unable to refresh access. Please try again.');}).finally(()=>{if(!cancelled)setLoading(false);});
    return()=>{cancelled=true;controller.abort();};
  },[loadCurrentUser,revision]);
  return <div className="subadmin-overview">
    <header className="admin-page-heading"><div><p className="admin-eyebrow">NAVTA TEAM</p><h1><LayoutDashboard size={24} aria-hidden="true"/>Overview</h1><p className="admin-page-description">Welcome, {user.name}. Open the work assigned to you by the Main Admin.</p></div><button className="subadmin-refresh" type="button" disabled={loading} onClick={()=>setRevision(v=>v+1)}><RefreshCw size={16} aria-hidden="true"/>{loading?'Refreshing…':'Refresh access'}</button></header>
    {error&&<p role="alert" className="subadmin-message">{error}</p>}
    {loading?<p role="status">Refreshing your workspace…</p>:<>
      <div className="subadmin-metrics" aria-label="Workspace summary"><a href="#team-tools" onClick={event=>{event.preventDefault();document.getElementById('team-tools')?.scrollIntoView({behavior:'smooth'});}}><ShieldCheck size={20} aria-hidden="true"/><strong>{modules}</strong><span>Assigned modules</span><ArrowRight size={16} aria-hidden="true"/></a><a href="#team-tools" onClick={event=>{event.preventDefault();document.getElementById('team-tools')?.scrollIntoView({behavior:'smooth'});}}><LayoutDashboard size={20} aria-hidden="true"/><strong>{tasks.length}</strong><span>Available tools</span><ArrowRight size={16} aria-hidden="true"/></a>{stats&&[['Students',stats.studentsCount],['Faculty',stats.teachersCount]].map(([label,value])=>user.permissions?.includes('members.manage')&&!(user.assignedInstitutions?.length)?<Link key={label} to="/admin#users"><UsersRound size={20} aria-hidden="true"/><strong>{value}</strong><span>{label}</span><ArrowRight size={16} aria-hidden="true"/></Link>:<div key={label}><UsersRound size={20} aria-hidden="true"/><strong>{value}</strong><span>{label}</span></div>)}</div>
      <section id="team-tools" className="subadmin-section" aria-labelledby="team-tools-title"><div className="admin-section-heading"><div><h2 id="team-tools-title">Your work</h2><p>Choose a tool to get started.</p></div></div>{tasks.length?<div className="subadmin-task-grid">{tasks.map(task=>{const Icon=task.icon;return <Link key={task.id} to={task.to} className="subadmin-task"><span className="admin-tool-icon"><Icon size={20} aria-hidden="true"/></span><strong>{task.label}</strong><small>{task.description}</small><ArrowRight className="subadmin-task-arrow" size={17} aria-hidden="true"/></Link>;})}</div>:<p className="subadmin-message">No work modules have been enabled yet. Ask the Main Admin to grant access in Team Access, then choose Refresh access.</p>}</section>
      <section className="subadmin-access-note"><ShieldCheck size={20} aria-hidden="true"/><div><h2>Your access</h2><p>You are part of the NAVTA admin team. The Main Admin controls your modules and permissions.</p><Link to="/settings">Account settings <ArrowRight size={14} aria-hidden="true"/></Link></div></section>
    </>}
  </div>;
}
