// IndexedDB minimal en mémoire, avec pannes provoquées : assez pour tester
// offline-store sans dépendance NPM (open, transaction, get / put / delete /
// getAll / getAllKeys / clear).
//
//   const idb = createFakeIdb();
//   idb.failWrites = true;   // toute transaction d'écriture échoue
//   idb.dropConnection();    // la connexion ouverte ne répond plus (iOS)
//   idb.refuseOpen = true;   // open() échoue

function request(run) {
  const req = {};
  queueMicrotask(() => {
    try {
      req.result = run();
      req.onsuccess?.({ target: req });
    } catch (err) {
      req.error = err;
      req.onerror?.({ target: req });
    }
  });
  return req;
}

export function createFakeIdb() {
  const data = new Map();
  let generation = 0;
  const ctl = { data, failWrites: false, refuseOpen: false, opened: 0 };

  function objectStore(name) {
    const rows = data.get(name);
    const keys = () => [...rows.keys()].sort();
    return {
      get: (k) => request(() => structuredClone(rows.get(k))),
      getAll: () => request(() => keys().map((k) => structuredClone(rows.get(k)))),
      getAllKeys: () => request(keys),
      put: (v, k) => {
        const copy = structuredClone(v);
        return request(() => void rows.set(k, copy));
      },
      delete: (k) => request(() => void rows.delete(k)),
      clear: () => request(() => void rows.clear()),
    };
  }

  function connection() {
    const born = generation;
    return {
      objectStoreNames: { contains: (n) => data.has(n) },
      createObjectStore: (n) => data.set(n, new Map()),
      close() {},
      transaction(names, mode) {
        if (born !== generation) throw new Error('connexion IndexedDB perdue');
        if (mode === 'readwrite' && ctl.failWrites) throw new Error('écriture IndexedDB refusée');
        const t = { objectStore };
        setTimeout(() => t.oncomplete?.(), 0);
        return t;
      },
    };
  }

  ctl.dropConnection = () => {
    generation += 1;
  };
  ctl.indexedDB = {
    open() {
      const req = {};
      queueMicrotask(() => {
        if (ctl.refuseOpen) {
          req.error = new Error('ouverture refusée');
          req.onerror?.();
          return;
        }
        ctl.opened += 1;
        const db = connection();
        req.result = db;
        if (data.size === 0) req.onupgradeneeded?.({ target: req });
        req.onsuccess?.();
      });
      return req;
    },
  };
  return ctl;
}
