import { useState } from 'react';
import { getAuthenticatedHeaders } from '../utils/portalTest';

export default function PYQDownload({ paper }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const className = 'inline-flex w-full items-center justify-center rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold dark:border-slate-600';
  async function download() {
    setBusy(true); setError('');
    try {
      const response = await fetch('/api/content/pyqs/' + paper._id + '/file', { headers: getAuthenticatedHeaders() });
      if (!response.ok) throw new Error((await response.json()).message || 'The PDF could not be downloaded.');
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url; link.download = paper.privateFile?.name || 'question-paper.pdf'; link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (failure) { setError(failure.message); } finally { setBusy(false); }
  }
  if (!paper.privateFile?.size && paper.pdfUrl) return <a href={paper.pdfUrl} target="_blank" rel="noopener noreferrer" className={className}>Download Questionnaire</a>;
  if (!paper.privateFile?.size) return null;
  return <div><button type="button" className={className} disabled={busy} onClick={download}>{busy ? 'Downloading…' : 'Download Questionnaire'}</button>{error && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}</div>;
}
