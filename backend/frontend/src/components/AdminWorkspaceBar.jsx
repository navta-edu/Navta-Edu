import InstitutionScope from './InstitutionScope';
import { useAuth } from '../context/AuthContext';
import { canUseAdminTool } from '../utils/institutionAccess';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Search, X, ChevronRight } from 'lucide-react';
import { ADMIN_GROUPS, activeAdminTool, searchAdminTools } from '../utils/adminNavigation';

export default function AdminWorkspaceBar() {
  const {user}=useAuth();
  const location = useLocation();
  const tool = activeAdminTool(location.pathname, location.hash);
  const group = ADMIN_GROUPS.find(item => item.id === tool.group);
  const dialog = useRef(null);
  const search = useRef(null);
  const trigger = useRef(null);
  const [query, setQuery] = useState('');
  const results = searchAdminTools(query).filter(tool => canUseAdminTool(user,tool));
  function open() { setQuery(''); dialog.current?.showModal(); search.current?.focus(); }
  function close() { dialog.current?.close(); trigger.current?.focus(); }
  useEffect(() => { dialog.current?.close(); }, [location.pathname, location.hash]);
  return <>
    <div className="admin-workspace-bar">
      <nav aria-label="Admin breadcrumb"><Link to="/admin">Admin</Link><ChevronRight size={14} aria-hidden="true" />{group && <><span>{group.label}</span><ChevronRight size={14} aria-hidden="true" /></>}<span aria-current="page">{tool.label}</span></nav>
      <InstitutionScope />
      <button ref={trigger} type="button" className="admin-tool-search-trigger" onClick={open}><Search size={16} aria-hidden="true" /><span>Find a tool</span></button>
    </div>
    <dialog ref={dialog} className="admin-tool-dialog" aria-labelledby="admin-tool-dialog-title" onClick={event => {if(event.target === event.currentTarget) close();}}>
      <div className="admin-tool-dialog-head"><h2 id="admin-tool-dialog-title">Find an admin tool</h2><button type="button" aria-label="Close tool search" onClick={close}><X size={20} /></button></div>
      <label className="admin-tool-search-field"><Search size={18} aria-hidden="true" /><input ref={search} type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search notes, PDF, users, marks…" aria-label="Search admin tools" /></label>
      <p className="admin-search-count" role="status">{results.length} {results.length === 1 ? 'tool' : 'tools'}</p>
      <div className="admin-tool-results">{results.map(item => {const Icon=item.icon;return <Link key={item.id} to={item.to} onClick={close} className="admin-tool-result"><Icon size={20} aria-hidden="true" /><span><strong>{item.label}</strong><small>{item.description}</small></span></Link>;})}{!results.length && <p className="admin-search-empty">No matching tools. Try “notes”, “questions” or “users”.</p>}</div>
    </dialog>
  </>;
}
