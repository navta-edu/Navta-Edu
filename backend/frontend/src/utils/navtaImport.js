// Provider errors from older deployments may contain only a message. Keep the
// recovery action useful while newer jobs carry a structured retry contract.
export function importFailure(payload = {}, { terminal = false, status } = {}) {
  const detail = payload.error && typeof payload.error === 'object' ? payload.error : payload;
  const message = detail.message || payload.message || (typeof payload.error === 'string' ? payload.error : '') || 'Unable to analyse this file.';
  const permanentQuota = detail.code === 'NAVTA_AI_QUOTA' || /per[\s_-]*day|daily.{0,30}quota|quota.{0,30}daily/i.test(message);
  const rateLimited = !permanentQuota && (detail.code === 'NAVTA_AI_RATE_LIMIT' || /per[\s_-]*minute|requests?\s*\/\s*minute|\bRPM\b/i.test(message));
  const legacyRetry = /retry\s+in\s+([\d.]+)s\b/i.exec(message)?.[1];
  const suppliedDelay = Number(detail.retryAfter ?? legacyRetry);
  const retryAfter = Number.isFinite(suppliedDelay) ? Math.max(1, Math.min(300, Math.ceil(suppliedDelay))) : rateLimited ? 30 : undefined;
  const busy = !permanentQuota && !rateLimited && (detail.code === 'NAVTA_AI_BUSY' || /high demand|temporarily overloaded|model.{0,30}overloaded/i.test(message));
  const readable = rateLimited ? `The AI request limit was reached. Please wait ${retryAfter} seconds before retrying.`
    : busy ? 'The AI service is busy. Please retry analysis shortly.'
      : permanentQuota ? 'The AI service quota is exhausted. An administrator needs to check the service quota before retrying.' : message;
  return Object.assign(new Error(readable), {
    terminal,
    status: status ?? detail.statusCode,
    code: permanentQuota ? 'NAVTA_AI_QUOTA' : rateLimited ? 'NAVTA_AI_RATE_LIMIT' : busy ? 'NAVTA_AI_BUSY' : detail.code,
    retryable: !permanentQuota && (rateLimited || busy || detail.retryable === true),
    retryAfter,
  });
}

export function importRecoveryMessage(failure, hasFile = false) {
  const normalized = importFailure(failure);
  return normalized.message + (normalized.retryable && hasFile ? ' Your selected file and hints have been kept.' : '');
}
