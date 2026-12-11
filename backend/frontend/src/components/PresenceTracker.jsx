import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import api from '../utils/api';
import { getAuthenticatedHeaders } from '../utils/portalTest';
import { presenceActivity } from '../utils/presenceActivity';

export default function PresenceTracker() {
  const { user, portalTest } = useAuth();
  const location = useLocation();
  const activityKey = presenceActivity(location.pathname, location.hash);
  const activity = useRef(activityKey), send = useRef(null);
  useEffect(() => { activity.current = activityKey; send.current?.(); }, [activityKey]);
  useEffect(() => {
    if (!user?.id || portalTest || user.mustChangePassword) return;
    const tabId = crypto.randomUUID(), headers = getAuthenticatedHeaders({ 'Content-Type': 'application/json' });
    let lastInteractionAt = Date.now(), lastSent = 0, disposed = false, inFlight = false, queued = false, sequence = 0;
    const beat = async () => {
      if (disposed) return;
      if (inFlight) { queued = true; return; }
      queued = false;
      lastSent = Date.now(); inFlight = true;
      const nextSequence = ++sequence;
      try { await api.post('/presence/heartbeat', { tabId, sequence: nextSequence, activityKey: activity.current, visible: !document.hidden, lastInteractionAt }, { timeout: 10000 }); }
      catch { /* An optional status update must not interrupt learning or admin work. */ }
      finally { inFlight = false; if (queued && !disposed) { queued = false; void beat(); } }
    };
    const interacted = () => {
      lastInteractionAt = Date.now();
      if (!document.hidden && Date.now() - lastSent > 10000) void beat();
    };
    const visibility = () => { void beat(); };
    const leave = () => {
      queued = false;
      void fetch('/api/presence/leave', { method: 'POST', keepalive: true, headers, body: JSON.stringify({ tabId, sequence: ++sequence }) }).catch(() => {});
    };
    const pageShown = () => { void beat(); };
    const events = ['pointerdown', 'keydown', 'touchstart'];
    for (const name of events) window.addEventListener(name, interacted, { passive: true });
    window.addEventListener('scroll', interacted, { passive: true, capture: true });
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', leave);
    window.addEventListener('pageshow', pageShown);
    send.current = () => { void beat(); };
    void beat();
    const interval = setInterval(() => { if (!document.hidden) void beat(); }, 30000);
    return () => {
      disposed = true; send.current = null; clearInterval(interval);
      for (const name of events) window.removeEventListener(name, interacted);
      window.removeEventListener('scroll', interacted, true);
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', leave);
      window.removeEventListener('pageshow', pageShown);
      leave();
    };
  }, [user?.id, user?.mustChangePassword, portalTest]);
  return null;
}
