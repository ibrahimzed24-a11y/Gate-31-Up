// Dependency-free tag reader: ID3v2 (mp3), FLAC (Vorbis comment + picture) and MP4/M4A (ilst).
// Reads only the bytes it needs. Never throws: returns what it could find.
export interface Tags { title?: string; artist?: string; album?: string; genre?: string; art?: { mime: string; bytes: Uint8Array } }

const rd = async (b: Blob, off: number, len: number) => new Uint8Array(await b.slice(off, off + len).arrayBuffer());
const be32 = (u: Uint8Array, o: number) => ((u[o] << 24) | (u[o + 1] << 16) | (u[o + 2] << 8) | u[o + 3]) >>> 0;
const le32 = (u: Uint8Array, o: number) => (u[o] | (u[o + 1] << 8) | (u[o + 2] << 16) | (u[o + 3] << 24)) >>> 0;
const sync32 = (u: Uint8Array, o: number) => ((u[o] & 127) << 21) | ((u[o + 1] & 127) << 14) | ((u[o + 2] & 127) << 7) | (u[o + 3] & 127);
const ascii = (u: Uint8Array, o: number, n: number) => { let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(u[o + i]); return s; };
const dec = (u: Uint8Array, enc: number): string => {
    try {
        const label = enc === 0 ? 'latin1' : enc === 1 ? 'utf-16' : enc === 2 ? 'utf-16be' : 'utf-8';
        return new TextDecoder(label).decode(u).replace(/\0+$/g, '').replace(/^\uFEFF/, '').trim();
    } catch { return ''; }
};
const sniffMime = (u: Uint8Array) => (u[0] === 0x89 && u[1] === 0x50 ? 'image/png' : 'image/jpeg');

function id3Frame(id: string, f: Uint8Array, t: Tags, v22: boolean) {
    if (f.length < 2) return;
    const key = id.replace(/^(TT2)$/, 'TIT2').replace(/^TP1$/, 'TPE1').replace(/^TAL$/, 'TALB').replace(/^PIC$/, 'APIC');
    if (key === 'TCON' || key === 'TCO') { const s = dec(f.subarray(1), f[0]).split('\0')[0]; if (s) t.genre = s; return; }
    if (key === 'TIT2' || key === 'TPE1' || key === 'TALB') {
        const s = dec(f.subarray(1), f[0]).split('\0')[0];
        if (s) { if (key === 'TIT2') t.title = s; else if (key === 'TPE1') t.artist = s; else t.album = s; }
    } else if (key === 'APIC' && !t.art) {
        const enc = f[0]; let p = 1; let mime = 'image/jpeg';
        if (v22) p += 3; else { let e = p; while (e < f.length && f[e] !== 0) e++; mime = ascii(f, p, e - p) || mime; p = e + 1; }
        p += 1; // picture type
        if (enc === 1 || enc === 2) { while (p + 1 < f.length && !(f[p] === 0 && f[p + 1] === 0)) p += 2; p += 2; } else { while (p < f.length && f[p] !== 0) p++; p += 1; }
        const bytes = f.subarray(p);
        if (bytes.length > 16) t.art = { mime: /^image\//.test(mime) ? mime : sniffMime(bytes), bytes: bytes.slice() };
    }
}

async function readId3(b: Blob, t: Tags) {
    const h = await rd(b, 0, 10);
    if (ascii(h, 0, 3) !== 'ID3') return false;
    const ver = h[3], size = sync32(h, 6); if (ver < 2 || ver > 4) return true;
    const body = await rd(b, 10, Math.min(size, 16 * 1024 * 1024));
    let p = 0;
    if (ver >= 3 && (h[5] & 0x40) && body.length > 4) p = ver === 4 ? sync32(body, 0) : be32(body, 0) + 4; // skip extended header
    const idLen = ver === 2 ? 3 : 4, hLen = ver === 2 ? 6 : 10;
    while (p + hLen <= body.length) {
        if (body[p] === 0) break;
        const id = ascii(body, p, idLen);
        const sz = ver === 2 ? (body[p + 3] << 16) | (body[p + 4] << 8) | body[p + 5] : ver === 4 ? sync32(body, p + 4) : be32(body, p + 4);
        if (sz <= 0 || p + hLen + sz > body.length) break;
        id3Frame(id, body.subarray(p + hLen, p + hLen + sz), t, ver === 2);
        p += hLen + sz;
    }
    return true;
}

async function readFlac(b: Blob, t: Tags) {
    if (ascii(await rd(b, 0, 4), 0, 4) !== 'fLaC') return false;
    let off = 4;
    for (let n = 0; n < 64; n++) {
        const h = await rd(b, off, 4); if (h.length < 4) break;
        const last = !!(h[0] & 0x80), type = h[0] & 0x7f, len = (h[1] << 16) | (h[2] << 8) | h[3];
        if (type === 4 && len < 4 * 1024 * 1024) {
            const u = await rd(b, off + 4, len); let p = 4 + le32(u, 0); const cnt = le32(u, p); p += 4;
            for (let i = 0; i < cnt && p + 4 <= u.length; i++) {
                const l = le32(u, p); p += 4; const s = new TextDecoder().decode(u.subarray(p, p + l)); p += l;
                const eq = s.indexOf('='); if (eq < 0) continue;
                const k = s.slice(0, eq).toUpperCase(), v = s.slice(eq + 1).trim(); if (!v) continue;
                if (k === 'TITLE') t.title = v; else if (k === 'ARTIST') t.artist = v; else if (k === 'ALBUM') t.album = v; else if (k === 'GENRE') t.genre = v;
            }
        } else if (type === 6 && len < 16 * 1024 * 1024 && !t.art) {
            const u = await rd(b, off + 4, len); let p = 4; const ml = be32(u, p); p += 4; const mime = ascii(u, p, ml); p += ml;
            const dl = be32(u, p); p += 4 + dl + 16; const n2 = be32(u, p); p += 4; const bytes = u.subarray(p, p + n2);
            if (bytes.length > 16) t.art = { mime: /^image\//.test(mime) ? mime : sniffMime(bytes), bytes: bytes.slice() };
        }
        off += 4 + len; if (last) break;
    }
    return true;
}

async function mp4Atoms(b: Blob, start: number, end: number, cb: (type: string, s: number, e: number) => Promise<boolean | void>) {
    let off = start;
    while (off + 8 <= end) {
        const h = await rd(b, off, 16); let sz = be32(h, 0); const type = ascii(h, 4, 4); let hl = 8;
        if (sz === 1) { sz = be32(h, 8) * 4294967296 + be32(h, 12); hl = 16; } else if (sz === 0) sz = end - off;
        if (sz < hl) break;
        if (await cb(type, off + hl, Math.min(off + sz, end))) return;
        off += sz;
    }
}

async function readMp4(b: Blob, t: Tags) {
    const h = await rd(b, 0, 12); if (ascii(h, 4, 4) !== 'ftyp') return false;
    const ilst: Array<[number, number]> = [];
    await mp4Atoms(b, 0, b.size, async (ty, s, e) => {
        if (ty !== 'moov') return;
        await mp4Atoms(b, s, e, async (t2, s2, e2) => {
            if (t2 !== 'udta') return;
            await mp4Atoms(b, s2, e2, async (t3, s3, e3) => {
                if (t3 !== 'meta') return;
                await mp4Atoms(b, s3 + 4, e3, async (t4, s4, e4) => { if (t4 === 'ilst') ilst.push([s4, e4]); });
            });
        });
        return true;
    });
    for (const [s, e] of ilst) {
        await mp4Atoms(b, s, e, async (ty, s2, e2) => {
            const isTxt = ty === '\u00a9nam' || ty === '\u00a9ART' || ty === '\u00a9alb' || ty === '\u00a9gen', isArt = ty === 'covr';
            if (!isTxt && !isArt) return;
            await mp4Atoms(b, s2, e2, async (t2, s3, e3) => {
                if (t2 !== 'data' || e3 - s3 <= 8) return;
                const u = await rd(b, s3, Math.min(e3 - s3, 16 * 1024 * 1024)); const flags = u[3];
                const payload = u.subarray(8);
                if (isTxt) { const v = new TextDecoder().decode(payload).trim(); if (v) { if (ty === '\u00a9nam') t.title = v; else if (ty === '\u00a9ART') t.artist = v; else if (ty === '\u00a9gen') t.genre = v; else t.album = v; } }
                else if (!t.art && payload.length > 16) t.art = { mime: flags === 14 ? 'image/png' : 'image/jpeg', bytes: payload.slice() };
            });
        });
    }
    return true;
}

export async function readTagsRaw(b: Blob): Promise<Tags> {
    const t: Tags = {};
    try { if (!(await readId3(b, t)) && !(await readFlac(b, t))) await readMp4(b, t); } catch { /* unreadable tags are not an error */ }
    return t;
}

/** What gets stored on TrackMeta: text + a small square thumbnail data URL (browser only). */
export interface TagInfo { title?: string; artist?: string; album?: string; genreTag?: string; art?: string }

export async function readTags(file: Blob, thumb = 96): Promise<TagInfo> {
    const t = await readTagsRaw(file); const out: TagInfo = {};
    if (t.title) out.title = t.title.slice(0, 200); if (t.artist) out.artist = t.artist.slice(0, 200); if (t.album) out.album = t.album.slice(0, 200); if (t.genre) out.genreTag = t.genre.slice(0, 80);
    if (t.art && typeof document !== 'undefined') {
        try {
            const bmp = await createImageBitmap(new Blob([t.art.bytes as BlobPart], { type: t.art.mime }));
            const c = document.createElement('canvas'); c.width = c.height = thumb; const g = c.getContext('2d')!;
            const s = Math.min(bmp.width, bmp.height); g.drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 0, 0, thumb, thumb); bmp.close?.();
            out.art = c.toDataURL('image/jpeg', 0.82);
        } catch { /* undecodable art: skip it */ }
    }
    return out;
}

/** "Artist - Title" when both exist, else whatever tag exists, else the file name. */
/** a file name like "uploader - Track name" shows only the track name (the full name stays in the hover text) */
export const plainName = (n: string) => { const i = n.lastIndexOf(' - '); const t = i >= 0 ? n.slice(i + 3).trim() : n; return t || n; };
export const trackLabel = (m: { name: string; title?: string; artist?: string }) => (m.title ? (m.artist ? m.artist + ' - ' + m.title : m.title) : plainName(m.name));
