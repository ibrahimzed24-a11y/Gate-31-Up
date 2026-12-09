import { describe, it, expect, vi, afterEach } from 'vitest';
import { CueBus } from '../src/engine/cue';

// shell: only the fields onDeviceChange touches (no AudioContext, no DOM audio element)
function shell(deviceId: string, label: string) {
    const b = Object.create(CueBus.prototype) as any;
    b.deviceId = deviceId; b.deviceLabel = label; b.error = '';
    b.apply = () => { b.applied = (b.applied || 0) + 1; };
    b.onDeviceLost = null;
    return b;
}

afterEach(() => vi.restoreAllMocks());

describe('CueBus.onDeviceChange', () => {
    it('routes the cue back to the same device when it is plugged in again, without the picker', async () => {
        const spy = vi.spyOn(CueBus, 'outputs').mockResolvedValue([{ deviceId: 'speakers', label: 'Speakers' }]);
        const b = shell('hp-1', 'DDJ-REV1');
        await b.onDeviceChange();                       // unplugged: muted, remembered
        expect(b.deviceId).toBe('');
        const back: string[] = []; b.onDeviceBack = (m: string) => back.push(m);
        spy.mockResolvedValue([{ deviceId: 'hp-1', label: 'DDJ-REV1' }, { deviceId: 'speakers', label: 'Speakers' }]);
        const msg = await b.onDeviceChange();           // plugged back in
        expect(b.deviceId).toBe('hp-1');
        expect(b.deviceLabel).toBe('DDJ-REV1');
        expect(b.error).toBe('');
        expect(b.applied).toBe(2);                      // routing re-applied, so the cue sounds again
        expect(msg).toMatch(/is back/);
        expect(back).toEqual([msg]);
    });

    it('does not route the cue to a different device that happens to be plugged in', async () => {
        const spy = vi.spyOn(CueBus, 'outputs').mockResolvedValue([{ deviceId: 'speakers', label: 'Speakers' }]);
        const b = shell('hp-1', 'DDJ-REV1');
        await b.onDeviceChange();
        spy.mockResolvedValue([{ deviceId: 'usb-headset', label: 'USB Headset' }]);
        expect(await b.onDeviceChange()).toBe('');
        expect(b.deviceId).toBe('');
    });

    it('mutes and reports when the chosen output disappears', async () => {
        vi.spyOn(CueBus, 'outputs').mockResolvedValue([{ deviceId: 'speakers', label: 'Speakers' }]);
        const b = shell('hp-1', 'DDJ-REV1');
        const heard: string[] = []; b.onDeviceLost = (m: string) => heard.push(m);
        const msg = await b.onDeviceChange();
        expect(b.deviceId).toBe('');
        expect(b.applied).toBe(1);            // routing re-applied, which mutes it
        expect(msg).toMatch(/disconnected/);
        expect(heard).toEqual([msg]);
    });

    it('leaves the routing alone when the chosen output is still there', async () => {
        vi.spyOn(CueBus, 'outputs').mockResolvedValue([{ deviceId: 'hp-1', label: 'DDJ-REV1' }, { deviceId: 'x', label: 'Other' }]);
        const b = shell('hp-1', 'DDJ-REV1');
        const msg = await b.onDeviceChange();
        expect(msg).toBe('');
        expect(b.deviceId).toBe('hp-1');
        expect(b.applied).toBeUndefined();
        expect(b.error).toBe('');
    });

    it('does nothing at all when no output was chosen', async () => {
        const spy = vi.spyOn(CueBus, 'outputs');
        const b = shell('', '');
        expect(await b.onDeviceChange()).toBe('');
        expect(spy).not.toHaveBeenCalled();
    });
});
