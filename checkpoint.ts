import { empty, type State, type Checkpoint } from "./sync.ts";
// One serial writer per Vault. Commit the cursor and its index in one transaction.
export async function checkpoint(namespace: string) {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open("diwan2:" + namespace, 1);
    req.onupgradeneeded = () => req.result.createObjectStore("sync");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  function done(tx: IDBTransaction) {
    return new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? Error("Checkpoint failed"));
    });
  }
  const state: State = empty();
  const tx = db.transaction("sync");
  const it = tx.objectStore("sync").openCursor();
  it.onsuccess = () => {
    const c = it.result;
    if (!c) return;
    if (c.key === "index") Object.assign(state, c.value);
    else if (c.key === "intent") Object.assign(state, c.value);
    else if (c.key !== "stamps") state.local.set(String(c.key), c.value);
    c.continue();
  };
  await done(tx);
  const stamps = await new Promise<Map<string, import("./policy.ts").Stamp>>(
    (resolve, reject) => {
      const req = db.transaction("sync").objectStore("sync").get("stamps");
      req.onsuccess = () => resolve(req.result ?? new Map());
      req.onerror = () => reject(req.error);
    },
  );
  async function persist() {
    const tx = db.transaction("sync", "readwrite");
    tx.objectStore("sync").put(stamps, "stamps");
    await done(tx);
  }
  let cursor = state.cursor;
  const save: Checkpoint = async (s, file) => {
    const tx = db.transaction("sync", "readwrite", { durability: "strict" });
    const store = tx.objectStore("sync");
    if (cursor !== s.cursor)
      store.put({ cursor: s.cursor, heads: s.heads }, "index");
    if (file) {
      store.put({ pending: s.pending, applying: s.applying }, "intent");
      if (s.local.has(file)) store.put(s.local.get(file), file);
      else store.delete(file);
    }
    await done(tx);
    cursor = s.cursor;
  };
  return { state, save, stamps, persist, close: () => db.close() };
}
