import { registerLaneModule, type LaneModule, type LanePorts, type LaneTimeline } from '../laneRegistry';
import type { AutomationLane, LaneDeck, LanePoint } from '../lanes';
import { scheduleParamFromPoints, targetDecks } from './helpers';

const clampDb = (v: number) => Math.max(-24, Math.min(6, v));

export const highEqLaneModule: LaneModule = {
    control: 'highEQ',
    schedule(_ctx: BaseAudioContext, lane: AutomationLane, timeline: LaneTimeline, ports: LanePorts) {
        for (const d of targetDecks(ports, lane.deck)) {
            scheduleParamFromPoints(d.eqH.gain, lane.points, timeline, {
                stepRampSec: 0.01,
                map: clampDb,
            });
        }
    },
    clear(ports: LanePorts, deck: LaneDeck = 'both') {
        for (const d of targetDecks(ports, deck)) d.eqH.gain.setValueAtTime(0, 0);
    },
    defaultShape(lengthBeats = 16): LanePoint[] {
        const L = Math.max(1, Math.round(lengthBeats));
        return [{ beat: 0, value: 0, curve: 'linear' }, { beat: L, value: 0, curve: 'linear' }];
    },
};

registerLaneModule(highEqLaneModule);
