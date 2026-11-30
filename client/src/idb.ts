/** Minimal promise wrapper over IndexedDB: a key-value store and an append-only queue. No dependencies. */
const DB_NAME = 'vispr-flow';
const DB_VERSION = 1;
const KV = 'kv';
const QUEUE = 'queue';

let dbp: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  dbp ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(KV)) db.createObjectStore(KV);
      if (!db.objectStoreNames.contains(QUEUE)) db.createObjectStore(QUEUE, { autoIncrement: true });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

function run<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const req = fn(db.transaction(store, mode).objectStore(store));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      }),
  );
}

export const kv = {
  get: <T>(key: string) => run<T | undefined>(KV, 'readonly', (s) => s.get(key) as IDBRequest<T | undefined>).catch(() => undefined),
  set: (key: string, value: unknown) =>
    run(KV, 'readwrite', (s) => s.put(value, key))
      .then(() => undefined)
      .catch(() => undefined),
};

export type Queued<T = unknown> = { key: IDBValidKey; value: T };

export const queue = {
  push: (value: unknown) => run(QUEUE, 'readwrite', (s) => s.add(value)).then(() => undefined),
  all: async <T>(): Promise<Queued<T>[]> => {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const out: Queued<T>[] = [];
      const req = db.transaction(QUEUE, 'readonly').objectStore(QUEUE).openCursor();
      req.onsuccess = () => {
        const c = req.result;
        if (!c) return resolve(out);
        out.push({ key: c.key, value: c.value as T });
        c.continue();
      };
      req.onerror = () => reject(req.error);
    });
  },
  remove: (key: IDBValidKey) => run(QUEUE, 'readwrite', (s) => s.delete(key)).then(() => undefined),
};
