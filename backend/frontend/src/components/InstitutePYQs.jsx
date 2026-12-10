import { useEffect, useState } from 'react';
import api from '../utils/api';
import { useAuth } from '../context/AuthContext';
import { hasFeature } from '../utils/memberFeatures';
import { can } from '../utils/institutionAccess';
import PYQSourceFields from './PYQSourceFields';

const emptySource = { paperKind: 'unclassified', examAuthority: '', classLevel: '', paperScope: 'subject' };

export default function InstitutePYQs() {
  const { user } = useAuth();
  const write = can(user, 'content.manage') || ['teacher', 'external_teacher'].includes(user.role) && hasFeature(user, 'pyq-upload');
  const [data, setData] = useState(null);
  const [subjects, setSubjects] = useState([]);
  const [classes, setClasses] = useState([]);
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [show, setShow] = useState(false);
  const [source, setSource] = useState(emptySource);
  const [examName, setExamName] = useState('');
  const fullPaper = /\b(jee|neet)\b/i.test(source.examAuthority || examName) && source.paperScope === 'full';

  useEffect(() => {
    let active = true;
    api.get('/institutions/authoring/pyqs', { params: { page } })
      .then(response => { if (active) setData(response.data); })
      .catch(failure => { if (active) setError(failure.response?.data?.message || 'Papers could not be loaded.'); });
    return () => { active = false; };
  }, [page, revision]);

  useEffect(() => {
    if (!write) return;
    api.get('/content/subjects').then(response => setSubjects(response.data.data || [])).catch(() => setError('Subjects could not be loaded.'));
    api.get('/institutions/directory-options').then(response => setClasses(response.data.classes)).catch(() => {});
  }, [write]);

  async function upload(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    const form = event.currentTarget;
    try {
      await api.post('/institutions/authoring/pyqs', new FormData(form));
      form.reset();
      setSource(emptySource);
      setExamName('');
      setShow(false);
      setPage(1);
      setRevision(value => value + 1);
      setNotice('PDF uploaded to this institute.');
    } catch (failure) {
      setError(failure.response?.data?.message || 'The PDF could not be uploaded.');
    } finally { setBusy(false); }
  }

  async function download(paper) {
    setBusy(true);
    try {
      if (!paper.privateFile?.size) {
        setError('This legacy paper has no private attachment. Ask faculty to upload its PDF.');
        return;
      }
      const response = await api.get('/institutions/authoring/pyqs/' + paper._id + '/file', { responseType: 'blob' });
      const url = URL.createObjectURL(response.data);
      const link = document.createElement('a');
      link.href = url;
      link.download = paper.privateFile.name || 'paper.pdf';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (failure) {
      setError(failure.response?.data?.message || 'The paper could not be downloaded.');
    } finally { setBusy(false); }
  }

  return <section className="inst-stack">
    <h2>Institute PYQs</h2>
    <p>Papers shared within your institute. Students see papers for their class and section; NEET and JEE combine Classes 11 and 12.</p>
    {write && <button onClick={() => setShow(!show)}>Upload institute PDF</button>}
    {error && <p role="alert" className="inst-error">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {show && <form className="inst-card inst-grid" onSubmit={upload}>
      <label>Paper title<input name="title" maxLength={180} required /></label>
      <label>Exam name<input name="examName" maxLength={100} value={examName} onChange={event => setExamName(event.target.value)} required /></label>
      <PYQSourceFields value={{ ...source, examName }} classOptions={classes} requiredClass onChange={(key, value) => setSource(current => ({ ...current, [key]: value }))} />
      <label>Subject<select name="subjectId" disabled={fullPaper} required={!fullPaper}>
        <option value="">{fullPaper ? 'All subjects' : 'Choose subject'}</option>
        {subjects.map(subject => <option key={subject._id} value={subject._id}>{subject.name}</option>)}
      </select></label>
      <label>Year<input name="year" type="number" min={1950} max={new Date().getFullYear() + 1} defaultValue={new Date().getFullYear()} required /></label>
      <label>Section (blank = all)<input name="section" maxLength={30} /></label>
      <label>PDF (up to 10 MB)<input type="file" name="file" accept="application/pdf,.pdf" required /></label>
      <button disabled={busy}>{busy ? 'Uploading…' : 'Upload PDF'}</button>
    </form>}
    {!data && !error && <p role="status">Loading papers…</p>}
    {data && !data.papers.length && <p>No institute papers available yet.</p>}
    {data?.papers.map(paper => <article className="inst-card inst-stack" key={paper._id}>
      <h3>{paper.title}</h3>
      <p>{paper.paperScope === 'full' ? 'Full paper · All subjects' : paper.subject?.name} · {paper.examName} · {paper.year} · {paper.classLevel} {paper.section}</p>
      {!paper.privateFile?.size && /^https:\/\//i.test(paper.pdfUrl || '')
        ? <a className="inst-link" href={paper.pdfUrl} target="_blank" rel="noopener noreferrer">Open existing paper PDF</a>
        : <button className="inst-secondary" disabled={busy} onClick={() => download(paper)}>Download PDF</button>}
    </article>)}
    {data?.pages > 1 && <nav className="inst-actions" aria-label="Institute paper pages">
      <button disabled={page <= 1} onClick={() => setPage(value => value - 1)}>Previous</button>
      <span>{page}/{data.pages}</span>
      <button disabled={page >= data.pages} onClick={() => setPage(value => value + 1)}>Next</button>
    </nav>}
  </section>;
}
