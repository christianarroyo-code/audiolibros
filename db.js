// Almacenamiento local (IndexedDB): libros, avance y audio descargado.
const open = new Promise((ok, no) => {
  const r = indexedDB.open('audiolibros', 1);
  r.onupgradeneeded = () => ['books', 'state', 'blobs'].forEach(s => r.result.createObjectStore(s));
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});
const run = async (store, mode, fn) => {
  const t = (await open).transaction(store, mode), q = fn(t.objectStore(store));
  return new Promise((ok, no) => {
    t.oncomplete = () => ok(q?.result);
    t.onerror = t.onabort = () => no(t.error || new Error('No se pudo guardar'));
  });
};
export const get = (s, k) => run(s, 'readonly', o => o.get(k));
export const all = s => run(s, 'readonly', o => o.getAll());
export const keys = s => run(s, 'readonly', o => o.getAllKeys());
export const put = (s, k, v) => run(s, 'readwrite', o => o.put(v, k));
export const del = (s, k) => run(s, 'readwrite', o => o.delete(k));
export const delPrefix = (s, p) => run(s, 'readwrite', o => o.delete(IDBKeyRange.bound(p, p + '\uffff')));
