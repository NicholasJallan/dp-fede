// DP Assistant — Migration IndexedDB : ancien store « archives » → « dives »
// (une seule fois, en arrière-plan). Opérations brutes sur la connexion reçue,
// pour ne pas dépendre d'offline-store.js.

export function migrateArchivesToDives(db) {
  try {
    const markTx = db.transaction('meta', 'readonly');
    const checkReq = markTx.objectStore('meta').get('archivesMigrated');
    checkReq.onsuccess = () => {
      if (checkReq.result) return; // déjà fait
      try {
        const readTx = db.transaction('archives', 'readonly');
        const keysReq = readTx.objectStore('archives').getAllKeys();
        keysReq.onsuccess = () => {
          const keys = keysReq.result || [];
          if (keys.length === 0) {
            try {
              const markTx2 = db.transaction('meta', 'readwrite');
              markTx2.objectStore('meta').put(true, 'archivesMigrated');
            } catch (err) {
              console.warn('[offline-store] migration archives → dives :', err.message);
            }
            return;
          }
          try {
            const readTx2 = db.transaction('archives', 'readonly');
            const allReq = readTx2.objectStore('archives').getAll();
            allReq.onsuccess = () => {
              const items = allReq.result || [];
              try {
                const writeTx = db.transaction(['dives', 'archives', 'meta'], 'readwrite');
                items.forEach((item, i) => {
                  writeTx.objectStore('dives').put(item, keys[i]);
                });
                writeTx.objectStore('archives').clear();
                writeTx.objectStore('meta').put(true, 'archivesMigrated');
              } catch (err) {
                console.warn('[offline-store] migration archives → dives :', err.message);
              }
            };
          } catch (err) {
            console.warn('[offline-store] migration archives → dives :', err.message);
          }
        };
      } catch (err) {
        console.warn('[offline-store] migration archives → dives :', err.message);
      }
    };
  } catch (err) {
    console.warn('[offline-store] migration archives → dives :', err.message);
  }
}
