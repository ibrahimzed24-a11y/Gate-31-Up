import { registerLaneModule, type LaneModule, type LanePorts, type LaneTimeline } from '../laneRegistry';
import type { AutomationLane, LaneDeck, LanePoint } from '../lanes';
import { scheduleParamFromPoints, targetDecks } from './helpers';

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

export const volumeLaneModule: LaneModule = {
    control: 'volume',
    schedule(_ctx: BaseAudioContext, lane: AutomationLane, timeline: LaneTimeline, ports: LanePorts) {
        for (const d of targetDecks(ports, lane.deck)) {
            scheduleParamFromPoints(d.gain.gain, lane.points, timeline, {
                stepRampSec: 0.004,
                map: clamp01,
            });
        }
    },
    clear(ports: LanePorts, deck: LaneDeck = 'both') {
        if (deck === 'A' || deck === 'both') ports.a.gain.gain.setValueAtTime(1, 0);
        if (deck === 'B' || deck === 'both') ports.b.gain.gain.setValueAtTime(0, 0);
    },
    defaultShape(lengthBeats = 16, deck: LaneDeck = 'A'): LanePoint[] {
        const L = Math.max(1, Math.round(lengthBeats));
        return Array.from({ length: L + 1 }, (_, i) => {
            const u = i / L;
            const v = deck === 'B' ? Math.sin(u * Math.PI / 2) : Math.cos(u * Math.PI / 2);
            return { beat: i, value: Math.round(v * 1000) / 1000, curve: 'linear' };
        });
    },
};

registerLaneModule(volumeLaneModule);
