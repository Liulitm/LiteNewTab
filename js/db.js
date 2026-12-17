// IndexedDB：存壁纸图片和自定义图标（体积大）

const DB_NAME = 'lite-newtab';
const DB_VERSION = 1;

let dbPromise = null;

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('wallpapers')) db.createObjectStore('wallpapers', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('icons')) db.createObjectStore('icons');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function run(storeName, mode, fn) {
  return openDB().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const result = fn(tx.objectStore(storeName), tx);
        tx.oncomplete = () => resolve(result && 'result' in result ? result.result : result);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      })
  );
}

export function idbGet(storeName, key) {
  return run(storeName, 'readonly', (s) => s.get(key));
}

export function idbGetAll(storeName) {
  return run(storeName, 'readonly', (s) => s.getAll());
}

export function idbEntries(storeName) {
  return openDB().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readonly');
        const store = tx.objectStore(storeName);
        const keysReq = store.getAllKeys();
        const valsReq = store.getAll();
        tx.oncomplete = () => {
          const keys = keysReq.result || [];
          const vals = valsReq.result || [];
          resolve(keys.map((key, i) => ({ key, value: vals[i] })));
        };
        tx.onerror = () => reject(tx.error);
      })
  );
}

export function idbPut(storeName, value, key) {
  return run(storeName, 'readwrite', (s) => (key === undefined ? s.put(value) : s.put(value, key)));
}

export function idbDelete(storeName, key) {
  return run(storeName, 'readwrite', (s) => s.delete(key));
}

export function idbClear(storeName) {
  return run(storeName, 'readwrite', (s) => s.clear());
}
