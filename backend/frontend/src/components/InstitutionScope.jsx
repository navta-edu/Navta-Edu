import { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import api from '../utils/api';
import { selectedInstitution, selectInstitution } from '../utils/institutionAccess';
export default function InstitutionScope() {
  const { user } = useAuth();
  const [institutions,setInstitutions]=useState([]);
  useEffect(()=>{if(user?.role==='admin') api.get('/institutions/registry').then(r=>setInstitutions(r.data.institutions)).catch(()=>{});},[user?.id]);
  if(user?.role!=='admin'||!user.isMainAdmin&&!user.assignedInstitutions?.length)return null;
  return <label className="text-xs font-medium">Institution scope <select aria-label="Institution scope" className="ml-2 max-w-52 rounded-lg border bg-transparent p-2" value={selectedInstitution()} onChange={event=>{const requestedId=event.currentTarget.value;event.currentTarget.value=selectedInstitution();selectInstitution(requestedId);}}><option value="">{user.isMainAdmin?'All institutions / NAVTA library':'Choose assigned institution'}</option>{institutions.filter(i=>i.status==='active').map(i=><option value={i._id} key={i._id}>{i.name} ({i.code})</option>)}</select></label>;
}
