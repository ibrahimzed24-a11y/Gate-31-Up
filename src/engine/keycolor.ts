// One colour per Camelot key, all 24. Hue walks the wheel (1 = warm red, around to 12), minor keys (A) are deeper, major keys (B) lighter,
// so 8A and 8B read as relatives and neighbouring numbers read as neighbours. Same key = same colour everywhere.
const NUM_HUES = [8, 36, 62, 96, 140, 168, 192, 214, 246, 276, 312, 342]; // hand-tuned, not an even 30 degree split: avoids two muddy greens
export function keyColor(camelot: string): { dot: string; bg: string; ink: string } | null {
    const m = /^(\d{1,2})([AB])$/i.exec(camelot || ''); if (!m) return null;
    const n = +m[1]; if (n < 1 || n > 12) return null;
    const h = NUM_HUES[n - 1], minor = m[2].toUpperCase() === 'A';
    return { dot: `hsl(${h} ${minor ? 62 : 70}% ${minor ? 42 : 56}%)`, bg: `hsl(${h} ${minor ? 55 : 70}% ${minor ? 42 : 58}% / .18)`, ink: `hsl(${h} ${minor ? 60 : 55}% ${minor ? 30 : 36}%)` };
}
/** CSS variables for a key chip; light and dark themes get their own text and fill so it stays readable on both */
export function keyStyle(camelot: string): Record<string, string> | undefined {
    const m = /^(\d{1,2})([AB])$/i.exec(camelot || ''); const c = keyColor(camelot); if (!m || !c) return undefined;
    const h = NUM_HUES[+m[1] - 1];
    return { '--kd': c.dot, '--kb': c.bg, '--ki': c.ink, '--kbd': `hsl(${h} 70% 70% / .28)`, '--kid': `hsl(${h} 80% 94%)` };
}
export const ALL_KEYS: string[] = Array.from({ length: 12 }, (_, i) => [`${i + 1}A`, `${i + 1}B`]).flat();
