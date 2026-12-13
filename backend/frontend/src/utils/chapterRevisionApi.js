import { getAuthenticatedHeaders } from './portalTest';
import { importFailure } from './navtaImport';

export async function revisionApi(path, options = {}) {
  const jsonBody = options.body && !(options.body instanceof FormData);
  const response = await fetch('/api/chapter-revision' + path, {
    ...options,
    headers: getAuthenticatedHeaders({ ...(jsonBody ? { 'Content-Type': 'application/json' } : {}), ...options.headers }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(importFailure(data, { status: response.status }), {
    jobId: data.jobId, key: data.key, progress: data.progress, output: data.output, kind: data.kind,
  });
  return data;
}
