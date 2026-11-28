'use client';
import React, { useEffect, useId, useRef, useState } from 'react';

/** Small popover: opens on hover, keyboard focus and tap (touch). Esc or a tap elsewhere closes it. */
export function Tip({ label, text, className, children }: { label: string; text: string; className?: string; children: React.ReactNode }) {
    const [open, setOpen] = useState(false); const ref = useRef<HTMLSpanElement>(null); const id = useId();
    const [edge, setEdge] = useState<'l' | 'r' | ''>('');
    useEffect(() => {
        if (!open) return;
        const r = ref.current?.getBoundingClientRect(); if (r) setEdge(r.left < 170 ? 'l' : window.innerWidth - r.right < 170 ? 'r' : '');
        const away = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
        document.addEventListener('pointerdown', away); return () => document.removeEventListener('pointerdown', away);
    }, [open]);
    return <span ref={ref} className={'g-tipw ' + (className || '')} onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
        <span className="g-tipb" tabIndex={0} role="button" aria-label={label} aria-expanded={open} aria-describedby={open ? id : undefined}
            onClick={(e) => { e.stopPropagation(); setOpen((v) => !v); }} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}
            onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false); }}>{children}</span>
        {open && <span id={id} role="tooltip" className={'g-tipp ' + edge}>{text}</span>}
    </span>;
}
