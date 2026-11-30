import { registerLaneModule, type LaneModule, type LanePorts, type LaneTimeline } from '../laneRegistry';
import type { AutomationLane, LaneDeck, LanePoint } from '../lanes';
import { scheduleParamFromPoints } from './helpers';

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

export const fxParamK1LaneModule: LaneModule = {
    control: 'fxParamK1',
    schedule(_ctx: BaseAudioContext, lane: AutomationLane, timeline: LaneTimeline, ports: LanePorts) {
        const slot = Math.max(0, Math.min(2, lane.slot ?? 0));
        const fx = ports.fxSlots[slot];
        if (!fx || !fx.k1) return;
        scheduleParamFromPoints(fx.k1, lane.points, timeline, {
            stepRampSec: 0.004,
            map: (v) => fx.mapK1(clamp01(v)),
        });
    },
    clear(ports: LanePorts, _deck: LaneDeck = 'both', slot?: number) {
        const targets = slot !== undefined ? [ports.fxSlots[slot]] : ports.fxSlots;
        for (const fx of targets) {
            if (fx?.k1) fx.k1.setValueAtTime(fx.mapK1(0.5), 0);
        }
    },
    defaultShape(lengthBeats = 16): LanePoint[] {
        const L = Math.max(1, Math.round(lengthBeats));
        return [
            { beat: 0, value: 0.5, curve: 'linear' },
            { beat: L, value: 0.5, curve: 'linear' },
        ];
    },
};

registerLaneModule(fxParamK1LaneModule);
