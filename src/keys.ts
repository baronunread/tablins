// S5: API key at rest = AES-GCM ciphertext in IndexedDB; the CryptoKey is non-extractable, also in IndexedDB.
const DB = "tablins-keys";
const open = () => new Promise<IDBDatabase>((res, rej) => {
  const r = indexedDB.open(DB, 1);
  r.onupgradeneeded = () => { r.result.createObjectStore("crypto"); r.result.createObjectStore("keys"); };
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
});
const tx = <T>(db: IDBDatabase, store: string, mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>) =>
  new Promise<T>((res, rej) => { const r = f(db.transaction(store, mode).objectStore(store)); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

async function masterKey(db: IDBDatabase): Promise<CryptoKey> {
  let k = await tx<CryptoKey | undefined>(db, "crypto", "readonly", (s) => s.get("master"));
  if (!k) {
    k = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    await tx(db, "crypto", "readwrite", (s) => s.put(k, "master"));
  }
  return k;
}
export async function saveKey(provider: string, secret: string) {
  const db = await open(); const k = await masterKey(db);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, k, new TextEncoder().encode(secret));
  await tx(db, "keys", "readwrite", (s) => s.put({ iv, ct }, provider));
}
export async function loadKey(provider: string): Promise<string | null> {
  const db = await open(); const k = await masterKey(db);
  const rec = await tx<any>(db, "keys", "readonly", (s) => s.get(provider));
  if (!rec) return null;
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: rec.iv }, k, rec.ct));
}
export async function forgetKeys() {
  const db = await open();
  await tx(db, "keys", "readwrite", (s) => s.clear()); await tx(db, "crypto", "readwrite", (s) => s.clear());
}
export async function inspect() {
  const db = await open();
  const k = await tx<CryptoKey | undefined>(db, "crypto", "readonly", (s) => s.get("master"));
  const rec = await tx<any>(db, "keys", "readonly", (s) => s.get("anthropic"));
  let exportable = false;
  try { if (k) { await crypto.subtle.exportKey("raw", k); exportable = true; } } catch {}
  return { hasMaster: !!k, extractableFlag: k?.extractable, exportSucceeded: exportable, ciphertextBytes: rec?.ct?.byteLength ?? 0 };
}
