// MIDI mapping for knobs and faders (Web MIDI API: Chrome, Edge, Android Chrome; not iOS Safari).
type Target = { label: string; apply: (norm: number) => void };
const KEY = 'gate31.midimap.v1';
export const targets = new Map<string, Target>();
export const midi = {
    supported: typeof navigator !== 'undefined' && 'requestMIDIAccess' in navigator,
    devices: [] as string[], map: {} as Record<string, string>, learning: false, wizard: false, step: 0, armed: null as string | null, last: '', error: '',
    subs: new Set<() => void>(),
    emit() { this.subs.forEach((f) => f()); },
    load() { try { this.map = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { this.map = {}; } },
    save() { try { localStorage.setItem(KEY, JSON.stringify(this.map)); } catch { /* storage blocked */ } },
    /** a message key looks like "ch1:cc74" */
    handle(data: number[], dev = 'device') {
        const [st, d1, d2] = data; const type = st & 0xf0, ch = (st & 0x0f) + 1; if (type !== 0xb0) return;
        const key = `ch${ch}:cc${d1}`; this.last = `${dev} ${key} = ${d2}`;
        if (this.wizard && !this.armed && !this.map[key]) { const cur = this.current(); if (cur) this.armed = cur; }
        if (this.learning && this.armed) { const wasWiz = this.wizard && this.armed === this.current(); for (const k of Object.keys(this.map)) if (this.map[k] === this.armed) delete this.map[k]; this.map[key] = this.armed; this.save(); this.armed = null; if (wasWiz) { this.step++; if (!this.current()) { this.wizard = false; this.learning = false; } } }
        else { const id = this.map[key]; const t = id && targets.get(id); if (t) t.apply(d2 / 127); }
        this.emit();
    },
    order() { const rank = (id: string) => { const m = ['A.eq.high', 'A.eq.mid', 'A.eq.low', 'A.filter', 'A.vol', 'A.tempo', 'xfade', 'master', 'B.eq.high', 'B.eq.mid', 'B.eq.low', 'B.filter', 'B.vol', 'B.tempo'].indexOf(id); return m >= 0 ? m : 100 + parseInt(id.replace(/\D/g, '') || '0'); }; return [...targets.keys()].sort((a, b) => rank(a) - rank(b)); },
    current(): string | null { return this.order()[this.step] ?? null; },
    currentLabel(): string { const c = this.current(); const t = c ? targets.get(c) : null; return c && t ? (/^[AB]\./.test(c) ? 'Deck ' + c[0] + ' ' : c.startsWith('loop') ? 'Loop ' + c.replace(/\D/g, '') + ' ' : '') + t.label : ''; },
    startWizard() { this.wizard = true; this.learning = true; this.step = 0; this.armed = null; this.emit(); },
    skip() { this.step++; if (!this.current()) { this.wizard = false; this.learning = false; } this.emit(); },
    unmap(id: string) { for (const k of Object.keys(this.map)) if (this.map[k] === id) delete this.map[k]; this.save(); this.emit(); },
    clearAll() { this.map = {}; this.save(); this.emit(); },
    async init() {
        this.load(); if (!this.supported) { this.emit(); return; }
        try {
            const acc = await (navigator as any).requestMIDIAccess();
            const scan = () => { this.devices = []; acc.inputs.forEach((inp: any) => { this.devices.push(inp.name || 'MIDI input'); inp.onmidimessage = (e: any) => this.handle(Array.from(e.data as Uint8Array), inp.name || 'device'); }); this.emit(); };
            acc.onstatechange = scan; scan();
        } catch (e) { this.error = 'MIDI access was blocked or is unavailable.'; this.emit(); }
    },
};
