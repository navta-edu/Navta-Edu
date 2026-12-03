import {useState} from 'react';
import {useAuth} from '../context/AuthContext';
import {hasFeature} from '../utils/memberFeatures';
import NotesPage from './NotesPage';
import FacultyResources from '../components/FacultyResources';
import '../institution.css';
export default function LearningNotes(){
  const {user}=useAuth(),[tab,setTab]=useState(hasFeature(user,'navta-notes')?'navta':'faculty');
  if(!user.institution)return <NotesPage/>;
  return <div className="institution-ui inst-stack"><nav className="inst-tabs" aria-label="Study note libraries">{hasFeature(user,'navta-notes')&&<button aria-pressed={tab==='navta'} onClick={()=>setTab('navta')}>NAVTA Notes & Books</button>}{(hasFeature(user,'institute-notes')||hasFeature(user,'notes-upload'))&&<button aria-pressed={tab==='faculty'} onClick={()=>setTab('faculty')}>My Institute · Faculty Notes</button>}</nav>{tab==='navta'&&hasFeature(user,'navta-notes')?<NotesPage/>:<FacultyResources/>}</div>;
}
