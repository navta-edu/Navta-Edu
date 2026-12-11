import { getAuthenticatedHeaders } from './portalTest';

export async function pyqRequest(path, options = {}) {
  const response = await fetch('/api/' + path, { ...options, headers: getAuthenticatedHeaders(
    options.body && !(options.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}) });
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || 'The paper could not be saved.');
  return data;
}

export function uploadPaperPdf(file, metadata, paperId = '', version) {
  const form = new FormData();
  for (const [name, value] of Object.entries(metadata)) if (typeof value === 'string' || typeof value === 'number') form.append(name, String(value));
  form.append('file', file);
  if (paperId) form.append('version', String(version));
  return pyqRequest(paperId ? 'admin/pyqs/' + paperId + '/file' : 'admin/pyqs/upload', { method: 'POST', body: form });
}
