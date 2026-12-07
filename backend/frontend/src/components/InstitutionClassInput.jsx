import {useEffect,useState} from 'react';
import api from '../utils/api';
export default function InstitutionClassInput({name='classLevel',defaultValue='',allowAll=false}){
  const [value,setValue]=useState(defaultValue),[classes,setClasses]=useState(["Class 6","Class 7","Class 8","Class 9","Class 10","Class 11","Class 12"]);
  useEffect(()=>{let active=true;api.get('/institutions/directory-options').then(r=>{if(active)setClasses(r.data.classes);}).catch(()=>{});return()=>{active=false;};},[]);
  return <label>Class{allowAll?' (blank = all)':''}<select name={name} value={value} onChange={e=>setValue(e.target.value)} required={!allowAll}><option value="">{allowAll?'All classes':'Choose class'}</option>{[...new Set([...classes,defaultValue].filter(Boolean))].map(c=><option key={c}>{c}</option>)}</select></label>;
}
