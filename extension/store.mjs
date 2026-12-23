// The settings on disk: one record in IndexedDB, which needs no permission. Nothing else is stored.

function open() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('tab-dedupe', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('kv');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function run(mode, action) {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('kv', mode);
      const request = action(tx.objectStore('kv'));
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

/** The stored settings, or undefined on a fresh install. */
export function load() {
  return run('readonly', store => store.get('settings'));
}

export function save(settings) {
  return run('readwrite', store => store.put(settings, 'settings'));
}
