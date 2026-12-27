// IndexedDB preserves the original File objects without encoding PDFs into strings.
const storeName = 'drafts';
export function reviewKey(ownerId, institutionId, scope) {
  return ownerId && scope ? JSON.stringify([String(ownerId), String(institutionId || ''), scope]) : '';
}

function openStore() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('navta-question-reviews', 1);
    request.onupgradeneeded = () => request.result.createObjectStore(storeName);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Close older NAVTA tabs to use local drafts.'));
  });
}

// Compare and write in one transaction. A stale tab must not resurrect a
// discarded review, or clear a newer edit made in another window.
export async function accessReview(key, revision, value) {
  if (!key) throw new Error('A signed-in account is required for drafts.');
  const db = await openStore();
  const reading = revision === undefined;
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, reading ? 'readonly' : 'readwrite');
      const store = tx.objectStore(storeName);
      const request = store.get(key);
      let result;
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(tx.error || new Error('Draft storage unavailable.'));
      request.onsuccess = () => {
        result = request.result || null;
        if (reading) return;
        if ((result?.revision || null) !== revision) {
          reject(new Error('Another tab changed this draft. Reload before continuing.'));
          return;
        }
        try {
          if (value == null) {
            result = null;
            store.delete(key);
          } else {
            result = { savedAt: Date.now(), revision: crypto.randomUUID(), value };
            store.put(result, key);
          }
        } catch (error) {
          reject(error);
        }
      };
    });
  } finally {
    db.close();
  }
}

export function sameReview(a, b) {
  if (a === b) return true;
  if (!a || !b || Object.keys(a).length !== Object.keys(b).length) return false;
  return Object.keys(a).every(k => Object.hasOwn(b, k) && a[k] === b[k]);
}

// Keep at most one pending snapshot during large writes. Deletion supersedes
// pending edits. The queue continues after the page component unmounts.
export function createReviewWriter(key, initialRevision, notify, access = accessReview) {
  let revision = initialRevision;
  let running = false;
  let queued;
  async function run() {
    running = true;
    while (queued !== undefined) {
      const next = queued;
      queued = undefined;
      try {
        const saved = await access(key, revision, next);
        revision = saved?.revision || null;
        if (queued === undefined) notify({ savedAt: saved?.savedAt || null, saving: false, error: '' });
      } catch (error) {
        if (queued === undefined) notify({
          saving: false,
          error: error.message?.startsWith('Another tab') ? error.message : next === null
            ? 'Could not remove the local draft. Check this browser’s site storage.'
            : 'Draft not saved. Check storage space and browser permissions. Keep this tab open.'
        });
      }
    }
    running = false;
  }
  return next => {
    queued = next;
    if (!running) {
      notify({ saving: true, error: '' });
      void run();
    }
  };
}
