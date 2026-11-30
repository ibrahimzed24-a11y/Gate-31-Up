import { registerLaneModule, type LaneModule, type LanePorts, type LaneTimeline } from '../laneRegistry';
import type { AutomationLane, LaneDeck, LanePoint } from '../lanes';
import { scheduleParamFromPoints, targetDecks } from './helpers';

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

export const fxSendLaneModule: LaneModule = {
    control: 'fxSend',
    schedule(_ctx: BaseAudioContext, lane: AutomationLane, timeline: LaneTimeline, ports: LanePorts) {
        const slot = Math.max(0, Math.min(2, lane.slot ?? 0));
        for (const d of targetDecks(ports, lane.deck)) {
            const sendNode = d.fxSends[slot];
            if (!sendNode) continue;
            scheduleParamFromPoints(sendNode.gain, lane.points, timeline, {
                stepRampSec: 0.004,
                map: clamp01,
            });
        }
    },
    clear(ports: LanePorts, deck: LaneDeck = 'both', slot?: number) {
        for (const d of targetDecks(ports, deck)) {
            if (slot !== undefined) {
                d.fxSends[slot]?.gain.setValueAtTime(0, 0);
            } else {
                for (const s of d.fxSends) s.gain.setValueAtTime(0, 0);
            }
        }
    },
    defaultShape(lengthBeats = 16): LanePoint[] {
        const L = Math.max(2, Math.round(lengthBeats));
        return [
            { beat: 0, value: 0, curve: 'linear' },
            { beat: Math.round(L / 2), value: 0.75, curve: 'ease' },
            { beat: L, value: 0, curve: 'linear' },
        ];
    },
};

registerLaneModule(fxSendLaneModule);
