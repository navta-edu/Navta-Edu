import { useCallback, useEffect, useState } from 'react';

// Disable resubmission during provider retry advice, using elapsed wall time so
// a backgrounded mobile tab does not extend the wait when its timer is paused.
export default function useImportCooldown() {
  const [until, setUntil] = useState(0);
  const [now, setNow] = useState(Date.now);
  const beginCooldown = useCallback(seconds => {
    const started = Date.now();
    const delay = Math.max(0, Math.min(300, Math.ceil(Number(seconds) || 0)));
    setNow(started);
    setUntil(delay ? started + delay * 1000 : 0);
  }, []);
  useEffect(() => {
    if (!until) return;
    const update = () => {
      const current = Date.now();
      setNow(current);
      if (current >= until) setUntil(0);
    };
    const timer = setInterval(update, 1000);
    document.addEventListener('visibilitychange', update);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, [until]);
  return { retrySeconds: Math.max(0, Math.ceil((until - now) / 1000)), beginCooldown };
}
