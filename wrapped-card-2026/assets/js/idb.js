// Tiny IndexedDB wrapper: the editor autosaves the project and media here, so
// closing the tab never loses work. Data stays in this browser only.

const DB = "wrapped-card-editor";
let dbp;

function db() {
  dbp ??= new Promise((ok, no) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore("kv");
      r.result.createObjectStore("media");
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
  return dbp;
}

async function tx(store, mode, fn) {
  const d = await db();
  return new Promise((ok, no) => {
    const t = d.transaction(store, mode);
    const req = fn(t.objectStore(store));
    t.oncomplete = () => ok(req?.result);
    t.onerror = () => no(t.error);
  });
}

export const kvGet = (k) => tx("kv", "readonly", (s) => s.get(k));
export const kvSet = (k, v) => tx("kv", "readwrite", (s) => s.put(v, k));
export const mediaGet = (id) => tx("media", "readonly", (s) => s.get(id));
export const mediaSet = (id, blob) => tx("media", "readwrite", (s) => s.put(blob, id));
export const mediaDel = (id) => tx("media", "readwrite", (s) => s.delete(id));
export const mediaClear = () => tx("media", "readwrite", (s) => s.clear());
export const mediaKeys = () => tx("media", "readonly", (s) => s.getAllKeys());
