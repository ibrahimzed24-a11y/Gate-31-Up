// Bipolar DJ filter lane (-1 low-pass .. 0 off .. +1 high-pass).
// Drives two flat Butterworth (Q = 1/sqrt(2), R15/R16 minimum-phase) series biquads:
//   - filtLp: 20 kHz (v >= 0) down to 250 Hz (v = -1)
//   - filtHp: 20 Hz (v <= 0) up to 2000 Hz (v = +1)
// Because neither filter ever switches type mid-signal, crossing 0 is completely clickless.

import { registerLaneModule, type LaneModule, type LanePorts, type LaneTimeline } from '../laneRegistry';
import type { AutomationLane, LaneDeck, LanePoint } from '../lanes';
import { scheduleParamFromPoints, targetDecks } from './helpers';

const LP_TOP = 20000;
const LP_BOT = 250;
const HP_BOT = 20;
const HP_TOP = 2000;

export function bipolarToLpHz(v: number): number {
    const c = Math.max(-1, Math.min(0, v));
    if (c >= -1e-4) return LP_TOP;
    return LP_TOP * Math.pow(LP_BOT / LP_TOP, -c);
}

export function bipolarToHpHz(v: number): number {
    const c = Math.max(0, Math.min(1, v));
    if (c <= 1e-4) return HP_BOT;
    return HP_BOT * Math.pow(HP_TOP / HP_BOT, c);
}

export const filterLaneModule: LaneModule = {
    control: 'filter',
    schedule(_ctx: BaseAudioContext, lane: AutomationLane, timeline: LaneTimeline, ports: LanePorts) {
        for (const d of targetDecks(ports, lane.deck)) {
            scheduleParamFromPoints(d.filtLp.frequency, lane.points, timeline, {
                stepRampSec: 0.01,
                exponential: true,
                map: bipolarToLpHz,
            });
            scheduleParamFromPoints(d.filtHp.frequency, lane.points, timeline, {
                stepRampSec: 0.01,
                exponential: true,
                map: bipolarToHpHz,
            });
        }
    },
    clear(ports: LanePorts, deck: LaneDeck = 'both') {
        for (const d of targetDecks(ports, deck)) {
            d.filtLp.frequency.setValueAtTime(LP_TOP, 0);
            d.filtHp.frequency.setValueAtTime(HP_BOT, 0);
        }
    },
    defaultShape(lengthBeats = 16, deck: LaneDeck = 'A'): LanePoint[] {
        const L = Math.max(1, Math.round(lengthBeats));
        return deck === 'B'
            ? [{ beat: 0, value: 0.75, curve: 'linear' }, { beat: L, value: 0, curve: 'ease' }]
            : [{ beat: 0, value: 0, curve: 'linear' }, { beat: L, value: -0.75, curve: 'ease' }];
    },
};

registerLaneModule(filterLaneModule);
