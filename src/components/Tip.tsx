'use client';
import React, { useEffect, useId, useRef, useState } from 'react';

/** Small popover: opens on hover, keyboard focus and tap (touch). Esc or a tap elsewhere closes it. */
export function Tip({ label, text, className, up, children }: { up?: boolean; label: string; text: React.ReactNode; className?: string; children: React.ReactNode }) {
    const [open, setOpen] = useState(false); const ref = useRef<HTMLSpanElement>(null); const id = useId();
    const [edge, setEdge] = useState<'l' | 'r' | ''>(''); const [fx, setFx] = useState<{ left: number; bottom: number } | null>(null);
    useEffect(() => {
        if (!open) return;
        const r = ref.current?.getBoundingClientRect(); if (r && up) setFx({ left: Math.max(8, Math.min(window.innerWidth - 270, r.left + r.width / 2 - 125)), bottom: window.innerHeight - r.top + 8 }); if (r) setEdge(r.left < 170 ? 'l' : window.innerWidth - r.right < 170 ? 'r' : '');
        const away = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
        document.addEventListener('pointerdown', away); return () => document.removeEventListener('pointerdown', away);
    }, [open]);
    return <span ref={ref} className={'g-tipw ' + (className || '')} onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
        <span className="g-tipb" tabIndex={0} role="button" aria-label={label} aria-expanded={open} aria-describedby={open ? id : undefined}
            onClick={(e) => { e.stopPropagation(); setOpen((v) => !v); }} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}
            onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false); }}>{children}</span>
        {open && <span id={id} role="tooltip" className={'g-tipp ' + edge + (up ? ' up' : '')} style={up && fx ? { position: 'fixed', left: fx.left, bottom: fx.bottom, top: 'auto', transform: 'none' } : undefined}>{text}</span>}
    </span>;
}
