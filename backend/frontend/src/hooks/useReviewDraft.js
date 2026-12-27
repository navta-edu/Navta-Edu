import { useEffect, useRef, useState } from 'react';
import { accessReview, createReviewWriter, reviewKey, sameReview } from '../utils/reviewStorage';
export { default as ReviewDraftBar } from '../components/ReviewDraftBar';

const empty = { ready: false, pending: null, savedAt: null, saving: false, error: '' };

export default function useReviewDraft({ ownerId, institutionId, scope, value, active, onRestore }) {
  const key = reviewKey(ownerId, institutionId, scope);
  const [state, setState] = useState(empty);
  const current = useRef(null);
  const visible = state.key === key ? state : empty;

  useEffect(() => {
    const session = { key, previous: null };
    current.current = session;
    const update = patch => {
      if (current.current === session) setState(prev => ({ ...prev, ...patch, key }));
    };
    session.update = update;
    update(empty);
    if (key) {
      accessReview(key).then(record => {
        if (session !== current.current) return;
        session.write = createReviewWriter(key, record?.revision || null, update);
        update({ ready: true, pending: record });
      }).catch(() => update({ ready: true, error: 'Local drafts are unavailable. Check browser storage permissions.' }));
    }
    return () => { current.current = null; };
  }, [key]);

  useEffect(() => {
    const session = current.current;
    if (!session?.write || !visible.ready || visible.pending || !active || !value) return;
    if (sameReview(session.previous, value)) return;
    session.previous = value;
    session.write(value);
  }, [active, value, visible.ready, visible.pending, key]);

  useEffect(() => {
    if (!visible.saving && !visible.error) return;
    const warn = event => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [visible.saving, visible.error]);

  async function restore() {
    const session = current.current;
    if (!session || !visible.pending || session.restoring) return false;
    session.restoring = true;
    session.update({ saving: true, error: '' });
    try {
      if (await onRestore(visible.pending.value) === false) return false;
      session.previous = visible.pending.value;
      session.update({ pending: null, savedAt: visible.pending.savedAt });
      return true;
    } catch (error) {
      session.update({ error: error.message || 'Could not reopen this draft.' });
      return false;
    } finally {
      session.restoring = false;
      session.update({ saving: false });
    }
  }

  function discard() {
    const session = current.current;
    if (!session?.write || session.key !== key || session.restoring) return;
    session.previous = null;
    session.update({ pending: null, savedAt: null, error: '' });
    session.write(null);
  }
  return { ...visible, restore, discard };
}
