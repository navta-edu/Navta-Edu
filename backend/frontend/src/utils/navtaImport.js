// Provider errors from older deployments may contain only a message. Keep the
// recovery action useful while newer jobs carry a structured retry contract.
export function importFailure(payload = {}, { terminal = false, status } = {}) {
  payload = payload && typeof payload === 'object' ? payload : { message: typeof payload === 'string' ? payload : '' };
  const detail = payload.error && typeof payload.error === 'object' ? payload.error : payload;
  const message = detail.message || payload.message || (typeof payload.error === 'string' ? payload.error : '') || 'Unable to analyse this file.';
  const quota = detail.quota && typeof detail.quota === 'object' ? detail.quota : {};
  const unavailable = detail.code === 'NAVTA_AI_QUOTA_UNAVAILABLE' || quota.limit === 0 || /\blimit\s*:\s*0(?:[,\s]|$)/i.test(message);
  const permanentQuota = unavailable || detail.code === 'NAVTA_AI_QUOTA' || /per[\s_-]*day|daily.{0,30}quota|quota.{0,30}daily/i.test(message);
  const rateLimited = !permanentQuota && (detail.code === 'NAVTA_AI_RATE_LIMIT' || /per[\s_-]*minute|requests?\s*\/\s*minute|\bRPM\b/i.test(message));
  const legacyRetry = /retry\s+in\s+([\d.]+)s\b/i.exec(message)?.[1];
  const suppliedDelay = Number(detail.retryAfter ?? legacyRetry);
  const retryAfter = permanentQuota ? undefined : Number.isFinite(suppliedDelay) ? Math.max(1, Math.min(300, Math.ceil(suppliedDelay))) : rateLimited ? 30 : undefined;
  const busy = !permanentQuota && !rateLimited && (detail.code === 'NAVTA_AI_BUSY' || /high demand|temporarily overloaded|model.{0,30}overloaded/i.test(message));
  const requestMetric = /requests?\b|_requests\b/i.test(message);
  const tokenMetric = /tokens?\b|_tokens\b/i.test(message);
  const resource = quota.resource === 'tokens' ? 'token' : quota.resource === 'requests' ? 'request' : quota.resource === 'unknown' ? ''
    : requestMetric && !tokenMetric ? 'request' : tokenMetric && !requestMetric ? 'token' : '';
  const reset = !unavailable && permanentQuota ? formatImportResetAt(detail.dailyResetAt) : '';
  const readable = unavailable ? 'This AI model has no available allowance for this account. An administrator needs to check the model and account limits before trying again.'
    : rateLimited ? 'The AI ' + (resource ? resource + ' ' : '') + 'limit was reached. Please wait ' + retryAfter + ' seconds before retrying.'
      : busy ? 'The AI service is busy. Please retry analysis shortly.'
        : permanentQuota ? 'The daily AI ' + (resource ? resource + ' ' : '') + 'limit has been reached. ' + (reset ? 'Next reported daily reset: ' + reset + '. Retry after that time, or ask an administrator to check the quota.' : 'An administrator needs to check the service quota before retrying.') : message;
  return Object.assign(new Error(readable), {
    terminal,
    status: status ?? detail.statusCode ?? detail.status,
    code: unavailable ? 'NAVTA_AI_QUOTA_UNAVAILABLE' : permanentQuota ? 'NAVTA_AI_QUOTA' : rateLimited ? 'NAVTA_AI_RATE_LIMIT' : busy ? 'NAVTA_AI_BUSY' : detail.code,
    retryable: !permanentQuota && (rateLimited || busy || detail.retryable === true),
    retryAfter,
    ...(Object.keys(quota).length ? { quota } : {}),
    ...(!unavailable && detail.dailyResetAt ? { dailyResetAt: detail.dailyResetAt } : {}),
  });
}

export function importRecoveryMessage(failure, hasFile = false) {
  const normalized = importFailure(failure);
  const quota = ['NAVTA_AI_QUOTA', 'NAVTA_AI_QUOTA_UNAVAILABLE'].includes(normalized.code);
  return normalized.message + ((normalized.retryable || quota) && hasFile ? ' Your selected file and hints have been kept.' : '');
}

export function formatImportResetAt(value, now = Date.now()) {
  if (!value) return '';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime()) || date.getTime() <= now) return '';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric',
    hour: 'numeric', minute: '2-digit', hour12: true,
  }).format(date) + ' IST';
}

export function firstMissingImportRange(documentInfo = {}) {
  if (!documentInfo || !Array.isArray(documentInfo.failedPages)) return null;
  const total = Number.isSafeInteger(documentInfo.totalPages) && documentInfo.totalPages > 0 ? documentInfo.totalPages : null;
  const pages = [...new Set(documentInfo.failedPages.filter(page => Number.isSafeInteger(page) && page > 0 && (total === null || page <= total)))].sort((a, b) => a - b);
  if (!pages.length) return null;
  let endPage = pages[0];
  for (let index = 1; index < pages.length && pages[index] === endPage + 1; index += 1) endPage = pages[index];
  return { startPage: pages[0], endPage };
}

export function partialImportNotice(documentInfo = {}) {
  if (!documentInfo) return '';
  if (!documentInfo.partial && !documentInfo.interruption && !documentInfo.verificationIncomplete) return '';
  const reason = documentInfo.interruption ? importFailure(documentInfo.interruption).message + ' ' : '';
  return reason + (documentInfo.verificationIncomplete
    ? 'Question checks did not finish. Extracted questions are kept for review; check every marked question against the source before importing.'
    : 'Analysis stopped early. Extracted questions are kept for review; this is a partial result.');
}
