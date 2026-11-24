// Local-first library storage: IndexedDB in the browser. Tracks are saved as file copies plus their analysis, so a reload does not need re-import or re-analysis.
import type { TrackMeta } from './engine';
export interface SavedItem { id: string; meta: TrackMeta; blob: Blob; name: string; type: string; playlist: string }
const DB = 'gate31', V = 1;
function open(): Promise<IDBDatabase> {
    return new Promise((res, rej) => {
        if (typeof indexedDB === 'undefined') { rej(new Error('no indexedDB')); return; }
        const r = indexedDB.open(DB, V);
        r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('items', { keyPath: 'id' }); d.createObjectStore('kv'); };
        r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
}
async function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest | void): Promise<T | undefined> {
    const db = await open();
    return new Promise((res, rej) => {
        const t = db.transaction(store, mode); const rq = fn(t.objectStore(store));
        t.oncomplete = () => { db.close(); res(rq ? (rq.result as T) : undefined); }; t.onerror = () => { db.close(); rej(t.error); }; t.onabort = () => { db.close(); rej(t.error || new Error('aborted')); };
    });
}
export const saveItems = (arr: SavedItem[]) => tx('items', 'readwrite', (s) => { arr.forEach((a) => s.put(a)); });
export const loadItems = async () => ((await tx<SavedItem[]>('items', 'readonly', (s) => s.getAll())) || []);
export const saveCrates = (c: string[]) => tx('kv', 'readwrite', (s) => { s.put(c, 'crates'); });
export const loadCrates = async () => (await tx<string[]>('kv', 'readonly', (s) => s.get('crates'))) || [];
export const clearAll = async () => { await tx('items', 'readwrite', (s) => { s.clear(); }); await tx('kv', 'readwrite', (s) => { s.clear(); }); };
export async function persistInfo() {
    try { const p = (await navigator.storage?.persisted?.()) ?? false; const ok = p || (await navigator.storage?.persist?.()) || false; const e = await navigator.storage?.estimate?.(); return { persistent: !!ok, used: e?.usage || 0, quota: e?.quota || 0 }; } catch { return { persistent: false, used: 0, quota: 0 }; }
}
