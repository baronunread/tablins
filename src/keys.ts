// S5: credentials at rest = AES-GCM ciphertext in IndexedDB; the CryptoKey is non-extractable, also in IndexedDB.
// One record per provider: { iv, ct, kind }. kind is "key" (an API key) or "chatgpt" (a JSON sign-in credential). A record from
// before kinds existed has no kind and is an API key.
export type CredKind = "key" | "chatgpt";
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
export async function saveCred(provider: string, kind: CredKind, secret: string) {
  const db = await open(); const k = await masterKey(db);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, k, new TextEncoder().encode(secret));
  await tx(db, "keys", "readwrite", (s) => s.put({ iv, ct, kind }, provider));
}
export async function loadCred(provider: string): Promise<{ kind: CredKind; secret: string } | null> {
  const db = await open(); const k = await masterKey(db);
  const rec = await tx<any>(db, "keys", "readonly", (s) => s.get(provider));
  if (!rec) return null;
  return { kind: rec.kind === "chatgpt" ? "chatgpt" : "key", secret: new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: rec.iv }, k, rec.ct)) };
}
export const saveKey = (provider: string, secret: string) => saveCred(provider, "key", secret);
export async function loadKey(provider: string): Promise<string | null> { const c = await loadCred(provider); return c?.kind === "key" ? c.secret : null; }
/** Which providers have a credential, and of what kind. Nothing is decrypted. */
export async function listCreds(): Promise<Record<string, CredKind>> {
  const db = await open();
  const keys = await tx<IDBValidKey[]>(db, "keys", "readonly", (s) => s.getAllKeys());
  const recs = await tx<any[]>(db, "keys", "readonly", (s) => s.getAll());
  return Object.fromEntries(keys.map((k, i) => [String(k), recs[i]?.kind === "chatgpt" ? "chatgpt" : "key"]));
}
/** Removes one provider's credential only; the master key stays for the others. */
export async function deleteCred(provider: string) {
  const db = await open();
  await tx(db, "keys", "readwrite", (s) => s.delete(provider));
}
export async function forgetKeys() {
  const db = await open();
  await tx(db, "keys", "readwrite", (s) => s.clear()); await tx(db, "crypto", "readwrite", (s) => s.clear());
}
export async function inspect() {
  const db = await open();
  const k = await tx<CryptoKey | undefined>(db, "crypto", "readonly", (s) => s.get("master"));
  const recs = await tx<any[]>(db, "keys", "readonly", (s) => s.getAll());
  let exportable = false;
  try { if (k) { await crypto.subtle.exportKey("raw", k); exportable = true; } } catch {}
  return { hasMaster: !!k, extractableFlag: k?.extractable, exportSucceeded: exportable, records: recs.length, ciphertextBytes: recs.reduce((a, r) => a + (r?.ct?.byteLength ?? 0), 0) };
}
