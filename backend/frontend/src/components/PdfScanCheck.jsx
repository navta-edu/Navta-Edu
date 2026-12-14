import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { selectedInstitution } from '../utils/institutionAccess';

export function PreparedPdfStatus({ value }) {
  const message = typeof value === 'string' ? value : value?.message;
  if (!message) return null;
  return <div role="status" className="my-2 text-sm"><p>{message}</p>{value?.canRetry && <button type="button" className="mt-2 rounded-lg border border-sky-500 px-3 py-2 font-semibold" onClick={value.retry}>Retry loading prepared PDF</button>}</div>;
}

export default function PdfScanCheck({ file, target, check, subject = '', metadata = {}, disabled = false, preparedMessage = '' }) {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState('');
  const generation = useRef(0);
  const mounted = useRef(false);
  const ownerId = String(user?._id || user?.id || '');
  const institutionId = user?.role === 'admin' ? selectedInstitution() : String(user?.institution?._id || user?.institution || '');
  const metadataKey = JSON.stringify(metadata);
  useEffect(() => {
    mounted.current = true; generation.current += 1; setOpening(false);
    return () => { mounted.current = false; generation.current += 1; };
  }, [file, target, subject, ownerId, institutionId, location.pathname, location.search, location.hash, metadataKey]);
  async function openChecker() {
    if (opening || disabled) return;
    setOpening(true); setError('');
    const run = generation.current;
    try {
      const query = new URLSearchParams({ target });
      if (file && check?.required) {
        const { putPdfHandoff } = await import('../utils/pdfPreflightHandoff');
        const token = await putPdfHandoff({ file, target, purpose: 'check',
          ownerId, institutionId,
          metadata: { ...metadata, subject, returnTo: location.pathname + location.search + location.hash }, report: check?.report });
        query.set('sourceHandoff', token);
      }
      if (mounted.current && run === generation.current) navigate('/admin/pdf-check?' + query.toString());
    } catch (failure) { if (mounted.current && run === generation.current) setError(failure.message || 'Open PDF Check & Split and select the PDF again.'); }
    finally { if (mounted.current && run === generation.current) setOpening(false); }
  }
  const report = check?.report;
  return <section aria-label="PDF check" className="my-3 grid min-w-0 gap-2 rounded-xl border border-sky-200 bg-sky-50 p-3 text-sm text-slate-900 dark:border-sky-800 dark:bg-slate-900 dark:text-slate-100">
    <strong>PDF Check &amp; Split</strong>
    <p>Check the selected pages before scanning. This checks file structure, size and sample readability; it cannot guarantee AI accuracy.</p>
    <PreparedPdfStatus value={preparedMessage} />
    {check?.checking && <p role="status">{check.progress || 'Checking the PDF…'}</p>}
    {report && <>
      <p role="status"><strong>{report.summary || (check.approved ? 'PDF checked. You can proceed.' : 'Review the PDF check before proceeding.')}</strong></p>
      {report.pageCount > 0 && <p>{report.pageCount} PDF pages{report.selectedRange ? ' · selected ' + report.selectedRange.startPage + '–' + report.selectedRange.endPage : ''}.</p>}
      {report.warnings?.length > 0 && <ul className="list-inside list-disc">{report.warnings.map((warning, index) => <li key={index}>{typeof warning === 'string' ? warning : warning.message}</li>)}</ul>}
      {report.status === 'review' && <label className="flex items-start gap-2"><input type="checkbox" checked={Boolean(check.acknowledged)} disabled={disabled} onChange={event => check.acknowledge(event.target.checked)} /><span>I reviewed the sample-page warnings and want to proceed.</span></label>}
    </>}
    {(check?.error || error) && <p role="alert" className="text-rose-700 dark:text-rose-300">{check?.error || error}</p>}
    <div className="flex flex-wrap gap-2">
      <button type="button" disabled={disabled || opening} onClick={openChecker} className="rounded-lg border border-sky-500 px-3 py-2 font-semibold disabled:opacity-50">{opening ? 'Preparing PDF…' : report?.splitRequired || report?.splitRecommended ? 'Prepare / download PDF parts' : 'Open PDF checker'}</button>
      {check?.required && <button type="button" disabled={disabled || check.checking} onClick={check.recheck} className="rounded-lg border border-slate-400 px-3 py-2 disabled:opacity-50">Check PDF again</button>}
    </div>
  </section>;
}
