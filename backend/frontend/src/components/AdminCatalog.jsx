import PYQSourceFields from './PYQSourceFields';
import { useEffect, useRef, useState } from 'react';
import { adminAPI } from '../utils/api';
import AdminPagination from './AdminPagination';
import Button from './Button';
import Card from './Card';
import PYQPdfImport from './PYQPdfImport';
import PYQQuestions from './PYQQuestions';
import PYQDownload from './PYQDownload';
import { uploadPaperPdf } from '../utils/pyqFiles';
import { pyqLoadError } from '../utils/pyqBrowsing';
import { COMBINED_SENIOR_CLASS } from '../utils/preparationScope';
import usePreparedPdf from '../hooks/usePreparedPdf';
import { PreparedPdfStatus } from './PdfScanCheck';
import { normalizeSchoolSubject } from '../utils/schoolSyllabus';

const fieldClass = 'w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100';
const labelClass = 'grid gap-1 text-sm font-semibold text-slate-700 dark:text-slate-300';
const emptyPaper = {paperKind:'unclassified',examAuthority:'',classLevel:'',paperScope:'subject', subjectId: '', chapterId: '', title: '', examName: '', year: '', pdfUrl: '' };
const emptyReward = { title: '', description: '', costCoins: '', type: 'badge', badgeImage: 'star' };

export default function AdminCatalog({ kind, subjects = [] }) {
  const isPaper = kind === 'pyq';
  const singular = isPaper ? 'paper' : 'reward';
  const emptyForm = isPaper ? emptyPaper : emptyReward;
  const listItems = isPaper ? adminAPI.getPYQs : adminAPI.getRewards;
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState('');
  const [chapters, setChapters] = useState([]);
  const [chaptersLoading, setChaptersLoading] = useState(false);
  const [chapterError, setChapterError] = useState('');
  const [status, setStatus] = useState('all');
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [records, setRecords] = useState([]);
  const [paging, setPaging] = useState(null);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [scanMode, setScanMode] = useState(false);
  const [questionMode, setQuestionMode] = useState(false);
  const editorRef = useRef(null);
  const [fileMode, setFileMode] = useState(true);
  const [pdfFile, setPdfFile] = useState(null);
  const [savedFile, setSavedFile] = useState(null);
  const [preparedFile, setPreparedFile] = useState(null);
  const [preparedRange, setPreparedRange] = useState(null);
  const [preparedSubject, setPreparedSubject] = useState('');
  const preparedMessage = usePreparedPdf('pyq', (file, metadata) => {
    if (busy) throw new Error('Finish the current paper operation before loading another PDF.');
    setEditingId(''); setSavedFile(null); setPdfFile(null); setPreparedFile(file); setScanMode(true); setQuestionMode(false);
    setPreparedRange(metadata.range || null);
    setPreparedSubject(typeof metadata.subject === 'string' ? normalizeSchoolSubject(metadata.subject) : '');
    setForm({ ...emptyPaper, ...Object.fromEntries(Object.keys(emptyPaper).filter(key => typeof metadata[key] === 'string').map(key => [key, metadata[key]])),
      title: String(metadata.title || file.name.replace(/\.pdf$/i, '')).slice(0, 180) });
    setMessage('Prepared PDF loaded for a new paper. Existing paper attachments stay unchanged.');
  }, { enabled: isPaper });
  const subjectId = isPaper ? form.subjectId : '';
  useEffect(() => {
    if (!isPaper || !preparedFile || !preparedSubject || form.subjectId) return;
    const subject = subjects.find(item => normalizeSchoolSubject(item.name) === preparedSubject);
    if (subject) setForm(value => value.subjectId ? value : { ...value, subjectId: String(subject._id || subject.id) });
  }, [isPaper, preparedFile, preparedSubject, form.subjectId, subjects]);
  const isFullPaper = isPaper && form.paperScope === 'full';

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setListError('');
    setPaging(null);
    listItems({ status, page, limit: 20 }, controller.signal)
      .then((response) => {
        if (controller.signal.aborted) return;
        if (!Array.isArray(response?.data)) throw new Error('Invalid catalogue response');
        setRecords(response.data);
        setPaging(response.pagination);
      })
      .catch((failure) => {
        if (controller.signal.aborted) return;
        setListError(isPaper ? pyqLoadError(failure) : 'Unable to load the catalogue.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [isPaper, listItems, page, revision, status]);

  useEffect(() => {
    if (!subjectId) return;

    const controller = new AbortController();
    setChapters([]);
    setChapterError('');
    setChaptersLoading(true);
    adminAPI.getChapters({ subject: subjectId }, controller.signal)
      .then((response) => {
        if (!controller.signal.aborted) setChapters(response.data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setChapterError('Unable to load chapters for this subject.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setChaptersLoading(false);
      });
    return () => controller.abort();
  }, [subjectId]);

  const updateField = (name, value) => {
    setForm((current) => {
      if (name === 'subjectId' || name === 'classLevel') return { ...current, [name]: value, chapterId: '' };
      if (name === 'paperScope') return { ...current, paperScope: value, chapterId: '', ...(value === 'full' ? { subjectId: '' } : {}) };
      return { ...current, [name]: value };
    });
  };

  const resetForm = () => {
    setQuestionMode(false);
    setForm(emptyForm);
    setEditingId('');
    setError('');
    setPdfFile(null);
    setSavedFile(null);
    setPreparedFile(null);
    setPreparedRange(null);
    setPreparedSubject('');
  };

  const edit = (item, questions = false) => {
    setEditingId(item._id);
    setPreparedFile(null); setPreparedRange(null); setPreparedSubject('');
    setQuestionMode(questions);
    requestAnimationFrame(() => editorRef.current?.scrollIntoView({ block: 'start' }));
    setMessage('');
    setError('');
    if (isPaper) {
      setSavedFile(item.privateFile || null);
      setPdfFile(null);
      setFileMode(Boolean(item.privateFile?.size));
      setScanMode(questions);
      setForm({
        subjectId: item.subject?._id || '',
        chapterId: item.chapter?._id || '',
        title: item.title,
        paperKind:item.paperKind||'unclassified',examAuthority:item.examAuthority||'',classLevel:item.classLevel||'',paperScope:item.paperScope||'subject',
        examName: item.examName,
        year: String(item.year),
        pdfUrl: item.pdfUrl || ''
      });
    } else {
      setForm({
        title: item.title,
        description: item.description,
        costCoins: String(item.costCoins),
        type: item.type || 'badge',
        badgeImage: item.badgeImage || 'award'
      });
    }
  };

  const refresh = () => {
    setRevision((current) => current + 1);
  };

  const save = async (event) => {
    event.preventDefault();
    if (scanMode) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      if (isPaper && !editingId && fileMode) {
        if (!pdfFile || !/\.pdf$/i.test(pdfFile.name) || pdfFile.size > 10 * 1024 * 1024) throw new Error('Choose one PDF up to 10 MB.');
        await uploadPaperPdf(pdfFile, form);
        setStatus('all'); setPage(1);
      } else if (editingId) {
        const update = isPaper ? adminAPI.updatePYQ : adminAPI.updateReward;
        await update(editingId, form);
      } else {
        const create = isPaper ? adminAPI.createPYQ : adminAPI.createReward;
        await create(form);
        setStatus('all');
        setPage(1);
      }
      resetForm();
      setMessage(editingId ? 'Changes saved.' : isPaper ? 'Paper added.' : 'Reward added.');
      refresh();
    } catch (failure) {
      setError(failure.response?.data?.message || failure.message || 'Unable to save the item.');
    } finally {
      setBusy(false);
    }
  };

  const archive = async (item) => {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const setArchived = isPaper ? adminAPI.setPYQArchived : adminAPI.setRewardArchived;
      await setArchived(item._id, !item.archivedAt);
      setMessage(item.archivedAt ? 'Item restored.' : 'Item archived.');
      refresh();
    } catch (failure) {
      setError(failure.response?.data?.message || 'Unable to change the archive status.');
    } finally {
      setBusy(false);
    }
  };

  const currentSubject = subjects.find((subject) => (subject._id || subject.id) === subjectId);
  const chapterOptions = subjectId ? chapters.filter(chapter => !form.classLevel || form.classLevel === COMBINED_SENIOR_CLASS || chapter.classLevel === form.classLevel) : [];
  const badgeIcons = ['star', 'crown', 'award'];

  return (
    <div className="grid gap-6 xl:grid-cols-2">
      <Card title={editingId ? (isPaper ? 'Edit PYQ' : 'Edit reward') : (isPaper ? 'Upload PYQ Paper' : 'Create reward')}>
        {isPaper && <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="PYQ upload method">
          <button type="button" disabled={busy} aria-pressed={fileMode && !scanMode} className="rounded-lg border px-3 py-2 text-sm font-semibold disabled:opacity-50" onClick={() => { setScanMode(false); setFileMode(true); }}>PDF file</button>
          <button type="button" disabled={busy} aria-pressed={!scanMode && !fileMode} className="rounded-lg border px-3 py-2 text-sm font-semibold disabled:opacity-50" onClick={() => { setScanMode(false); setFileMode(false); }}>PDF link</button>
          <button type="button" disabled={busy} aria-pressed={scanMode} className="rounded-lg border px-3 py-2 text-sm font-semibold disabled:opacity-50" onClick={() => { setScanMode(true); setFileMode(false); }}>Scan PDF questions</button>
        </div>}
        <form ref={editorRef} onSubmit={save} className="grid scroll-mt-24 gap-4" data-unsaved={!!form.title || !!pdfFile || busy}>
          {isPaper && scanMode && editingId ? <p className="text-sm font-semibold">{form.title} · {form.year}</p> : <>
          <label className={labelClass}>
            Title
            <input required className={fieldClass} value={form.title} onChange={(event) => updateField('title', event.target.value)} />
          </label>
          {isPaper ? (
            <>
              <PYQSourceFields value={form} onChange={updateField} requiredClass />
              <label className={labelClass}>
                Subject
                <select required={!isFullPaper} disabled={isFullPaper} className={fieldClass} value={subjectId} onChange={(event) => updateField('subjectId', event.target.value)}>
                  <option value="">{isFullPaper ? 'All subjects' : 'Select subject'}</option>
                  {subjectId && !currentSubject && <option value={subjectId}>Current subject</option>}
                  {subjects.map((subject) => (
                    <option key={subject._id || subject.id} value={subject._id || subject.id}>{subject.name}</option>
                  ))}
                </select>
              </label>
              <label className={labelClass}>
                Chapter
                <select disabled={!subjectId || chaptersLoading} className={fieldClass} value={form.chapterId} onChange={(event) => updateField('chapterId', event.target.value)}>
                  <option value="">{subjectId && chaptersLoading ? 'Loading chapters…' : 'None'}</option>
                  {form.chapterId && !chapterOptions.some((chapter) => chapter._id === form.chapterId) && (
                    <option value={form.chapterId}>Current chapter</option>
                  )}
                  {chapterOptions.map((chapter) => (
                    <option key={chapter._id} value={chapter._id}>
                      {chapter.title}{chapter.classLevel ? ` (${chapter.classLevel}, ${chapter.examination})` : ''}
                    </option>
                  ))}
                </select>
              </label>
              {subjectId && chapterError && <p role="alert" className="text-sm text-red-600">{chapterError}</p>}
              <div className="grid gap-3 sm:grid-cols-2">
                <label className={labelClass}>
                  Exam year
                  <input required type="number" min="1" max="9999" className={fieldClass} value={form.year} onChange={(event) => updateField('year', event.target.value)} />
                </label>
                <label className={labelClass}>
                  Exam name
                  <input required className={fieldClass} value={form.examName} onChange={(event) => updateField('examName', event.target.value)} />
                </label>
              </div>
              {!scanMode && fileMode && !editingId && <label className={labelClass}>PDF file from your device<input required type="file" accept=".pdf,application/pdf" className={fieldClass} onChange={event => setPdfFile(event.target.files[0] || null)} /><span className="text-xs font-normal">Up to 10 MB. The whole PDF is kept for student download.</span></label>}
              {!scanMode && editingId && savedFile?.size && <p className="text-sm">Saved PDF: {savedFile.name}. Use Scan PDF questions to extract and review its questions.</p>}
              {!scanMode && !fileMode && <label className={labelClass}>
                PDF URL
                <input required={!editingId} type="url" className={fieldClass} value={form.pdfUrl} onChange={(event) => updateField('pdfUrl', event.target.value)} />
              </label>}
            </>
          ) : (
            <>
              <label className={labelClass}>
                Description
                <textarea required rows={3} className={fieldClass} value={form.description} onChange={(event) => updateField('description', event.target.value)} />
              </label>
              <label className={labelClass}>
                Coin cost
                <input required type="number" min="0" step="any" className={fieldClass} value={form.costCoins} onChange={(event) => updateField('costCoins', event.target.value)} />
              </label>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className={labelClass}>
                  Type
                  <select className={fieldClass} value={form.type} onChange={(event) => updateField('type', event.target.value)}>
                    <option value="badge">Badge</option>
                    <option value="coupon">Coupon</option>
                    <option value="resource">Resource</option>
                  </select>
                </label>
                <label className={labelClass}>
                  Icon
                  <select className={fieldClass} value={form.badgeImage} onChange={(event) => updateField('badgeImage', event.target.value)}>
                    {!badgeIcons.includes(form.badgeImage) && <option value={form.badgeImage}>Current icon</option>}
                    {badgeIcons.map((icon) => <option key={icon} value={icon}>{icon}</option>)}
                  </select>
                </label>
              </div>
            </>
          )}
          </>}
          <div className="flex flex-wrap gap-2">
            {!scanMode && <Button type="submit" disabled={busy || (isPaper && !isFullPaper && (!subjectId || chaptersLoading))}>
              {editingId ? 'Save changes' : isPaper ? fileMode ? 'Upload paper' : 'Add paper' : 'Create reward'}
            </Button>}
            {editingId && !busy && <Button variant="secondary" onClick={() => { resetForm(); setScanMode(false); }}>Cancel edit</Button>}
          </div>
          {isPaper && scanMode && <PYQPdfImport key={(editingId || 'new-paper') + (questionMode ? '-questions' : '-scan')} metadata={form} subjectName={currentSubject?.name || ''}
            preparedFile={preparedFile} preparedRange={preparedRange}
            startEditing={questionMode} onRetained={refresh} onClose={() => {
              resetForm(); setScanMode(false); setMessage('Draft kept on this browser. Choose Edit or resume questions on the paper to continue.'); setStatus('all'); setPage(1); refresh();
            }}
            chapterName={chapters.find(chapter => chapter._id === form.chapterId)?.title || ''} hasSavedFile={Boolean(savedFile?.size)}
            paperId={editingId} onBusy={setBusy} onSaved={(count, bankCount = 0, result = {}) => {
              resetForm(); setScanMode(false);
              setMessage(`${count} questions saved to the paper.${bankCount ? ` ${bankCount} also added to Question Bank.` : ''}${result.duplicates ? ` ${result.duplicates} paper duplicates skipped.` : ''}${result.bankDuplicates ? ` ${result.bankDuplicates} existing bank questions reused.` : ''}`);
              setStatus('all'); setPage(1); refresh();
            }} />}
        </form>
      </Card>
      <Card title={isPaper ? 'PYQ catalogue' : 'Reward catalogue'}>
        <label className={labelClass}>
          Status
          <select className={fieldClass} value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}>
            <option value="all">All</option>
            <option value="active">Active</option>
            <option value="archived">Archived</option>
          </select>
        </label>
        {message && <p role="status" className="mt-3 text-sm text-emerald-600 dark:text-emerald-400">{message}</p>}
        <PreparedPdfStatus value={preparedMessage} />
        {error && <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-400">{error}</p>}
        {loading ? (
          <p role="status" className="mt-4 text-sm text-slate-500">Loading…</p>
        ) : listError ? (
          <div className="mt-4 grid justify-items-start gap-2">
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">{listError}</p>
            <Button variant="secondary" onClick={() => setRevision((current) => current + 1)}>Retry</Button>
          </div>
        ) : records.length === 0 ? (
          <p className="mt-4 text-sm text-slate-500">No items with this status.</p>
        ) : (
          <ul className="mt-2 divide-y divide-slate-200 dark:divide-slate-800">
            {records.map((item) => (
              <li key={item._id} className="py-3">
                <p className="break-words font-semibold text-slate-800 dark:text-slate-100">{item.title}</p>
                <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                  {isPaper
                    ? [item.examName, item.year, item.paperScope === 'full' ? 'Full paper · All subjects' : item.subject?.name, item.classLevel, item.chapter?.title].filter(Boolean).join(' · ')
                    : `${item.costCoins} coins · ${item.type || 'badge'}`}
                  {' · '}{item.archivedAt ? 'Archived' : 'Active'}
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button variant="secondary" disabled={busy} onClick={() => edit(item)}>Edit {singular}</Button>
                  {isPaper && !item.archivedAt && <Button variant="secondary" disabled={busy} onClick={() => edit(item, true)}>Edit or resume questions</Button>}
                  <Button variant="outline" disabled={busy} onClick={() => archive(item)}>
                    {item.archivedAt ? 'Restore' : 'Archive'}
                  </Button>
                  {isPaper && <PYQQuestions paper={item} admin />}
                  {isPaper && <PYQDownload paper={item} />}
                </div>
              </li>
            ))}
          </ul>
        )}
        <AdminPagination pagination={paging} loading={loading || busy} onPageChange={setPage} />
      </Card>
    </div>
  );
}
