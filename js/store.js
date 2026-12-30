// Local IndexedDB storage. Replace or wrap with diary/notes/sync services when the backend exists.
const db = new Promise((ok, no) => {
  const r = indexedDB.open('voiry', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('items', { keyPath: 'id' }); r.result.createObjectStore('kv'); };
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
async function run(name, mode, fn) {
  const d = await db;
  return new Promise((ok, no) => {
    const t = d.transaction(name, mode), q = fn(t.objectStore(name));
    t.oncomplete = () => ok(q.result); t.onerror = t.onabort = () => no(t.error);
  });
}
export const all = () => run('items', 'readonly', s => s.getAll());
export const get = id => run('items', 'readonly', s => s.get(id));
export const put = x => { Object.assign(x, { updatedAt: Date.now(), revision: (x.revision || 0) + 1, syncStatus: 'pending' }); return run('items', 'readwrite', s => s.put(x)); };
export const remove = id => run('items', 'readwrite', s => s.delete(id));
export const getKV = k => run('kv', 'readonly', s => s.get(k));
export const setKV = (k, v) => run('kv', 'readwrite', s => s.put(v, k));
