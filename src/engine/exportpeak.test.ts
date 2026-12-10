import { describe, it, expect } from 'vitest';
import { exportPeakLine, TP_CEILING_DB, exportLine } from './arranger';

describe('exportPeakLine', () => {
  it('clears a file under the ceiling and still names the peak', () => {
    const line = exportPeakLine(-1.44);
    console.log('PEAK under', line);
    expect(line).toBe('True peak -1.4 dBTP, under the -1 dBTP ceiling.');
    expect(line).not.toContain('can clip');
  });
  it('warns when the file lands above -1 dBTP', () => {
    const line = exportPeakLine(-0.24);
    console.log('PEAK over', line);
    expect(line).toContain('True peak -0.2 dBTP, above the -1 dBTP ceiling');
    expect(line).toContain('can clip');
  });
  it('treats exactly the ceiling as under: the ceiling is a limit, not a target', () => {
    expect(exportPeakLine(TP_CEILING_DB)).toContain('under the -1 dBTP ceiling');
    expect(exportPeakLine(-1.0001)).toContain('under');
    expect(exportPeakLine(-0.99)).toContain('above');
    expect(exportPeakLine(0)).toContain('above');
    expect(exportPeakLine(3.2)).toContain('above');
  });
  it('says so when the peak could not be measured', () => {
    for (const v of [NaN, Infinity, -Infinity]) expect(exportPeakLine(v)).toBe('True peak could not be measured.');
  });
  it('honours another ceiling', () => {
    expect(exportPeakLine(-0.5, -3)).toContain('above the -3 dBTP ceiling');
    expect(exportPeakLine(-0.5, 0)).toContain('under the 0 dBTP ceiling');
  });
  it('stays one line', () => {
    for (const v of [-1.75, -0.2, NaN]) expect(exportPeakLine(v)).not.toContain('\n');
  });
  it('reads correctly after the export line, on the numbers this set actually produced', () => {
    const line = `${exportLine(641.7750851834357, 642.5751041666666, 3)} ${exportPeakLine(-1.750408858953637)}`;
    console.log('EXPORT STATUS (shipped render, limiter applied):', line);
    const hot = `${exportLine(641.7750851834357, 642.5751041666666, 3)} ${exportPeakLine(-0.6)}`;
    console.log('EXPORT STATUS (hot render):', hot);
    expect(line).toContain('10:41 of set');
    expect(line).toContain('plus 0.80 s of tail');
    expect(line).toContain('True peak -1.8 dBTP, under the -1 dBTP ceiling.');
    expect(hot).toContain('above the -1 dBTP ceiling');
  });
});
