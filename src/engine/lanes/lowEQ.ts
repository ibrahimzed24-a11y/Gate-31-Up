import { registerLaneModule, type LaneModule, type LanePorts, type LaneTimeline } from '../laneRegistry';
import type { AutomationLane, LaneDeck, LanePoint } from '../lanes';
import { scheduleParamFromPoints, targetDecks } from './helpers';

const clampDb = (v: number) => Math.max(-24, Math.min(6, v));

export const lowEqLaneModule: LaneModule = {
    control: 'lowEQ',
    schedule(_ctx: BaseAudioContext, lane: AutomationLane, timeline: LaneTimeline, ports: LanePorts) {
        for (const d of targetDecks(ports, lane.deck)) {
            // 10 ms micro-ramp on 'step' prevents shelf-coefficient clicks while landing within +-5 ms of swap beat
            scheduleParamFromPoints(d.eqL.gain, lane.points, timeline, {
                stepRampSec: 0.004,
                centerStep: true,
                map: clampDb,
            });
        }
    },
    clear(ports: LanePorts, deck: LaneDeck = 'both') {
        for (const d of targetDecks(ports, deck)) d.eqL.gain.setValueAtTime(0, 0);
    },
    defaultShape(lengthBeats = 16, deck: LaneDeck = 'A'): LanePoint[] {
        const L = Math.max(2, Math.round(lengthBeats));
        const S = Math.round(L / 2);
        return deck === 'B'
            ? [{ beat: 0, value: -24, curve: 'linear' }, { beat: S, value: 0, curve: 'step' }, { beat: L, value: 0, curve: 'linear' }]
            : [{ beat: 0, value: 0, curve: 'linear' }, { beat: S, value: -24, curve: 'step' }, { beat: L, value: -24, curve: 'linear' }];
    },
};

registerLaneModule(lowEqLaneModule);
