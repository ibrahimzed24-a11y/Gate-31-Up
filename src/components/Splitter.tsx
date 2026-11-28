'use client';
import React, { useRef } from 'react';

/** Drag handle to resize a panel. axis 'x' changes a width, 'y' a height. Arrow keys nudge, double-click resets. */
export function Splitter({ axis, value, min, max, def, onChange, label, invert, inline }: {
    inline?: boolean;
    axis: 'x' | 'y'; value: number; min: number; max: number; def: number; onChange: (v: number) => void; label: string; invert?: boolean;
}) {
    const st = useRef<{ p: number; v: number } | null>(null);
    const clamp = (v: number) => Math.round(Math.max(min, Math.min(max, v)));
    return <div className={'g-split ' + axis + (inline ? ' inline' : '')} role="separator" tabIndex={0} aria-orientation={axis === 'x' ? 'vertical' : 'horizontal'}
        aria-label={label} aria-valuenow={value} aria-valuemin={min} aria-valuemax={max} title={label + ' (drag, double-click to reset)'}
        onPointerDown={(e) => { e.preventDefault(); (e.currentTarget as Element).setPointerCapture(e.pointerId); st.current = { p: axis === 'x' ? e.clientX : e.clientY, v: value }; }}
        onPointerMove={(e) => { const s = st.current; if (!s) return; const d = (axis === 'x' ? e.clientX : e.clientY) - s.p; onChange(clamp(s.v + (invert ? -d : d))); }}
        onPointerUp={() => { st.current = null; }} onPointerCancel={() => { st.current = null; }}
        onDoubleClick={() => onChange(def)}
        onKeyDown={(e) => {
            const k = axis === 'x' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown']; const i = k.indexOf(e.key); if (i < 0) return;
            e.preventDefault(); e.stopPropagation(); onChange(clamp(value + (i ? 1 : -1) * (e.shiftKey ? 40 : 10) * (invert ? -1 : 1)));
        }}><i /></div>;
}

const KEY = 'gate31.layout.v1';
export function loadLayout(): Record<string, number> { try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { return {}; } }
export function saveLayout(l: Record<string, number>) { try { localStorage.setItem(KEY, JSON.stringify(l)); } catch { /* private mode */ } }
