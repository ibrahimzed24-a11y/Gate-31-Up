import { registerLaneModule, type LaneModule, type LanePorts, type LaneTimeline } from '../laneRegistry';
import { LOOP_LENGTHS, type AutomationLane, type LaneDeck, type LanePoint } from '../lanes';
import { targetDecks } from './helpers';

function quantizeLoopLength(v: number): number {
    if (v <= 0) return 0;
    let best = 0.25;
    let dist = Infinity;
    for (const len of LOOP_LENGTHS) {
        if (len === 0) continue;
        const d = Math.abs(v - len);
        if (d < dist) { dist = d; best = len; }
    }
    return best;
}

export const loopLaneModule: LaneModule = {
    control: 'loop',
    schedule(ctx: BaseAudioContext, lane: AutomationLane, timeline: LaneTimeline, ports: LanePorts) {
        const pts = [...lane.points].sort((a, b) => a.beat - b.beat);
        for (const d of targetDecks(ports, lane.deck)) {
            d.loopState.scheduled = [];
            for (const pt of pts) {
                const q = quantizeLoopLength(pt.value);
                const beat = Math.max(0, pt.beat);
                d.loopState.scheduled.push({ beat, lengthBeats: q });
                d.scheduleLoop?.(beat, q, timeline, ctx);
            }
        }
    },
    clear(ports: LanePorts, deck: LaneDeck = 'both') {
        for (const d of targetDecks(ports, deck)) {
            d.loopState.scheduled = [];
            d.clearLoop?.();
        }
    },
    defaultShape(lengthBeats = 16): LanePoint[] {
        const L = Math.max(4, Math.round(lengthBeats));
        const s = Math.round(L / 4);
        const e = Math.round((3 * L) / 4);
        return [
            { beat: 0, value: 0, curve: 'step' },
            { beat: s, value: 1, curve: 'step' },
            { beat: e, value: 0, curve: 'step' },
            { beat: L, value: 0, curve: 'step' },
        ];
    },
};

registerLaneModule(loopLaneModule);
