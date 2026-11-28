import { describe, it, expect } from 'vitest';
import { readTagsRaw, trackLabel } from '../src/engine/tags';

const enc = (s: string) => new TextEncoder().encode(s);
const cat = (...a: Uint8Array[]) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let p = 0; for (const x of a) { o.set(x, p); p += x.length; } return o; };
const b32 = (n: number) => new Uint8Array([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
const l32 = (n: number) => new Uint8Array([n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255]);
const sync = (n: number) => new Uint8Array([(n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127]);
const PNG = cat(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), new Uint8Array(40).fill(7));
const blob = (u: Uint8Array) => new Blob([u as BlobPart]);

const textFrame = (id: string, s: string, v4: boolean) => { const d = cat(new Uint8Array([3]), enc(s)); return cat(enc(id), v4 ? sync(d.length) : b32(d.length), new Uint8Array(2), d); };
const apic = (v4: boolean) => { const d = cat(new Uint8Array([0]), enc('image/png'), new Uint8Array([0, 3]), enc('cover'), new Uint8Array([0]), PNG); return cat(enc('APIC'), v4 ? sync(d.length) : b32(d.length), new Uint8Array(2), d); };
const id3 = (v: 3 | 4) => { const fr = cat(textFrame('TIT2', 'Night Drive', v === 4), textFrame('TPE1', 'Zed', v === 4), textFrame('TALB', 'Cairo EP', v === 4), apic(v === 4)); return cat(enc('ID3'), new Uint8Array([v, 0, 0]), sync(fr.length), fr, new Uint8Array(64)); };

describe('tags', () => {
    for (const v of [3, 4] as const) it('reads ID3v2.' + v, async () => {
        const t = await readTagsRaw(blob(id3(v)));
        expect(t.title).toBe('Night Drive'); expect(t.artist).toBe('Zed'); expect(t.album).toBe('Cairo EP');
        expect(t.art?.mime).toBe('image/png'); expect(t.art?.bytes.length).toBe(PNG.length);
    });
    it('reads FLAC comment + picture', async () => {
        const vendor = enc('g31'); const c = (s: string) => cat(l32(enc(s).length), enc(s));
        const vc = cat(l32(vendor.length), vendor, l32(3), c('TITLE=Sunrise'), c('artist=Nour'), c('ALBUM=Dawn'));
        const pic = cat(b32(3), b32(9), enc('image/png'), b32(0), b32(1), b32(1), b32(24), b32(0), b32(PNG.length), PNG);
        const hdr = (ty: number, len: number, last: boolean) => new Uint8Array([(last ? 128 : 0) | ty, (len >> 16) & 255, (len >> 8) & 255, len & 255]);
        const f = cat(enc('fLaC'), hdr(0, 34, false), new Uint8Array(34), hdr(4, vc.length, false), vc, hdr(6, pic.length, true), pic, new Uint8Array(20));
        const t = await readTagsRaw(blob(f));
        expect(t.title).toBe('Sunrise'); expect(t.artist).toBe('Nour'); expect(t.album).toBe('Dawn'); expect(t.art?.bytes.length).toBe(PNG.length);
    });
    it('reads MP4 ilst', async () => {
        const atom = (ty: string, ...p: Uint8Array[]) => { const body = cat(...p); return cat(b32(body.length + 8), Uint8Array.from(ty, (c) => c.charCodeAt(0)), body); };
        const data = (flags: number, payload: Uint8Array) => atom('data', new Uint8Array([0, 0, 0, flags]), new Uint8Array(4), payload);
        const ilst = atom('ilst', atom('\u00a9nam', data(1, enc('Loop Me'))), atom('\u00a9ART', data(1, enc('Mina'))), atom('covr', data(14, PNG)));
        const f = cat(atom('ftyp', enc('M4A '), new Uint8Array(4)), atom('mdat', new Uint8Array(100)), atom('moov', atom('udta', atom('meta', new Uint8Array(4), ilst))));
        const t = await readTagsRaw(blob(f));
        expect(t.title).toBe('Loop Me'); expect(t.artist).toBe('Mina'); expect(t.art?.mime).toBe('image/png');
    });
    it('returns empty for untagged / garbage and falls back to file name', async () => {
        expect(await readTagsRaw(blob(new Uint8Array(100)))).toEqual({});
        expect(trackLabel({ name: 'file' })).toBe('file'); expect(trackLabel({ name: 'file', title: 'T', artist: 'A' })).toBe('A - T');
    });
});
