import { useCallback, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import ChapterRevision from '../components/ChapterRevision';
import useRevisionConfig from '../hooks/useRevisionConfig';
import { canEditRevision, revisionChapterOptions, revisionExams, revisionKey } from '../utils/chapterRevision';
import { isEntrancePreparation } from '../utils/preparationScope';
import { selectedInstitution } from '../utils/institutionAccess';
import usePreparedPdf from '../hooks/usePreparedPdf';
import { PreparedPdfStatus } from '../components/PdfScanCheck';

export function RevisionChapterPicker({ config, value, onChange, combinedEntrance = false, boardClass = '' }) {
  const subjects = Object.keys(config?.chapters || {});
  const classes = Object.keys(config?.chapters?.[value.subject] || {});
  const combined = combinedEntrance && isEntrancePreparation(value.exam);
  const exams = revisionExams(value.subject, combined ? '' : value.classLevel, config?.exams || []);
  const chapters = revisionChapterOptions(config, value, combinedEntrance);
  function change(field, next) {
    let updated = { ...value, [field]: next, chapter: '' };
    if (field === 'subject') {
      if (!(config?.chapters?.[next]?.[updated.classLevel])) updated.classLevel = '';
      if (!revisionExams(next, combined ? '' : updated.classLevel, config?.exams || []).includes(updated.exam)) updated.exam = 'Boards';
    }
    if (field === 'classLevel' && !revisionExams(updated.subject, next, config?.exams || []).includes(updated.exam)) updated.exam = 'Boards';
    if (field === 'exam' && combinedEntrance) updated.classLevel = isEntrancePreparation(next) ? '' : boardClass || '';
    onChange(updated);
  }
  return <div className="revision-picker">
    <label>Subject<select className="revision-input" value={value.subject} onChange={event => change('subject', event.target.value)}><option value="">Choose subject</option>{subjects.map(subject => <option key={subject}>{subject}</option>)}</select></label>
    <label>Preparation<select className="revision-input" value={value.exam} disabled={!value.subject} onChange={event => change('exam', event.target.value)}><option value="">Choose preparation</option>{exams.map(exam => <option key={exam}>{exam}</option>)}</select></label>
    {combined ? <div className="revision-combined"><strong>Class 11 + Class 12</strong><p>Both classes are included for {value.exam}. Choose a chapter below.</p></div> :
      <label>Class<select className="revision-input" disabled={!classes.length} value={value.classLevel} onChange={event => change('classLevel', event.target.value)}><option value="">Choose class</option>{classes.map(classLevel => <option key={classLevel}>{classLevel}</option>)}</select></label>}
    <label>Chapter<select className="revision-input" disabled={!chapters.length} value={value.chapter ? JSON.stringify([value.classLevel, value.chapter]) : ''} onChange={event => {
      if (!event.target.value) return onChange({ ...value, chapter: '' });
      const [classLevel, chapter] = JSON.parse(event.target.value);
      onChange({ ...value, classLevel, chapter });
    }}><option value="">Choose chapter</option>{chapters.map(option => <option key={JSON.stringify([option.classLevel, option.chapter])} value={JSON.stringify([option.classLevel, option.chapter])}>{option.chapter}{combined ? ' · ' + option.classLevel : ''}</option>)}</select></label>
  </div>;
}

export default function ChapterRevisionManager() {
  const { user } = useAuth();
  const { config, error, loading, reload } = useRevisionConfig();
  const [identity, setIdentity] = useState({ subject: '', classLevel: '', exam: 'Boards', chapter: '' });
  const [dirty, setDirty] = useState(false);
  const [prepared, setPrepared] = useState(null);
  const preparedMessage = usePreparedPdf('revision', (file, metadata) => {
    if (dirty) throw new Error('Save or discard the current revision edits before loading another PDF.');
    setPrepared({ file, range: metadata.range || { startPage: '', endPage: '' } });
    setIdentity(value => ({ ...value, ...Object.fromEntries(['subject', 'classLevel', 'exam', 'chapter'].filter(key => typeof metadata[key] === 'string').map(key => [key, metadata[key]])) }));
  });
  const dirtyChanged = useCallback(value => setDirty(value), []);
  const scope = typeof sessionStorage === 'undefined' ? '' : selectedInstitution();
  function selectChapter(next) {
    if (revisionKey(next) === revisionKey(identity)) return;
    if (dirty && identity.chapter && !window.confirm('Leave this chapter and discard unsaved changes? Save your draft first to keep them.')) return;
    if (identity.chapter) setPrepared(null);
    setDirty(false); setIdentity(next);
  }
  return <main className="revision-page">
    <header><h1>Flashcards &amp; Flowcharts</h1><p className="revision-muted">Choose a chapter, then upload a PDF or create flashcards and flowcharts manually. Review your work, save a draft, or publish it to students.</p><p className="revision-muted">Manual creation works without AI credits.</p></header>
    {!canEditRevision(user) ? <p className="revision-error">You need learning-content permission to manage chapter revision.</p> : <>
      <section className="chapter-revision"><h2>1. Choose a chapter</h2>
        {loading && <p role="status">Loading chapters…</p>}
        {error && <div role="alert" className="revision-error"><p>{error}</p><button type="button" className="revision-button" onClick={reload}>Try loading chapters again</button></div>}
        {config && <RevisionChapterPicker config={config} value={identity} onChange={selectChapter} />}
      </section>
      <PreparedPdfStatus value={preparedMessage} />
      <ChapterRevision key={revisionKey(identity, scope)} {...identity} editable onDirtyChange={dirtyChanged} preparedFile={prepared?.file} preparedRange={prepared?.range} />
    </>}
  </main>;
}
