// Library backup and restore as one JSON file: tracks (name, analysis, beatgrid, crates), the crate list, and settings
// (every gate31.* / g31-* localStorage key: layout, MIDI mappings, headphone cue, theme, ...).
// Audio files are optional (they make the file large). Without audio, a restore updates tracks already on the device
// and reports the others as "audio missing". Hot cues the DJ set are part of each track's meta (meta.hotcues), so they are included.
import { loadItems, loadCrates, saveItems, saveCrates, type SavedItem } from './store';

export const BACKUP_FORMAT = 'gate31-backup', BACKUP_VERSION = 1;
const isSetting = (k: string) => k.startsWith('gate31.') || k.startsWith('g31-');

const b64 = (u: Uint8Array) => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, Array.from(u.subarray(i, i + 0x8000))); return btoa(s); };
const unb64 = (s: string) => { const bin = atob(s), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };
const TA: Record<string, new (b: ArrayBuffer) => ArrayBufferView> = { Float32Array, Float64Array, Int16Array, Int32Array, Uint8Array, Uint16Array, Uint32Array };
/** typed arrays survive JSON as {__ta, b64} */
export const replacer = (_k: string, v: unknown) => (ArrayBuffer.isView(v) && !(v instanceof DataView) ? { __ta: v.constructor.name, b64: b64(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) } : v);
export const reviver = (_k: string, v: unknown) => {
    const o = v as { __ta?: string; b64?: string } | null;
    if (o && typeof o === 'object' && typeof o.__ta === 'string' && typeof o.b64 === 'string' && TA[o.__ta]) { const u = unb64(o.b64); return new TA[o.__ta](u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer); }
    return v;
};
const blobToB64 = (b: Blob) => new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] || ''); r.onerror = () => rej(r.error); r.readAsDataURL(b); });

export interface BackupSummary { tracks: number; crates: number; settings: number; audio: boolean; bytes: number }
export async function buildBackup(includeAudio: boolean): Promise<{ blob: Blob; summary: BackupSummary }> {
    const items = await loadItems(), crates = await loadCrates(); const settings: Record<string, string> = {};
    try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i)!; if (isSetting(k)) settings[k] = localStorage.getItem(k) || ''; } } catch { /* blocked */ }
    const tracks = [];
    for (const it of items) tracks.push({ id: it.id, name: it.name, type: it.type, playlist: it.playlist, meta: it.meta, ...(includeAudio ? { audio: await blobToB64(it.blob) } : {}) });
    const doc = { format: BACKUP_FORMAT, version: BACKUP_VERSION, created: new Date().toISOString(), includesAudio: includeAudio, crates, settings, tracks };
    const blob = new Blob([JSON.stringify(doc, replacer)], { type: 'application/json' });
    return { blob, summary: { tracks: tracks.length, crates: crates.length, settings: Object.keys(settings).length, audio: includeAudio, bytes: blob.size } };
}
export function downloadBlob(blob: Blob, name: string) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }

export interface RestoreResult { ok: boolean; error?: string; added: number; updated: number; audioMissing: number; crates: number; settings: number }
/** Merge a backup into this device. Existing tracks are kept; crates are unioned; settings in the file replace the current ones. */
export async function restoreBackup(text: string): Promise<RestoreResult> {
    const bad = (error: string): RestoreResult => ({ ok: false, error, added: 0, updated: 0, audioMissing: 0, crates: 0, settings: 0 });
    let doc: { format?: string; version?: number; crates?: unknown; settings?: unknown; tracks?: unknown };
    try { doc = JSON.parse(text, reviver); } catch { return bad('That file is not valid JSON.'); }
    if (!doc || doc.format !== BACKUP_FORMAT) return bad('That is not a Gate 31 backup file.');
    if (typeof doc.version !== 'number' || doc.version > BACKUP_VERSION) return bad('This backup was made by a newer version of Gate 31. Update the app first.');
    if (!Array.isArray(doc.tracks)) return bad('The backup has no track list.');
    const have = new Map((await loadItems()).map((s) => [s.id, s] as [string, SavedItem])); const put: SavedItem[] = []; let added = 0, updated = 0, audioMissing = 0;
    for (const t of doc.tracks as { id?: string; name?: string; type?: string; playlist?: string; meta?: SavedItem['meta']; audio?: string }[]) {
        if (!t || typeof t.id !== 'string' || !t.meta || typeof t.meta.bpm !== 'number' || !(t.meta.hi instanceof Float32Array)) continue; // skip malformed rows
        const cur = have.get(t.id);
        if (cur) { put.push({ ...cur, meta: t.meta, playlist: typeof t.playlist === 'string' ? t.playlist : cur.playlist }); updated++; }
        else if (typeof t.audio === 'string' && t.audio) { const u = unb64(t.audio); put.push({ id: t.id, meta: t.meta, blob: new Blob([u], { type: t.type || 'audio/mpeg' }), name: t.name || t.meta.name, type: t.type || 'audio/mpeg', playlist: t.playlist || 'Imported' }); added++; }
        else audioMissing++;
    }
    if (put.length) await saveItems(put);
    const old = await loadCrates(); const inCrates = Array.isArray(doc.crates) ? (doc.crates as unknown[]).filter((c): c is string => typeof c === 'string') : [];
    const union = Array.from(new Set(['Library', ...old, ...inCrates, ...put.map((p) => p.playlist)])); await saveCrates(union);
    let settings = 0;
    if (doc.settings && typeof doc.settings === 'object') for (const [k, v] of Object.entries(doc.settings as Record<string, unknown>)) if (isSetting(k) && typeof v === 'string') { try { localStorage.setItem(k, v); settings++; } catch { /* blocked */ } }
    return { ok: true, added, updated, audioMissing, crates: union.length, settings };
}
