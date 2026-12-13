import { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import ChapterRevision from '../components/ChapterRevision';
import { RevisionChapterPicker } from './ChapterRevisionManager';
import useRevisionConfig from '../hooks/useRevisionConfig';
import { canReadRevision, revisionKey } from '../utils/chapterRevision';
import { isEntrancePreparation } from '../utils/preparationScope';

export default function ChapterRevisionLibrary() {
  const { user } = useAuth();
  const savedExam = /neet/i.test(user?.preparationTrack || user?.examGoal || '') ? 'NEET' : /jee/i.test(user?.preparationTrack || user?.examGoal || '') ? 'JEE' : 'Boards';
  const [boardClass, setBoardClass] = useState(user?.classLevel || '');
  const [identity, setIdentity] = useState({ subject: '', classLevel: isEntrancePreparation(savedExam) ? '' : user?.classLevel || '', exam: savedExam, chapter: '' });
  const { config, error, loading, reload } = useRevisionConfig();
  function selectChapter(next) {
    if (next.exam === 'Boards' && next.classLevel) setBoardClass(next.classLevel);
    setIdentity(next);
  }
  return <main className="revision-page">
    <header><h1>Flashcards &amp; Flowcharts</h1><p className="revision-muted">Choose a chapter, practise its flashcards, and follow each flowchart step by step.</p></header>
    {!canReadRevision(user) ? <p className="revision-empty">Chapter revision is not enabled for this account.</p> : <>
      <section className="chapter-revision"><h2>Choose a chapter</h2>
        {loading && <p role="status">Loading chapters…</p>}
        {error && <div role="alert" className="revision-error"><p>{error}</p><button type="button" className="revision-button" onClick={reload}>Try loading chapters again</button></div>}
        {config && <RevisionChapterPicker config={config} value={identity} onChange={selectChapter} combinedEntrance boardClass={boardClass} />}
      </section>
      {!identity.chapter && <p className="revision-empty">Select a subject, preparation and chapter to start revising.</p>}
      <ChapterRevision key={revisionKey(identity)} {...identity} showEmpty />
    </>}
  </main>;
}
