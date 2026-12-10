import { describe, it, expect } from 'vitest';
import { mixLine, exportLine, exportPeakLine } from './arranger';

describe('mixLine (single-mix export in StudioView)', () => {
  it('names the mix length, not the file length', () => {
    const line = mixLine(473.4, 473.65);
    console.log('MIX', line);
    expect(line).toBe('Mix exported (7:53 of mix, WAV 24-bit 48 kHz, plus 0.25 s of tail for effects).');
    expect(line).not.toContain('473');
  });
  it('drops the tail when the file is the mix', () => {
    expect(mixLine(60, 60)).toBe('Mix exported (1:00 of mix, WAV 24-bit 48 kHz).');
    expect(mixLine(60, 60.02)).toBe('Mix exported (1:00 of mix, WAV 24-bit 48 kHz).');
  });
  it('never reports a negative tail', () => {
    expect(mixLine(60, 59)).toBe('Mix exported (1:00 of mix, WAV 24-bit 48 kHz).');
    expect(mixLine(0, 0)).toBe('Mix exported (0:00 of mix, WAV 24-bit 48 kHz).');
  });
  it('truncates toward the whole second like the clock, so 7:59.9 is not 8:00', () => {
    expect(mixLine(479.9, 480)).toBe('Mix exported (7:59 of mix, WAV 24-bit 48 kHz, plus 0.10 s of tail for effects).');
  });
  it('stays one line', () => {
    for (const [m, f] of [[473.4, 473.65], [0, 0], [3599, 3601]] as [number, number][]) expect(mixLine(m, f)).not.toContain('\n');
  });
  it('composes with exportPeakLine into the one status line StudioView shows', () => {
    const under = `${mixLine(473.4, 473.65)} ${exportPeakLine(-1.24)}`;
    const hot = `${mixLine(473.4, 473.65)} ${exportPeakLine(-0.62)}`;
    console.log('MIX STATUS under', under);
    console.log('MIX STATUS hot  ', hot);
    expect(under).toContain('Mix exported (7:53 of mix');
    expect(under).toContain('plus 0.25 s of tail');
    expect(under).toContain('True peak -1.2 dBTP, under the -1 dBTP ceiling.');
    expect(hot).toContain('True peak -0.6 dBTP, above the -1 dBTP ceiling');
    expect(hot.endsWith('converted.')).toBe(true);
  });
  it('reads right on the numbers this mix actually produced (V2 let go -> Somewhere Between)', () => {
    const line = `${mixLine(472.96825114155257, 473.26827083333336)} ${exportPeakLine(-1.7186426308435296)}`;
    console.log('MIX STATUS measured', line);
    expect(line).toBe('Mix exported (7:52 of mix, WAV 24-bit 48 kHz, plus 0.30 s of tail for effects). True peak -1.7 dBTP, under the -1 dBTP ceiling.');
  });
});

describe('exportLine is unchanged by the refactor onto tailText', () => {
  it('still reports the set the same way it was committed', () => {
    expect(exportLine(641.7750851834357, 642.5751041666666, 3)).toBe('Set exported (10:41 of set, 3 tracks, WAV 24-bit 48 kHz, plus 0.80 s of tail for effects).');
    expect(exportLine(180.9, 181.7, 5)).toBe('Set exported (3:00 of set, 5 tracks, WAV 24-bit 48 kHz, plus 0.80 s of tail for effects).');
    expect(exportLine(60, 60, 2)).toBe('Set exported (1:00 of set, 2 tracks, WAV 24-bit 48 kHz).');
  });
  it('and the two lines are told apart by their first word', () => {
    expect(exportLine(60, 60, 2).startsWith('Set exported')).toBe(true);
    expect(mixLine(60, 60).startsWith('Mix exported')).toBe(true);
  });
});
