import { useCallback, useEffect, useState } from 'react';

export const isPdfSource = file => Boolean(file && (/\.pdf$/i.test(file.name || '') || file.type === 'application/pdf'));

export default function usePdfScanCheck(file, { target, subject = '', startPage = '', endPage = '' } = {}) {
  const [state, setState] = useState(null);
  const [nonce, setNonce] = useState(0);
  const [acknowledged, setAcknowledged] = useState(false);
  const pdf = isPdfSource(file);
  const current = state?.nonce === nonce && state?.file === file && state?.target === target && state?.subject === subject &&
    state?.startPage === startPage && state?.endPage === endPage;
  useEffect(() => {
    const controller = new AbortController();
    setAcknowledged(false);
    if (!pdf) { setState(null); return () => controller.abort(); }
    const identity = { file, target, subject, startPage, endPage, nonce };
    setState({ ...identity, checking: true, message: 'Checking PDF structure and sample pages…' });
    import('../utils/pdfPreflight').then(async module => {
      const report = await module.analyzePdf(file, { target, subject, startPage, endPage,
        signal: controller.signal, onProgress: progress => {
          if (!controller.signal.aborted) setState(value => ({ ...value,
            message: typeof progress === 'string' ? progress : progress?.message || 'Checking PDF pages…' }));
        } });
      if (!controller.signal.aborted) setState({ ...identity, checking: false, report, validate: module.canProceed });
    }).catch(error => {
      if (!controller.signal.aborted) setState({ ...identity, checking: false,
        error: error?.message || 'The PDF could not be checked. Choose the original PDF and try again.' });
    });
    return () => controller.abort();
  }, [file, pdf, target, subject, startPage, endPage, nonce]);
  const approved = !pdf || Boolean(current && state?.report && state.validate?.(state.report, file,
    { target, subject, startPage, endPage, acknowledgeReview: acknowledged }));
  const recheck = useCallback(() => setNonce(value => value + 1), []);
  return { required: pdf, approved, checking: pdf && (!current || state?.checking),
    report: current ? state?.report : null, error: current ? state?.error : '',
    progress: current ? state?.message : '', acknowledged: current && acknowledged,
    acknowledge: setAcknowledged, recheck,
    message: approved ? '' : 'Check this PDF and review the result before proceeding. Use the PDF checker to prepare smaller parts if needed.' };
}
