// MIDI engine (Web MIDI API: Chrome, Edge, Android Chrome; not iOS Safari).
// Level 1: protocol.ts parses bytes. Level 2: profiles (built-in, imported, learned) are JSON controls compiled to lookup tables. Level 3: Learn writes the same JSON format.
type Target = { label: string; apply: (norm: number) => void };
import { PRESETS, Preset } from './presets';
import { parseMidi, describe, MidiMsg } from './protocol';
import { compileProfile, validateProfile, Profile, ProfileControl } from './profile';
export const actions = new Map<string, (v: number) => void>();
const KEY = 'gate31.midimap.v1', KEY2 = 'gate31.learned.v2', KEYP = 'gate31.profiles.v1', KEYS = 'gate31.midiseen.v1';
export const targets = new Map<string, Target>();
const REL: Record<string, 'rel-center64' | 'rel-signed'> = { jog: 'rel-center64', jogs: 'rel-center64', jogw: 'rel-center64', browse: 'rel-signed' };
const relOf = (a: string) => REL[a.split('.').pop() || ''] || (a === 'browse' ? 'rel-signed' : undefined);
export const midi = {
    supported: typeof navigator !== 'undefined' && 'requestMIDIAccess' in navigator,
    devices: [] as string[], map: {} as Record<string, string>, learned: [] as ProfileControl[], lp: null as Preset | null, imported: [] as Profile[], presets: PRESETS as Preset[],
    preset: 'auto' as string, active: null as Preset | null, log: [] as string[], msb: {} as Record<string, number>, lsb: {} as Record<string, number>, learning: false, wizard: false, step: 0, armed: null as string | null, last: '', error: '',
    pending: null as null | { action: string; ch: number; n: number; t: number },
    notice: null as null | { device: string; profile: string; status: string },
    seen: [] as string[],
    subs: new Set<() => void>(),
    emit() { this.map = {}; for (const c of this.learned) if (c.input.type === 'cc' && (c.input.encoding || 'abs7').startsWith('abs') && targets.has(c.action)) this.map[`ch${c.input.channel}:cc${c.input.number}`] = c.action; this.subs.forEach((f) => f()); },
    rebuild() {
        this.lp = this.learned.length ? compileProfile({ schema: 1, id: 'learned', name: 'My learned mappings', vendor: '', match: '$^', source: 'Learn mode', notes: '', outputs: [], controls: this.learned }) : null;
        this.presets = [...PRESETS, ...this.imported.map(compileProfile)];
    },
    load() {
        try { this.seen = JSON.parse(localStorage.getItem(KEYS) || '[]') || []; } catch { this.seen = []; }
        try { this.learned = JSON.parse(localStorage.getItem(KEY2) || 'null') || []; } catch { this.learned = []; }
        if (!this.learned.length) { try { const old = JSON.parse(localStorage.getItem(KEY) || '{}') as Record<string, string>; this.learned = Object.entries(old).map(([k, a]) => { const m = /^ch(\d+):cc(\d+)$/.exec(k)!; return { action: a, input: { type: 'cc' as const, channel: +m[1], number: +m[2], encoding: 'abs7' as const } }; }); } catch { this.learned = []; } }
        try { const ps = JSON.parse(localStorage.getItem(KEYP) || '[]') as Profile[]; this.imported = ps.filter((p) => !validateProfile(p)); } catch { this.imported = []; }
        this.rebuild();
    },
    save() { try { localStorage.setItem(KEY2, JSON.stringify(this.learned)); localStorage.setItem(KEYP, JSON.stringify(this.imported)); localStorage.setItem(KEYS, JSON.stringify(this.seen)); } catch { /* storage blocked */ } this.rebuild(); },
    /** one-tap confirm when a known controller is auto-detected: Keep dismisses, Turn off switches the preset off; both remember the answer */
    confirmNotice(keep: boolean) { if (!this.notice) return; const d = this.notice.device; if (!this.seen.includes(d)) this.seen.push(d); if (!keep) { this.preset = 'none'; this.pick(); } this.notice = null; this.save(); this.emit(); },
    /** the learned mappings as a profile file (same format as the built-in ones) */
    exportProfile(name = 'My controller'): Profile { return { schema: 1, id: 'user-' + (name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'controller'), name, vendor: '', match: this.devices.length ? this.devices[0].replace(/[^A-Za-z0-9 -]/g, '.').slice(0, 50) : '$^', source: 'Learned in Gate 31', status: 'user', notes: '', outputs: [], controls: this.learned.map((c) => ({ ...c, input: { ...c.input } })) }; },
    importProfile(text: string): string {
        let p: unknown; try { p = JSON.parse(text); } catch { return 'That file is not valid JSON.'; }
        const err = validateProfile(p); if (err) return 'Profile rejected: ' + err + '.';
        const pr = p as Profile; this.imported = [...this.imported.filter((x) => x.id !== pr.id), pr]; this.save(); this.preset = pr.id; this.pick(); this.emit(); return `Profile "${pr.name}" added (${pr.controls.length} controls).`;
    },
    removeImported(id: string) { this.imported = this.imported.filter((x) => x.id !== id); if (this.preset === id) this.preset = 'auto'; this.save(); this.pick(); this.emit(); },
    /** run one message through a compiled profile. Returns true when the profile owned the message. */
    dispatch(pr: Preset, m: MidiMsg): boolean {
        const ch = m.ch;
        if (m.kind === 'noteon' || m.kind === 'noteoff') { const b = pr.notes[`${ch}:${m.d1}`]; if (!b) return false; const a = actions.get(b); if (a) a(m.kind === 'noteon' ? m.d2 : 0); return true; }
        const kb = m.kind === 'cc' ? pr.ccs[`${ch}:${m.d1}`] : m.kind === 'pitchbend' ? pr.ccs[`${ch}:pb`] : undefined; if (!kb) return false;
        const b = kb, k = b.tgt, t = targets.get(k), a = actions.get(k);
        if (b.kind === 'jog') { if (a) a(m.d2 - 64); }
        else if (b.kind === 'rel') { if (a) a(m.d2 <= 64 ? m.d2 : m.d2 - 128); }
        else if (t) {
            let n: number;
            if (b.kind === 'abs7') n = m.d2 / 127;
            else if (b.kind === 'pb14') n = (m.value14 || 0) / 16383;
            else { if (b.kind === 'msb') { this.msb[k] = m.d2; this.lsb[k] = this.lsb[k] ?? 0; } else this.lsb[k] = m.d2; n = Math.min(1, (((this.msb[k] ?? 0) << 7) | (this.lsb[k] ?? 0)) / 16383); }
            t.apply(b.curve ? b.curve(n) : n);
        }
        return true;
    },
    /** Learn: bind the armed target or action to this message and store it as a profile control */
    learnFrom(m: MidiMsg): boolean {
        const action = this.armed!; const isTarget = targets.has(action);
        let input: ProfileControl['input'] | null = null;
        if (m.kind === 'cc') { const rel = relOf(action); if (!isTarget && !rel && m.d2 === 0) return true; input = { type: 'cc', channel: m.ch, number: m.d1, encoding: rel || 'abs7' }; }
        else if (m.kind === 'pitchbend' && isTarget) input = { type: 'pitchbend', channel: m.ch, number: 0, encoding: 'abs14' };
        else if (m.kind === 'noteon' && !isTarget && !relOf(action)) input = { type: 'note', channel: m.ch, number: m.d1 };
        if (!input) return true; // keep waiting: wrong kind of message for this control
        const wasWiz = this.wizard && action === this.current();
        this.learned = this.learned.filter((c) => c.action !== action && !(c.input.type === input!.type && c.input.channel === input!.channel && c.input.number === input!.number));
        this.learned.push({ action, input });
        this.pending = isTarget && input.type === 'cc' && input.number < 32 ? { action, ch: m.ch, n: m.d1, t: Date.now() } : null;
        this.save(); this.armed = null;
        if (wasWiz) { this.step++; if (!this.current()) { this.wizard = false; this.learning = false; } }
        return true;
    },
    handle(data: number[], dev = 'device') {
        const m = parseMidi(data); if (!m || m.kind === 'realtime') return;
        this.log.push(describe(m, dev)); if (this.log.length > 60) this.log.shift(); this.last = this.log[this.log.length - 1];
        // 14-bit detection while learning: a knob that sends CC n then CC n+32 is a 14-bit control
        if (m.kind === 'cc' && this.pending && Date.now() - this.pending.t < 400 && m.ch === this.pending.ch && m.d1 === this.pending.n + 32) {
            const c = this.learned.find((x) => x.action === this.pending!.action); if (c) { c.input.lsb = m.d1; c.input.encoding = 'abs14'; this.save(); } this.pending = null; this.emit(); return;
        }
        const arming = this.learning && !!this.armed;
        if (this.wizard && !this.armed && m.kind === 'cc' && !this.map[`ch${m.ch}:cc${m.d1}`]) { const cur = this.current(); if (cur) this.armed = cur; }
        if (this.learning && this.armed) { this.learnFrom(m); this.emit(); return; }
        void arming;
        const pr = this.preset === 'none' ? null : this.active;
        if (pr && this.dispatch(pr, m)) { this.emit(); return; }
        if (this.lp && this.dispatch(this.lp, m)) { this.emit(); return; }
        this.emit();
    },
    pick() {
        const names = this.devices; this.active = this.preset === 'none' ? null : (this.presets.find((p) => (this.preset === 'auto' ? names.some((n) => p.match.test(n)) : this.preset === p.id)) ?? null);
        // surface a one-tap confirm the first time a known controller is seen on auto-detect
        if (this.preset === 'auto' && this.active) {
            const dev = names.find((n) => this.active!.match.test(n));
            if (dev && !this.seen.includes(dev)) this.notice = { device: dev, profile: this.active.name, status: this.active.status || 'spec' };
        } else this.notice = null;
    },
    order() { const rank = (id: string) => { const m = ['A.eq.high', 'A.eq.mid', 'A.eq.low', 'A.filter', 'A.vol', 'A.tempo', 'xfade', 'master', 'B.eq.high', 'B.eq.mid', 'B.eq.low', 'B.filter', 'B.vol', 'B.tempo'].indexOf(id); return m >= 0 ? m : 100 + parseInt(id.replace(/\D/g, '') || '0'); }; return [...targets.keys()].sort((a, b) => rank(a) - rank(b)); },
    current(): string | null { return this.order()[this.step] ?? null; },
    currentLabel(): string { const c = this.current(); const t = c ? targets.get(c) : null; return c && t ? (/^[AB]\./.test(c) ? 'Deck ' + c[0] + ' ' : c.startsWith('loop') ? 'Loop ' + c.replace(/\D/g, '') + ' ' : '') + t.label : ''; },
    startWizard() { this.wizard = true; this.learning = true; this.step = 0; this.armed = null; this.emit(); },
    skip() { this.step++; if (!this.current()) { this.wizard = false; this.learning = false; } this.emit(); },
    unmap(id: string) { this.learned = this.learned.filter((c) => c.action !== id); this.save(); this.emit(); },
    clearAll() { this.learned = []; this.save(); this.emit(); },
    async init() {
        this.load(); if (!this.supported) { this.emit(); return; }
        try {
            const acc = await (navigator as any).requestMIDIAccess();
            const scan = () => { this.devices = [];  acc.inputs.forEach((inp: any) => { this.devices.push(inp.name || 'MIDI input'); inp.onmidimessage = (e: any) => this.handle(Array.from(e.data as Uint8Array), inp.name || 'device'); }); this.pick(); this.emit(); };
            acc.onstatechange = scan; scan();
        } catch (e) { this.error = 'MIDI access was blocked or is unavailable.'; this.emit(); }
    },
};
