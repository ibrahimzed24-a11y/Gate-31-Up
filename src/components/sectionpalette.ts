import type { Section } from '../engine/position';

/**
 * Section colours, as a design decision rather than a default palette.
 *
 * The app's surface is light neumorphic, so the blocks are drawn as a translucent wash under the waveform with a
 * solid 3px edge on top: the wash has to stay under ~20% alpha or it swallows the waveform, which means the six
 * colours must differ in hue and lightness, not in saturation alone.
 *
 * The ramp follows the energy arc of a track, cool to warm to cool, so the shape of a set reads at a glance:
 *   intro     cool slate blue    - low, neutral, nothing claimed
 *   build     amber              - rising tension, the one colour that always means "something is coming"
 *   main      teal               - the body of the track, the calmest of the six
 *   drop      rose               - the only hot colour, reserved so a drop cannot be mistaken for a build
 *   breakdown violet             - suspended, harmonic, deliberately not warm
 *   outro     warm grey          - winding down, closest to the untreated waveform
 * Rose and amber are kept apart on purpose: they are the two a DJ scans for, and they must not look alike at 18%.
 */
export const SECTION_COLORS: Record<Section, string> = {
    intro: '#5B87B5',
    build: '#D9922B',
    main: '#2E9E93',
    drop: '#D24B70',
    breakdown: '#7B68C8',
    outro: '#8A8578',
};

/** Short labels drawn on the waveform itself. Kept to six characters so they fit a 64px block at phone width. */
export const SECTION_LABELS: Record<Section, string> = {
    intro: 'INTRO',
    build: 'BUILD',
    main: 'MAIN',
    drop: 'DROP',
    breakdown: 'BREAK',
    outro: 'OUTRO',
};

/** The wash alpha for the block body; the edge is drawn at full strength. */
export const SECTION_FILL_ALPHA = 0.18;
