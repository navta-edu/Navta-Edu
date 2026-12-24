export function schoolPaperClass(value) {
  const compact = String(value || '').trim().toLowerCase().replace(/\s+/g, '');
  if (/^(?:class)?(?:11(?:th)?|xi)$/.test(compact)) return 'Class 11';
  if (/^(?:class)?(?:12(?:th)?|xii)$/.test(compact)) return 'Class 12';
  return '';
}

export function paperMatchesSchoolClass(paper, selectedClass) {
  const selected = schoolPaperClass(selectedClass);
  const saved = paper.classLevel || paper.class || paper.className || paper.chapter?.classLevel || paper.grade;
  return Boolean(selected) && schoolPaperClass(saved) === selected;
}

export function paperMatchesSubject(paper, selectedId, subjects) {
  if (!selectedId) return true;
  const subject = subjects.find(item => String(item._id || item.id) === String(selectedId));
  const ids = new Set([selectedId, subject?._id, subject?.id, ...(subject?.subjectIds || [])].filter(Boolean).map(String));
  return ids.has(String(paper.subject?._id || paper.subject?.id || paper.subject || ''));
}

export function paperYears(configured, papers) {
  return [...new Set([...configured, ...papers.map(paper => String(paper.year || ''))])]
    .filter(year => /^\d{4}$/.test(year)).sort((a, b) => Number(a) - Number(b));
}

export function pyqLoadError(error) {
  if (error?.response?.status === 401) return 'Your session has expired. Sign in again to load papers.';
  if (error?.response?.status === 403) return 'Your account cannot access these papers. Contact your administrator.';
  if (error?.code === 'ECONNABORTED' || error?.code === 'ETIMEDOUT') return 'Loading papers took too long. Please try again.';
  if (error?.code === 'ERR_NETWORK') return 'Could not reach the server. Check your connection and try again.';
  if (error?.response?.status >= 500) return 'The server could not load the papers. Please try again.';
  return 'Papers could not be loaded. Please try again.';
}

// A departed exam/class must never be overwritten by a slower earlier request.
export function startPYQLoad(load, { onData, onError, onFinish }) {
  let active = true;
  const completion = Promise.resolve().then(load).then(response => {
    if (!Array.isArray(response?.data)) throw new Error('Invalid paper response');
    if (active) onData(response.data);
  }).catch(error => {
    if (active) onError(error);
  }).finally(() => {
    if (active) onFinish();
  });
  return { completion, cancel() { active = false; } };
}
