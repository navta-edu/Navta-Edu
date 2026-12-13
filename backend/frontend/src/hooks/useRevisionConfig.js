import { useEffect, useState } from 'react';
import { revisionApi } from '../utils/chapterRevisionApi';

export default function useRevisionConfig() {
  const [config, setConfig] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError('');
    revisionApi('/config', { signal: controller.signal }).then(data => { if (!controller.signal.aborted) setConfig(data); })
      .catch(failure => { if (!controller.signal.aborted) setError(failure.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [version]);
  return { config, error, loading, reload: () => setVersion(value => value + 1) };
}
