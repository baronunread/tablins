// Tiny IndexedDB key-value store for non-secret app state (history, VM registry, spend, settings).
// Secrets never go here: model keys live in keys.ts (encrypted), desktop URLs live in memory only.
const open = () =>
  new Promise<IDBDatabase>((res, rej) => {
    const r = indexedDB.open("tablins-state", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("kv");
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
let dbp: Promise<IDBDatabase> | null = null;
const db = () => (dbp ||= open());
export async function kvGet<T>(k: string): Promise<T | undefined> {
  try {
    const d = await db();
    return await new Promise((res, rej) => {
      const r = d.transaction("kv").objectStore("kv").get(k);
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  } catch {
    return undefined;
  }
}
export async function kvSet(k: string, v: unknown) {
  try {
    const d = await db();
    await new Promise<void>((res, rej) => {
      const t = d.transaction("kv", "readwrite");
      t.objectStore("kv").put(v, k);
      t.oncomplete = () => res();
      t.onerror = () => rej(t.error);
    });
  } catch {}
}
export async function kvDel(k: string) {
  try {
    const d = await db();
    await new Promise<void>((res) => {
      const t = d.transaction("kv", "readwrite");
      t.objectStore("kv").delete(k);
      t.oncomplete = () => res();
      t.onerror = () => res();
    });
  } catch {}
}
export async function kvClear() {
  try {
    const d = await db();
    await new Promise<void>((res) => {
      const t = d.transaction("kv", "readwrite");
      t.objectStore("kv").clear();
      t.oncomplete = () => res();
    });
  } catch {}
}
