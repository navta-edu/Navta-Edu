import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { selectedInstitution } from '../utils/institutionAccess';

const deliveries = new Map();
export default function usePreparedPdf(target, onPrepared, { enabled = true } = {}) {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const callback = useRef(onPrepared);
  useEffect(() => { callback.current = onPrepared; }, [onPrepared]);
  const token = new URLSearchParams(location.search).get('pdfHandoff') || '';
  const ownerId = String(user?._id || user?.id || '');
  const institutionId = user?.role === 'admin' ? selectedInstitution() : String(user?.institution?._id || user?.institution || '');
  const [message, setMessage] = useState('');
  const [canRetry, setCanRetry] = useState(false);
  const [nonce, setNonce] = useState(0);
  const retry = useCallback(() => setNonce(value => value + 1), []);
  useEffect(() => {
    if (!enabled || !token || !ownerId) return;
    let cancelled = false;
    setCanRetry(false);
    const key = JSON.stringify([token, target, ownerId, institutionId]);
    if (!deliveries.has(key)) {
      if (deliveries.size >= 3) deliveries.delete(deliveries.keys().next().value);
      deliveries.set(key, import('../utils/pdfPreflightHandoff').then(module =>
        module.consumePdfHandoff({ token, target, ownerId, institutionId, retainUntilAcknowledged: true })));
    }
    deliveries.get(key).then(async value => {
      if (cancelled) return;
      if (!value?.file) throw new Error('This prepared PDF is no longer available. Open PDF Check & Split and choose it again.');
      await callback.current?.(value.file, value.metadata || {}, value.report);
      if (cancelled) return;
      const module = await import('../utils/pdfPreflightHandoff');
      await module.acknowledgePdfHandoff({ token, target, ownerId, institutionId });
      deliveries.delete(key);
      if (cancelled) return;
      setMessage('Prepared PDF loaded. Review the selected destination and chapter, then start the scan when ready.');
      const search = new URLSearchParams(location.search);
      search.delete('pdfHandoff');
      navigate({ pathname: location.pathname, search: search.size ? '?' + search.toString() : '', hash: location.hash }, { replace: true });
    }).catch(error => { if (!cancelled) { deliveries.delete(key); setCanRetry(true); setMessage(error.message || 'The prepared PDF could not be loaded.'); } });
    return () => { cancelled = true; };
  }, [enabled, token, target, ownerId, institutionId, nonce, location.pathname, location.search, location.hash, navigate]);
  return { message, canRetry, retry };
}
